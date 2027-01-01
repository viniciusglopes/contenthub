# Posts e aprovação

## Purpose
Descreve o calendário de posts de cada organização e o fluxo de aprovação: criação, edição, importação em massa, exclusão, estados do post (rascunho, aguardando aprovação, aprovado/agendado, publicando, publicado, falhou, perdeu o horário), quem pode aprovar, a conferência feita antes de aprovar e o registro em histórico e auditoria. Código principal: `src/lib/posts.ts`, `src/lib/workflow.ts`, `src/models/Post.ts`, rotas `src/app/api/posts/**` e componentes `src/components/posts/**`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Posts isolados por organização
O sistema SHALL ler, criar, editar e apagar posts somente dentro da organização da sessão, e MUST recusar um post cujo projeto não pertença a essa organização.

#### Scenario: Projeto de outra organização
- **WHEN** alguém cria ou edita um post informando um `project` que não é da sua organização (ou não informa projeto na criação)
- **THEN** o sistema recusa com erro 400 "Escolha o projeto do post." ou com a recusa de `assertProject`, e nada é gravado

#### Scenario: Campo organization vindo do navegador
- **WHEN** o corpo do pedido traz `organization` ou campos fora da lista permitida (título, conteúdo, legenda, formato, redes, data, horário, status, tags, hashtags, CTA, notas de produção, mediaUrls)
- **THEN** esses campos são descartados e a organização gravada é sempre a da sessão

### Requirement: Listagem do calendário e fila de aprovação
O sistema SHALL listar os posts da organização em `GET /api/posts`, ordenados por data e horário, com no máximo 2000 itens, filtrando por projeto, status, rede e intervalo de datas (`startDate`/`endDate`), e MUST, com `?fila=aprovacao`, devolver de qualquer mês os posts nos estados `pending`, `approved`, `failed` e `missed`.

#### Scenario: Fila de aprovação
- **WHEN** a tela pede `GET /api/posts?fila=aprovacao`
- **THEN** o sistema devolve os posts aguardando aprovação, com falha ou que perderam o horário, ignorando filtros de data e de status

#### Scenario: Resposta sem dados internos do agendador
- **WHEN** qualquer post é devolvido à tela
- **THEN** a trava interna `publish.lockId` é removida e as mídias vêm com endereço `/api/media/<org>/<arquivo>`

### Requirement: Situação do post muda só pelo fluxo de aprovação
O sistema SHALL mudar o status de um post apenas por `POST /api/posts/[id]/workflow` com as ações `request`, `approve`, `adjust`, `draft`, `retry` e `mark_posted`; na criação o status MUST ser `draft`, salvo quando vier `posted` (publicado por fora), e na edição o campo `status` MUST ser ignorado.

#### Scenario: Tentativa de aprovar pela edição
- **WHEN** alguém envia `PUT /api/posts/[id]` com `status: "scheduled"`
- **THEN** o status não muda

#### Scenario: Ação desconhecida
- **WHEN** o fluxo recebe uma ação fora da lista
- **THEN** responde 400 "Ação desconhecida."

#### Scenario: Mudança concorrente
- **WHEN** o post muda de estado entre a leitura e a gravação da ação
- **THEN** a gravação (que confere o estado de partida no próprio update) não acontece e o sistema responde 409 "O post mudou de situação enquanto você olhava. Abra de novo."

### Requirement: Só o dono aprova
O sistema SHALL permitir que qualquer membro peça aprovação (`request`) e volte o post para rascunho (`draft`), e MUST restringir `approve`, `adjust`, `retry` e `mark_posted` a quem tem `canManage` (dono da organização ou administrador da plataforma).

#### Scenario: Membro tenta aprovar
- **WHEN** um membro sem `canManage` envia `approve`
- **THEN** o sistema responde 403 "Só o dono da conta pode aprovar. Peça a aprovação."

#### Scenario: Membro pede aprovação
- **WHEN** um membro envia `request` para um post em `draft`, `failed` ou `missed`
- **THEN** o post vai para `pending`, com nome e horário de quem pediu em `review` e entrada "pedido" no histórico

### Requirement: Conferência antes de aprovar
O sistema SHALL, ao aprovar, rodar a conferência completa do post e MUST recusar a aprovação enquanto qualquer item falhar, listando em português o que falta. A conferência cobre: marcado para Instagram; formato `post`, `carrossel` ou `reel`; mídia compatível com o formato (post = 1 imagem, reel = 1 vídeo, carrossel = 2 a 10 mídias), sem problema de nível "erro", arquivo presente no disco e `APP_URL` em https; legenda dentro dos limites (caracteres, hashtags, até 20 marcações); data e hora no futuro; conta do Instagram do projeto conectada, ativa, não vencida e com permissão de publicar.

#### Scenario: Aprovação com pendências
- **WHEN** o dono aprova um post sem mídia ou com horário que já passou
- **THEN** o sistema responde 400 "Ainda não dá para aprovar. Falta: ..." e o post continua no estado anterior

#### Scenario: Bloqueios do Estúdio
- **WHEN** o post tem itens em `blockers`
- **THEN** a aprovação é recusada com esses motivos

