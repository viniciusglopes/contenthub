# Posts e publicação

## Purpose
Projetos da organização, posts com fluxo de aprovação (rascunho, aguardando aprovação, agendado, publicando, publicado, falhou, perdeu o horário), envio e entrega de mídia, contas sociais por projeto e publicação no Instagram pela API oficial com agendador por `CRON_TOKEN`, sempre atrás de duas chaves desligadas por padrão. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Projetos da organização
O sistema SHALL listar os projetos ativos da organização da sessão (`GET /api/projects`), criar projeto com nome de 2 a 80 caracteres, slug único dentro da organização, descrição, cor `#rrggbb`, ícone e plataformas entre `instagram`, `tiktok`, `youtube`, `facebook`, `twitter` (`POST`), e ler/editar em `GET|PUT /api/projects/[id]`. Tirar um projeto de cena MUST ser feito com `active: false`, sem apagar nada. Todo id de projeto vindo do navegador MUST ser conferido com `assertProject` (`src/lib/orgs.ts`), que responde 404 se o projeto não for da organização.

#### Scenario: Nome repetido
- **WHEN** a organização cria um segundo projeto com o mesmo nome
- **THEN** o slug recebe sufixo numérico (`-2`, `-3`...)

#### Scenario: Projeto de outra organização
- **WHEN** um post ou conta social é criado apontando para projeto de outra organização
- **THEN** o sistema responde 404

### Requirement: Criação, edição e importação de posts
O sistema SHALL aceitar do navegador apenas os campos listados em `src/lib/posts.ts` (título, conteúdo, legenda, formato, plataformas, data, horário `HH:MM`, tags, hashtags, CTA, notas, `mediaUrls`, projeto), MUST nunca aceitar `organization` do corpo e MUST ignorar `status` na edição; na criação/importação o status só pode ser `posted` ou vira `draft`. `GET /api/posts` SHALL filtrar por projeto, status, período (`startDate`/`endDate`), plataforma e `fila=aprovacao` (pendentes, aprovados, com falha e perdidos), com teto de 2000. `POST /api/posts/bulk` SHALL importar até 500 posts, conferindo todos antes de gravar.

#### Scenario: Horário inválido
- **WHEN** o post chega com `scheduledTime` "9h"
- **THEN** o sistema responde 400 com `field: "scheduledTime"`

#### Scenario: Tentar aprovar pela edição
- **WHEN** `PUT /api/posts/[id]` envia `status: "scheduled"`
- **THEN** o campo é descartado e a situação não muda

### Requirement: Edição de post aprovado volta para aprovação
O sistema SHALL, ao editar de fato (algum campo diferente do gravado) um post aprovado, agendado, com falha ou perdido, devolvê-lo para `pending`, limpando aprovação e dados de publicação, e registrar no histórico. A gravação MUST incluir o estado de partida no filtro, MUST recusar com 409 edição ou exclusão de post em `publishing` e MUST recusar edição de post com publicação incerta (`publish.uncertain`). Salvar sem alterar nada MUST NOT desfazer a aprovação.

#### Scenario: Legenda alterada após aprovação
- **WHEN** um post `scheduled` tem a legenda alterada
- **THEN** o post volta para `pending` e precisa de nova aprovação

### Requirement: Fluxo de aprovação
O sistema SHALL mudar a situação do post somente por `POST /api/posts/[id]/workflow` com `action` entre `request`, `approve`, `adjust`, `draft`, `retry` e `mark_posted` (`src/lib/workflow.ts`), cada transição atômica conferindo o estado de partida (409 se mudou). `approve`, `adjust`, `retry` e `mark_posted` MUST ser exclusivos do dono ou administrador (403 para membro). Aprovar MUST exigir a conferência `checkPost` completa: Instagram marcado, formato `post`/`carrossel`/`reel`, mídia compatível com o formato (post 1 imagem, reel 1 vídeo, carrossel 2 a 10), sem problema de nível erro, arquivo presente, `APP_URL` https, legenda dentro de 2200 caracteres/30 hashtags/20 menções, data e hora futura (horário de Brasília) e conta do Instagram do projeto conectada, válida e com permissão de publicar (conferida na Meta, com cache de 24h). Aprovado, o post vira `scheduled` com `publishAt`. O histórico do post guarda até 60 entradas e aprovação, ajuste, nova tentativa e marcar como publicado vão para o `AuditLog`. `GET /api/posts/[id]/workflow` SHALL devolver post, conferência, chaves de publicação, `canApprove` e tolerância.

#### Scenario: Membro pede aprovação
- **WHEN** um membro envia `action: "request"` para um rascunho
- **THEN** o post vai para `pending` com quem pediu e quando

#### Scenario: Aprovar sem mídia
- **WHEN** o dono aprova um post sem imagem nem vídeo
- **THEN** o sistema responde 400 "Ainda não dá para aprovar. Falta: ..."

#### Scenario: Tentar de novo com publicação incerta
- **WHEN** o dono envia `retry` para um post com `publish.uncertain` sem `confirm: true`
- **THEN** o sistema responde 409 pedindo conferir no Instagram antes

### Requirement: Envio de mídia
O sistema SHALL receber UM arquivo por `POST /api/uploads` com o corpo cru do pedido (rota fora do proxy, sessão conferida por `route("org")`), identificar o tipo pelo conteúdo, aceitar JPEG/PNG/WebP (até 30 MB, convertidos para JPEG de até 1440 px) e MP4/MOV (até 300 MB, com duração, codec, dimensões e quadros lidos do arquivo), registrando problemas de padrão do Instagram como aviso ou erro (`src/lib/media`). HEIC e GIF MUST ser recusados com 415, arquivo vazio com 400, e a cota por organização (padrão 5 GB, `MEDIA_QUOTA_MB`) MUST gerar 413 quando estourada. `PUT /api/uploads/[id]` SHALL recortar (`crop`) ou ajustar com fundo (`pad`) imagem fora da proporção 4:5 a 1,91:1; `DELETE` apaga mídia que não está em post (409 se estiver). `GET /api/uploads` devolve uso, cota e limites.

