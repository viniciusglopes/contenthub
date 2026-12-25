# Projetos, posts e publicação no Instagram

## Purpose
Descreve projetos e posts da organização, o fluxo de aprovação (`src/lib/workflow.ts`), o envio e a guarda de mídia (`src/lib/media`), e o agendador que publica no Instagram (`src/lib/instagram/{publish,scheduler}.ts`), com a chave geral `IG_PUBLISH_ENABLED` e a chave por organização.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Projetos da organização
O sistema SHALL permitir a qualquer usuário logado listar (só ativos), criar e editar projetos da organização da sessão (`/api/projects`), com nome de 2 a 80 caracteres, slug único dentro da organização e redes limitadas a `instagram`, `tiktok`, `youtube`, `facebook` e `twitter`; tirar de cena MUST ser por `active: false`, sem apagar.

#### Scenario: Nome curto
- **WHEN** o projeto é criado ou editado com nome de menos de 2 caracteres
- **THEN** a resposta é 400 "Dê um nome ao projeto."

#### Scenario: Slug repetido
- **WHEN** já existe projeto com o mesmo slug na organização
- **THEN** o novo recebe sufixo `-2`, `-3`, ...

#### Scenario: Projeto de outra organização
- **WHEN** alguém pede ou referencia um projeto que não é da organização da sessão
- **THEN** a resposta é 404 "Projeto"

### Requirement: Criação e edição de post com campos permitidos
O sistema SHALL aceitar do navegador só os campos `title`, `content`, `caption`, `format`, `platforms`, `scheduledDate`, `scheduledTime`, `status`, `tags`, `hashtags`, `cta`, `productionNotes` e `mediaUrls` (`src/lib/posts.ts`), MUST tirar `organization` da sessão e MUST exigir um projeto da organização.

#### Scenario: Situação na criação
- **WHEN** um post é criado ou importado com qualquer `status` diferente de `posted`
- **THEN** ele é gravado como `draft`

#### Scenario: Situação na edição
- **WHEN** um post é editado enviando `status`
- **THEN** o campo é ignorado; a situação só muda pelo fluxo de aprovação

#### Scenario: Horário inválido
- **WHEN** `scheduledTime` não está no formato `HH:MM` de 00:00 a 23:59
- **THEN** a resposta é 400 "Informe o horário no formato 09:00."

#### Scenario: Importação em massa
- **WHEN** `POST /api/posts/bulk` recebe lista vazia ou com mais de 500 posts
- **THEN** a resposta é 400; com lista válida, todos são conferidos antes de qualquer gravação

#### Scenario: Mídia recusada na criação
- **WHEN** a ligação das mídias falha logo após criar o post
- **THEN** o post recém-criado é removido (não fica pela metade)

### Requirement: Fila de aprovação
O sistema SHALL devolver em `GET /api/posts?fila=aprovacao` os posts da organização nos estados `pending`, `approved`, `failed` e `missed`, de qualquer mês, e nos demais casos SHALL filtrar por projeto, status, intervalo de `scheduledDate` e rede, com até 2000 posts.

#### Scenario: Fila
- **WHEN** a tela pede `fila=aprovacao`
- **THEN** recebe só os posts que esperam decisão, sem filtro de data

### Requirement: Fluxo de estados do post
O sistema SHALL mover o post por rascunho → aguardando aprovação → agendado → publicando → publicado, falhou ou perdeu o horário, somente pelas ações de `POST /api/posts/[id]/workflow` (`request`, `approve`, `adjust`, `draft`, `retry`, `mark_posted`), e cada mudança MUST ser atômica, conferindo o estado de partida no próprio update.

#### Scenario: Post mudou enquanto a pessoa olhava
- **WHEN** o estado do post no banco já não é um dos estados de partida da ação
- **THEN** a resposta é 409 "O post mudou de situação enquanto você olhava. Abra de novo."

#### Scenario: Post sendo publicado
- **WHEN** qualquer ação de fluxo, edição ou exclusão é pedida para um post em `publishing`
- **THEN** a resposta é 409

#### Scenario: Pedir aprovação
- **WHEN** qualquer usuário pede `request` num post `draft`, `failed` ou `missed`
- **THEN** o post vai para `pending` com quem pediu e quando