#### Scenario: Permissão de publicar conferida na Meta
- **WHEN** a conferência roda com sonda e a conta não foi confirmada com permissão nas últimas 24 horas
- **THEN** o sistema faz a leitura do limite de publicação da conta; erro de permissão, token inválido ou conta não profissional grava `canPublish = false` e reprova o item

#### Scenario: Tela do post
- **WHEN** a tela pede `GET /api/posts/[id]/workflow`
- **THEN** recebe o post, a conferência (exceto para `posted` e `publishing`), o estado das chaves de publicação, se quem olha pode aprovar e a tolerância de atraso em minutos

### Requirement: Aprovar agenda o post
O sistema SHALL, quando a aprovação passa, levar o post de `draft`, `pending` ou `approved` para `scheduled`, gravar `publishAt` e `publish.dueAt` como o dia e horário escolhidos no horário de Brasília, registrar quem aprovou e quando em `approval`, e zerar o estado anterior do agendador.

#### Scenario: Aprovação bem-sucedida
- **WHEN** o dono aprova um post que passa na conferência
- **THEN** o status vira `scheduled`, o histórico recebe "aprovado" com "Sai em <data e hora>" e o `AuditLog` recebe `post.aprovado`

### Requirement: Pedir ajuste, voltar a rascunho e marcar como publicado
O sistema SHALL permitir ao dono pedir ajuste (`adjust`) de posts em `pending`, `approved` ou `scheduled`, devolvendo-os a `draft` com a nota (até 500 caracteres, padrão "Precisa de ajuste."), e MUST permitir marcar como publicado à mão (`mark_posted`) a partir de qualquer estado exceto `publishing`.

#### Scenario: Pedido de ajuste
- **WHEN** o dono envia `adjust` com uma nota
- **THEN** o post volta para `draft`, a aprovação é apagada, a nota fica em `review.note` e o `AuditLog` recebe `post.ajuste_pedido`

#### Scenario: Cancelar agendamento
- **WHEN** alguém envia `draft` para um post `scheduled`
- **THEN** o post volta para rascunho e o histórico registra "Agendamento cancelado"

#### Scenario: Publicação incerta
- **WHEN** o post está com `publish.uncertain` e alguém tenta `draft`
- **THEN** o sistema recusa com 409 pedindo para conferir no Instagram e escolher entre marcar como publicado ou tentar de novo

#### Scenario: Marcado como publicado
- **WHEN** o dono envia `mark_posted`
- **THEN** o status vira `posted`, o histórico registra "Marcado como publicado à mão" e o `AuditLog` recebe `post.marcado_publicado`

### Requirement: Editar post aprovado exige nova aprovação
O sistema SHALL, quando um post em `approved`, `scheduled`, `failed` ou `missed` é editado com mudança real de algum campo, devolvê-lo para `pending`, apagar a aprovação e o estado do agendador; salvar sem mudar nada MUST NOT desfazer a aprovação.

#### Scenario: Edição de post agendado
- **WHEN** o dono altera a legenda de um post `scheduled`
- **THEN** o post volta para `pending` e o histórico registra "voltou_aprovacao"

#### Scenario: Salvar sem mexer
- **WHEN** o formulário é salvo com os mesmos valores
- **THEN** nada muda no status nem no histórico

#### Scenario: Post em publicação
- **WHEN** alguém tenta editar ou apagar um post em `publishing` (ou o agendador o pega no mesmo instante)
- **THEN** o sistema responde 409 "Esse post está sendo publicado agora. Aguarde um instante e abra de novo."

### Requirement: Histórico e auditoria
O sistema SHALL registrar cada criação, edição e mudança de estado no histórico do post (data, tipo, autor, nota), mantendo só as 60 entradas mais recentes, e MUST enviar ao `AuditLog` aprovação, pedido de ajuste, tentar de novo, marcar como publicado, publicação, falha e perda de horário.

#### Scenario: Criação
- **WHEN** um post é criado por `POST /api/posts`
- **THEN** o histórico começa com a entrada "criado" com o nome de quem criou

### Requirement: Importação em massa
O sistema SHALL aceitar em `POST /api/posts/bulk` uma lista de 1 a 500 posts, conferindo cada um (campos permitidos, projeto da organização, horário HH:MM) antes de gravar qualquer um.

#### Scenario: Lista grande demais
- **WHEN** a lista tem mais de 500 posts
- **THEN** o sistema responde 400 "No máximo 500 posts por vez." e nada é gravado

#### Scenario: Um post inválido
- **WHEN** um dos posts da lista tem projeto de outra organização ou horário fora do formato
- **THEN** o pedido inteiro é recusado antes de qualquer gravação

### Requirement: Horário no formato HH:MM
O sistema MUST recusar `scheduledTime` fora do formato 24 horas `HH:MM`.

#### Scenario: Horário inválido
- **WHEN** o post chega com horário "9h"
- **THEN** o sistema responde 400 "Informe o horário no formato 09:00."

### Requirement: Apagar post apaga suas mídias
O sistema SHALL, ao apagar um post que não esteja em `publishing`, apagar também os registros e arquivos de mídia ligados a ele.

#### Scenario: Exclusão
- **WHEN** alguém apaga um post em rascunho com duas mídias
- **THEN** o post some e os dois arquivos de mídia são removidos do disco
