# Posts e fluxo de aprovação

## Purpose
Cobre o cadastro de posts no calendário e o fluxo rascunho, aguardando aprovação, agendado, publicando, publicado, falhou ou perdeu o horário. A publicação em si está na capacidade instagram-publicacao. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Criação de post
O sistema SHALL criar post em `POST /api/posts` (201) com projeto da própria organização, título, formato (`reel`, `story`, `post`, `carrossel`, `shorts`), data e horário `HH:MM`, sempre como `draft`, salvo quando o corpo pede `posted` (publicado por fora).

#### Scenario: Horário inválido
- **WHEN** o horário não está no formato `HH:MM`
- **THEN** a resposta é 400 no campo `scheduledTime`

#### Scenario: Status pedido pelo navegador
- **WHEN** o corpo traz `status: "scheduled"`
- **THEN** o post é criado como `draft`

#### Scenario: Falha ao anexar mídia
- **WHEN** a mídia informada é recusada
- **THEN** o post recém-criado é apagado

### Requirement: Importação em massa
O sistema SHALL aceitar em `POST /api/posts/bulk` de 1 a 500 posts, validando todos antes de gravar.

#### Scenario: Um item inválido
- **WHEN** um dos posts tem projeto ou horário inválido
- **THEN** nenhum post é gravado

#### Scenario: Lista grande
- **WHEN** há mais de 500 itens
- **THEN** a resposta é 400

### Requirement: Consulta e fila de aprovação
O sistema SHALL listar em `GET /api/posts` (até 2000) com filtros de projeto, status, período e plataforma, ordenados por data e horário.

#### Scenario: Fila de aprovação
- **WHEN** o pedido usa `fila=aprovacao`
- **THEN** vêm os posts `pending`, `approved`, `failed` e `missed` de qualquer data

### Requirement: Edição desfaz a aprovação
O sistema MUST devolver para `pending`, limpando aprovação e agendamento, o post `scheduled`, `approved`, `failed` ou `missed` que tiver alguma mudança real em `PUT /api/posts/{id}`; o `status` não é editável por essa rota.

#### Scenario: Salvar sem mudar
- **WHEN** os valores enviados são iguais aos gravados
- **THEN** a aprovação permanece

#### Scenario: Post publicando
- **WHEN** o post está `publishing` ou mudou de estado durante a edição
- **THEN** a resposta é 409

#### Scenario: Publicação incerta
- **WHEN** o post tem `publish.uncertain`
- **THEN** a edição responde 409 até a pessoa conferir no Instagram

### Requirement: Aprovação pelo dono
O sistema MUST permitir as ações `approve`, `adjust`, `retry` e `mark_posted` em `POST /api/posts/{id}/workflow` somente ao dono ou administrador (403 para membro).

#### Scenario: Pedido de aprovação
- **WHEN** qualquer usuário envia `request` em post `draft`, `failed` ou `missed`
- **THEN** o post vai para `pending`

#### Scenario: Aprovação
- **WHEN** o dono envia `approve` em post `draft`, `pending` ou `approved` que passa na conferência
- **THEN** o post vira `scheduled`, com `publishAt` no horário de Brasília e registro de quem aprovou

#### Scenario: Pedido de ajuste
- **WHEN** o dono envia `adjust` com nota (até 500 caracteres) em post `pending`, `approved` ou `scheduled`
- **THEN** o post volta para `draft` com a nota

#### Scenario: Estado mudou
- **WHEN** o estado de partida não vale mais no momento da gravação
- **THEN** a resposta é 409

### Requirement: Conferência antes de aprovar
O sistema MUST recusar a aprovação (400, com a lista do que falta) quando há `blockers`, o Instagram não está marcado, o formato não é post, carrossel ou reel, a mídia está fora do padrão ou ausente, a legenda excede limites, a data já passou ou o projeto não tem conta do Instagram ativa com permissão de publicar.

#### Scenario: Quantidade de mídia
- **WHEN** post não tem exatamente 1 imagem, reel não tem 1 vídeo ou carrossel sai dos limites de quantidade
- **THEN** a aprovação é recusada

#### Scenario: Painel do post
- **WHEN** a tela chama `GET /api/posts/{id}/workflow`
- **THEN** recebe o post, a lista de conferência, as chaves de publicação, `canApprove` e a tolerância de atraso

### Requirement: Voltar, tentar de novo e marcar publicado
O sistema SHALL oferecer `draft`, `retry` e `mark_posted` para corrigir o estado de um post.

#### Scenario: Tentar de novo
- **WHEN** o dono envia `retry` em post `failed` ou `missed` já aprovado que passa na conferência (sem exigir data futura)
- **THEN** o post volta para `scheduled`

#### Scenario: Incerto sem confirmação
- **WHEN** o post incerto recebe `retry` sem `confirm: true`
- **THEN** a resposta é 409

#### Scenario: Marcado à mão
- **WHEN** o dono envia `mark_posted`
- **THEN** o post vira `posted` e o fato vai para o histórico e a auditoria

### Requirement: Exclusão
O sistema SHALL apagar o post e seus arquivos de mídia em `DELETE /api/posts/{id}`, para qualquer usuário da organização.

#### Scenario: Post publicando
- **WHEN** o post está `publishing`
- **THEN** a resposta é 409 e nada é apagado

### Requirement: Histórico e chaves de publicação
O sistema SHALL guardar o histórico no post (as ações do fluxo mantêm as últimas 60 entradas) e informar que a publicação só ocorre com `IG_PUBLISH_ENABLED` ligada e `publishEnabled` na organização.

#### Scenario: Publicação desligada
- **WHEN** uma das duas chaves está desligada
- **THEN** o post pode ser aprovado e agendado, com aviso de que nada sai sozinho