#### Scenario: Voltar para rascunho
- **WHEN** qualquer usuário pede `draft` num post `pending`, `approved`, `scheduled`, `failed` ou `missed` sem publicação incerta
- **THEN** o post volta a `draft`, a aprovação é limpa e, se estava agendado, o histórico registra "Agendamento cancelado"

#### Scenario: Histórico
- **WHEN** qualquer ação muda o post
- **THEN** uma entrada com tipo, autor, nota e data entra no histórico, que guarda as últimas 60

### Requirement: Só o dono aprova
O sistema MUST permitir as ações `approve`, `adjust`, `retry` e `mark_posted` somente a quem pode gerir (dono ou administrador da plataforma), e SHALL registrar no AuditLog aprovação, pedido de ajuste, nova tentativa e marcação manual.

#### Scenario: Membro tenta aprovar
- **WHEN** um membro pede `approve`
- **THEN** a resposta é 403 "Só o dono da conta pode aprovar. Peça a aprovação."

#### Scenario: Pedido de ajuste
- **WHEN** o dono pede `adjust` com nota (até 500 caracteres) num post `pending`, `approved` ou `scheduled`
- **THEN** o post volta a `draft` com a nota (ou "Precisa de ajuste.") e `post.ajuste_pedido` é registrado

#### Scenario: Marcar como publicado
- **WHEN** o dono pede `mark_posted`
- **THEN** o post vai para `posted` com a nota "Marcado como publicado à mão"; se já era `posted`, nada muda

### Requirement: Conferência antes de aprovar
O sistema MUST aprovar só depois de `checkPost` passar em tudo: marcado para Instagram, formato `post`, `carrossel` ou `reel`, mídia no padrão (post = 1 imagem, reel = 1 vídeo, carrossel = 2 a 10 mídias), arquivos presentes no servidor, `APP_URL` em https, legenda dentro dos limites (2.200 caracteres, 30 hashtags, 20 marcações), data e hora de Brasília no futuro e conta do Instagram do projeto conectada, válida e com permissão de publicar.

#### Scenario: Falta algo
- **WHEN** o dono pede `approve` e alguma conferência falha (ou o post tem `blockers`)
- **THEN** a resposta é 400 "Ainda não dá para aprovar. Falta: ..." com a lista em português

#### Scenario: Aprovado
- **WHEN** tudo confere
- **THEN** o post vai para `scheduled` com `publishAt` igual a data + horário de Brasília convertidos para UTC, os campos de publicação zerados e `post.aprovado` registrado

#### Scenario: Conferência da permissão de publicar
- **WHEN** a conferência é feita com sondagem e a última verificação da conta tem mais de 24 horas ou não foi positiva
- **THEN** o sistema faz uma leitura do limite de publicação na Meta para confirmar a permissão e grava o resultado na conta

#### Scenario: Tela do post
- **WHEN** alguém abre `GET /api/posts/[id]/workflow`
- **THEN** recebe o post, a lista do que falta (exceto para `posted`/`publishing`), o estado das chaves de publicação, se pode aprovar e a tolerância em minutos

### Requirement: Edição desfaz a aprovação
O sistema SHALL devolver para `pending` (limpando aprovação e agendamento) um post `approved`, `scheduled`, `failed` ou `missed` que for editado de verdade, e MUST ignorar campos que não mudaram.

#### Scenario: Abrir e salvar sem mexer
- **WHEN** a edição não muda nenhum valor
- **THEN** a aprovação continua valendo

#### Scenario: Editar post aprovado
- **WHEN** um campo de um post agendado muda
- **THEN** o post volta a `pending` com o histórico "Editado depois de aprovado: precisa de nova aprovação"

#### Scenario: Publicação incerta
- **WHEN** o post tem `publish.uncertain`
- **THEN** a edição é recusada com 409 até a pessoa marcar como publicado ou tentar de novo

#### Scenario: Agendador pegou o post durante a edição
- **WHEN** o estado do post mudou entre a leitura e a gravação da edição
- **THEN** a edição não é gravada e a resposta é 409

### Requirement: Duas chaves para publicar
O sistema MUST publicar automaticamente somente quando a chave geral `IG_PUBLISH_ENABLED` vale `true` E a organização tem `publishEnabled` ligado (desligado por padrão, só o administrador liga); com qualquer uma desligada, criar, aprovar e agendar continuam permitidos, mas nada sai.