#### Scenario: Foto HEIC
- **WHEN** o arquivo enviado é HEIC
- **THEN** o sistema responde 415 explicando como enviar em JPG

#### Scenario: Mídia abandonada
- **WHEN** uma mídia enviada fica mais de 24h sem post
- **THEN** ela é apagada na próxima limpeza (`cleanupOrphans`, chamada a cada envio)

### Requirement: Mídia ligada ao post
O sistema SHALL ligar ao post a lista ordenada de mídias recebida (máximo 10), exigindo que cada id seja da organização e esteja livre ou já pertença ao post (409 se estiver em outro post), e MUST apagar os arquivos das mídias retiradas e, ao apagar o post, todos os arquivos dele. Criar post com mídia inválida MUST desfazer o post recém-criado.

#### Scenario: Mídia de outro post
- **WHEN** o post recebe uma mídia já ligada a outro post
- **THEN** o sistema responde 409 "Essa mídia já está em outro post"

### Requirement: Entrega pública de mídia
O sistema SHALL servir os arquivos sem login em `GET /api/media/[org]/[file]`, aceitando apenas o formato exato `<24 hex>/<48 hex>.<jpg|mp4|mov|png|mp3|m4a>` dentro de `MEDIA_DIR` (padrão `/data/media` em produção), com suporte a `Range` (206, ou 416 para faixa inválida), cache imutável, `nosniff` e `noindex`. O sistema MUST NOT oferecer listagem; nome fora do padrão ou arquivo ausente responde 404.

#### Scenario: Tentativa de travessia de caminho
- **WHEN** alguém pede um arquivo com `..` ou nome fora do padrão
- **THEN** o sistema responde 404

### Requirement: Contas sociais por projeto
O sistema SHALL listar, criar, ler, editar e apagar contas sociais da organização (`/api/social-accounts`, `/api/social-accounts/[id]`), exigindo projeto da organização, gravando credenciais criptografadas (`sealCredentials`) e nunca devolvendo os segredos. Credencial enviada em branco MUST manter a gravada. Apagar a conta MUST apagar junto os comentários do Instagram guardados dela.

#### Scenario: Desconectar conta
- **WHEN** `DELETE /api/social-accounts/[id]` é chamado
- **THEN** a resposta traz `deleted: true` e quantos comentários foram removidos

### Requirement: Duas chaves de publicação
O sistema SHALL publicar somente quando `IG_PUBLISH_ENABLED=true` E `Organization.publishEnabled` estiver ligado (só o administrador liga, em Admin › Clientes). Com qualquer uma desligada, o post MUST poder ser aprovado e agendado, `publishSwitch` devolve a mensagem "Publicação automática desligada para esta conta" e nada sai.

#### Scenario: Chave do cliente desligada
- **WHEN** o dono pede "publicar agora" com `publishEnabled` falso
- **THEN** o sistema responde 403 e nada é publicado

### Requirement: Publicar agora e conferência sem publicar
O sistema SHALL, em `POST /api/instagram/publish` com `{ postId, dryRun: true }`, apenas devolver o plano e a conferência do post; sem `dryRun`, MUST exigir dono, as duas chaves ligadas e post `scheduled` aprovado, antecipar `publishAt` para agora e passar pelo mesmo agendador (`runOrganization`) com a mesma trava.

#### Scenario: Post em rascunho
- **WHEN** o dono pede publicar agora um post não aprovado
- **THEN** o sistema responde 409 "O post precisa estar aprovado para ser publicado."

### Requirement: Agendador de publicação
O sistema SHALL expor `POST /api/instagram/publish-due` apenas com `Authorization: Bearer <CRON_TOKEN>` (acesso `cron`), que com `IG_PUBLISH_ENABLED` desligada responde `enabled: false` sem tocar em nada e, ligada, percorre as organizações ativas com `publishEnabled`, até 10 posts por rodada (`src/lib/instagram/scheduler.ts`). Cada post MUST ser travado de forma atômica (`status: publishing` + `lockId`), com retomada de travas paradas há mais de 10 minutos; o agendador SHALL consultar o estado de container já existente antes de criar outro, ler o limite de publicações de 24h da API, criar container (carrossel: um por item e depois o do conjunto), esperar ficar pronto e publicar, gravando `externalIds.instagram` e `externalIds.instagramPermalink` e registrando `post.publicado`. Passada a tolerância `IG_PUBLISH_TOLERANCE_MIN` (padrão 60 minutos), o post MUST virar `missed` sem publicar; erro permanente da Meta MUST virar `failed` com mensagem traduzida; erro temporário MUST ter no máximo 2 novas tentativas (2 e 10 minutos depois).

#### Scenario: Duas rodadas simultâneas
- **WHEN** duas chamadas do agendador pegam o mesmo post ao mesmo tempo
- **THEN** só uma obtém a trava e o post é publicado uma única vez

#### Scenario: Processo caiu após criar o container
- **WHEN** a rodada seguinte encontra `publish.containerId` gravado
- **THEN** pergunta ao Instagram o estado do container e retoma sem duplicar; se o estado é `PUBLISHED` e não acha o post recente com a mesma legenda, marca falha incerta pedindo conferência

#### Scenario: Horário perdido
- **WHEN** o agendador chega a um post mais de 60 minutos depois do horário
- **THEN** o post vai para `missed`, registra `post.perdeu_horario` e aguarda decisão humana
