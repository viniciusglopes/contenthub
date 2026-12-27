# Instagram: publicação automática

## Purpose
Cobre o agendador que publica no Instagram os posts aprovados (imagem, carrossel e reel), com travas contra publicação duplicada, e a ação "publicar agora". Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Duas chaves de publicação
O sistema MUST publicar somente quando `IG_PUBLISH_ENABLED=true` e a organização tem `publishEnabled` ligado pelo administrador da plataforma.

#### Scenario: Chave geral desligada
- **WHEN** o agendador roda sem `IG_PUBLISH_ENABLED=true`
- **THEN** responde `enabled: false` e não altera nenhum post

#### Scenario: Organização desligada
- **WHEN** a organização não tem a chave ou está inativa
- **THEN** seus posts não são processados

### Requirement: Agendador só por rotina
O sistema MUST executar `POST /api/instagram/publish-due` apenas com `Authorization: Bearer <CRON_TOKEN>`.

#### Scenario: Usuário logado
- **WHEN** um usuário chama a rota sem o token
- **THEN** a resposta é 401

### Requirement: Seleção dos posts
O sistema SHALL processar, por organização e até 10 por rodada, posts `scheduled` com aprovação registrada, `publishAt` vencido e sem espera pendente, além de travas paradas há mais de 10 minutos.

#### Scenario: Aprovação ausente
- **WHEN** um post agendado não tem `approval.at`
- **THEN** ele não é publicado

### Requirement: Trava contra duplicidade
O sistema MUST travar o post de forma atômica (`publishing` com `lockId`) e gravar cada passo, inclusive o id do container, antes do seguinte.

#### Scenario: Duas rodadas juntas
- **WHEN** outra rodada já travou o post
- **THEN** esta não o publica

#### Scenario: Retomada com container publicado
- **WHEN** o container consta como `PUBLISHED`
- **THEN** o sistema procura a mídia pela legenda e, sem confirmar, marca `failed` com `uncertain`

#### Scenario: Retomadas demais
- **WHEN** o post passa de 3 retomadas
- **THEN** vira `failed`

### Requirement: Tolerância de atraso
O sistema SHALL marcar `missed` em vez de publicar quando passou do horário mais que `IG_PUBLISH_TOLERANCE_MIN` (padrão 60 minutos).

#### Scenario: Atraso
- **WHEN** o agendador encontra o post depois da tolerância
- **THEN** ele vira `missed` e o fato vai para a auditoria

### Requirement: Publicação por container
O sistema SHALL criar o container na Meta (IMAGE, REELS ou CAROUSEL com um por item), aguardar ficar `FINISHED` e só então publicar, gravando o id, o link e `posted`.

#### Scenario: Processamento demorado
- **WHEN** o container não fica pronto na rodada
- **THEN** o post volta a `scheduled` para nova consulta em 1 minuto, e falha após 30 minutos

#### Scenario: Container vencido
- **WHEN** o estado é `EXPIRED`
- **THEN** um novo container é criado

### Requirement: Limite da conta
O sistema SHALL consultar o limite de publicações de 24 horas na própria API antes de criar ou publicar.

#### Scenario: Limite atingido
- **WHEN** o uso chegou ao total
- **THEN** o post espera 30 minutos, ou vira `missed` se já passou da tolerância

### Requirement: Tratamento de erros
O sistema SHALL classificar os erros da Meta e tentar de novo no máximo 2 vezes (após 2 e 10 minutos) os temporários.

#### Scenario: Erro definitivo
- **WHEN** a Meta recusa mídia, legenda ou permissão
- **THEN** o post vira `failed` com mensagem em português

#### Scenario: Tentativas esgotadas após chamar publicação
- **WHEN** a publicação foi chamada e as tentativas acabaram
- **THEN** o post fica `failed` e incerto

### Requirement: Conteúdo publicável
O sistema MUST publicar somente post marcado para Instagram, sem id do Instagram já gravado, com mídia em URL https, legenda até 2.200 caracteres e 30 hashtags, e formato `post`, `carrossel` ou `reel`.

#### Scenario: Hashtags do post
- **WHEN** há hashtags no campo que não estão na legenda
- **THEN** são acrescentadas ao fim dela

#### Scenario: Sem conta
- **WHEN** o projeto não tem conta do Instagram ativa com token
- **THEN** o post vira `failed`

### Requirement: Publicar agora e simulação
O sistema SHALL oferecer `POST /api/instagram/publish` com `postId`, usando o mesmo agendador, e `dryRun: true` para conferir sem publicar.

#### Scenario: Permissão e chaves
- **WHEN** um membro pede publicação real, ou alguma chave está desligada
- **THEN** a resposta é 403

#### Scenario: Post não aprovado
- **WHEN** o post não está `scheduled` com aprovação
- **THEN** a resposta é 409

#### Scenario: Simulação
- **WHEN** qualquer usuário envia `dryRun: true`
- **THEN** recebe o plano ou os erros e a conferência, sem publicar