#### Scenario: Chave geral desligada
- **WHEN** o agendador roda sem `IG_PUBLISH_ENABLED=true`
- **THEN** responde `enabled: false` com a mensagem de publicação desligada e não toca em nenhum post

#### Scenario: Organização desligada
- **WHEN** a chave geral está ligada mas a organização não tem `publishEnabled`
- **THEN** a organização é pulada e contada em `skippedOrganizations`

#### Scenario: Mensagem na tela
- **WHEN** alguma das chaves está desligada
- **THEN** a tela recebe "Publicação automática desligada para esta conta. Você pode criar, aprovar e agendar, mas nada sai sozinho até o suporte ligar."

### Requirement: Agendador só por token de rotina
O sistema SHALL expor o agendador em `POST /api/instagram/publish-due` com acesso `cron` (só `Authorization: Bearer` com `CRON_TOKEN`; login não entra), percorrendo organizações ativas e publicando até 10 posts por organização por rodada, que estejam `scheduled`, aprovados, com `publishAt` vencido e sem espera pendente.

#### Scenario: Rodada
- **WHEN** a rotina chama o agendador com o token correto e as chaves ligadas
- **THEN** a resposta traz, por organização, o resultado de cada post e os totais publicados, com falha, perdidos e aguardando

### Requirement: Nunca publicar duas vezes
O sistema MUST travar o post trocando `scheduled` por `publishing` numa operação atômica com um `lockId` aleatório, MUST exigir a mesma trava em cada gravação seguinte, e SHALL gravar o id do container antes de publicar para que a retomada consulte o Instagram em vez de criar outro post.

#### Scenario: Dois processos
- **WHEN** duas rodadas tentam o mesmo post
- **THEN** só uma pega a trava; a outra segue sem publicar (resultado "outra_rodada" se perder a trava no meio)

#### Scenario: Processo morreu no meio
- **WHEN** um post está em `publishing` com trava parada há mais de 10 minutos
- **THEN** a rodada seguinte retoma a trava e soma uma retomada; com mais de 3 retomadas o post vai para `failed`, marcado como incerto se a publicação já tinha sido chamada

#### Scenario: Container já publicado
- **WHEN** a retomada encontra o container com estado `PUBLISHED`
- **THEN** o sistema procura entre as últimas 15 mídias da conta uma com a mesma legenda e horário compatível; achou, marca `posted`; não achou, marca `failed` com `publish.uncertain`

### Requirement: Tolerância, limite e novas tentativas
O sistema SHALL marcar como `missed` o post cujo horário passou mais que a tolerância (`IG_PUBLISH_TOLERANCE_MIN`, padrão 60 minutos), SHALL respeitar o limite de publicações das 24 horas lido da API (esperando 30 minutos), e SHALL refazer no máximo 2 vezes (após 2 e 10 minutos) os erros temporários antes de marcar `failed`.

#### Scenario: Atrasado demais
- **WHEN** o post ainda não tem container e o atraso passa da tolerância
- **THEN** vai para `missed` com mensagem pedindo para publicar agora ou marcar outro horário, e `post.perdeu_horario` é registrado

#### Scenario: Limite da conta atingido
- **WHEN** `used >= total` no limite de publicação e ainda está dentro da tolerância
- **THEN** o post volta para `scheduled` com nova tentativa em 30 minutos

#### Scenario: Erro definitivo da Meta
- **WHEN** a Meta devolve um subcódigo classificado como definitivo (ex.: imagem grande demais, proporção recusada, conta restrita)
- **THEN** o post vai para `failed` com a mensagem em português e `post.falhou` é registrado

#### Scenario: Mídia ainda processando
- **WHEN** o container não fica `FINISHED` nas consultas da rodada
- **THEN** o post volta para `scheduled` com nova consulta em 1 minuto; passando de 30 minutos desde o container, vai para `failed`

#### Scenario: Publicado
- **WHEN** a publicação do container retorna o id da mídia
- **THEN** o post vai para `posted` com o id e o link no Instagram (se obtido) e `post.publicado` é registrado

### Requirement: Publicar agora e tentar de novo
O sistema SHALL permitir ao dono em `POST /api/instagram/publish` publicar na hora um post já `scheduled` e aprovado, passando pelo mesmo agendador, e SHALL permitir a qualquer usuário a simulação `dryRun`, que devolve o plano e a conferência sem publicar.

#### Scenario: Membro tenta publicar
- **WHEN** um membro chama sem `dryRun`
- **THEN** a resposta é 403 "Só o dono da conta pode publicar."

#### Scenario: Chaves desligadas
- **WHEN** o dono pede publicar agora com alguma chave desligada
- **THEN** a resposta é 403 com a mensagem de publicação desligada e "Nada foi publicado."

#### Scenario: Post não aprovado
- **WHEN** o post não está `scheduled` com aprovação
- **THEN** a resposta é 409 "O post precisa estar aprovado para ser publicado."

#### Scenario: Tentar de novo com publicação incerta
- **WHEN** o dono pede `retry` num post `failed`/`missed` com `publish.uncertain` sem `confirm: true`
- **THEN** a resposta é 409 pedindo para conferir no perfil antes; com `confirm`, o container é descartado e o post volta para `scheduled` para já

### Requirement: Envio de mídia com cota por organização
O sistema SHALL receber um arquivo por pedido em `POST /api/uploads` (fora do proxy, sessão conferida pela rota), conferindo o tipo real pelos bytes, aceitando JPG, PNG, WEBP (até 30 MB, convertidos para JPEG), MP4 e MOV (até 300 MB), e MUST respeitar a cota de disco da organização (`MEDIA_QUOTA_MB`, padrão 5 GB).

#### Scenario: Cota cheia
- **WHEN** o espaço usado mais o arquivo passaria da cota
- **THEN** a resposta é 413 com o espaço usado e a cota

#### Scenario: Formato recusado
- **WHEN** o arquivo é HEIC, GIF ou não é imagem/vídeo aceito
- **THEN** a resposta é 415 com orientação em português

#### Scenario: Imagem fora da proporção
- **WHEN** a imagem foge de 4:5 a 1,91:1
- **THEN** a mídia fica com um problema de nível "erro" e pode ser ajustada por `PUT /api/uploads/[id]` com `fit` `crop` ou `pad`

#### Scenario: Mídia esquecida
- **WHEN** uma mídia enviada não foi ligada a nenhum post há mais de 24 horas
- **THEN** ela é apagada na próxima vez que a organização envia arquivo

#### Scenario: Vídeo grande em pedaços
- **WHEN** um dono envia vídeo por `POST /api/uploads/partes`
- **THEN** o envio é aceito em pedaços com limite de tamanho por pedaço; membros não podem usar esta rota

### Requirement: Ligação de mídia ao post
O sistema SHALL ligar ao post no máximo 10 mídias da organização, na ordem enviada, MUST recusar mídia que já está em outro post, e SHALL apagar arquivos que saíram do post ou do post apagado.

#### Scenario: Mídia de outro post
- **WHEN** o formulário envia uma mídia já ligada a outro post
- **THEN** a resposta é 409 "Essa mídia já está em outro post. Envie o arquivo de novo."

#### Scenario: Apagar mídia em uso
- **WHEN** alguém pede `DELETE /api/uploads/[id]` de uma mídia citada por um post
- **THEN** a resposta é 409

#### Scenario: Apagar post
- **WHEN** um post que não está em `publishing` é apagado
- **THEN** as mídias dele e os arquivos no disco são removidos

### Requirement: Arquivo público de mídia
O sistema SHALL servir sem login em `GET /api/media/[org]/[file]` somente caminhos na forma exata `<24 hex>/<48 hex>.<ext>` (extensões jpg, mp4, mov, png, mp3, m4a), sem listagem, com suporte a Range, porque é o endereço que a Meta baixa ao publicar.

#### Scenario: Caminho fora do padrão
- **WHEN** o nome não bate com o padrão ou o arquivo não existe
- **THEN** a resposta é 404 "Não encontrado."

#### Scenario: Range inválido
- **WHEN** o cabeçalho Range pede bytes fora do arquivo
- **THEN** a resposta é 416

#### Scenario: Sem APP_URL https
- **WHEN** `APP_URL` não começa com https
- **THEN** não há endereço público de mídia e a conferência do post acusa "O endereço público do sistema não está configurado"
