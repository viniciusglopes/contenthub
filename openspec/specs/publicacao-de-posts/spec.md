# Publicação de posts no Instagram

## Purpose
Gerencia os posts do calendário de cada organização, o fluxo de aprovação (rascunho, aguardando aprovação, agendado, publicando, publicado, falhou, perdeu o horário), o envio e o tratamento de mídia, e a publicação no Instagram pelo agendador, sempre atrás de duas chaves desligadas por padrão (geral e por cliente).
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c). Atualizado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Campos aceitos do navegador
O sistema MUST aceitar do navegador só os campos `title`, `content`, `caption`, `format`, `platforms`, `scheduledDate`, `scheduledTime`, `status`, `tags`, `hashtags`, `cta`, `productionNotes`, `mediaUrls` e `project` (mais `media` tratado à parte); `organization` MUST vir sempre da sessão. O projeto MUST ser da organização e `scheduledTime` MUST seguir o formato `HH:MM` (00:00 a 23:59).

#### Scenario: Horário inválido
- **WHEN** o post chega com `scheduledTime` igual a `9h`
- **THEN** a resposta é 400 no campo `scheduledTime`

#### Scenario: Post sem projeto
- **WHEN** um post é criado sem `project` válido da organização
- **THEN** a resposta é 400 no campo `project` (ou o projeto é recusado por não ser da organização)

### Requirement: Situação só muda pelo fluxo
O sistema MUST criar posts sempre como `draft`, exceto quando a criação ou importação informar `status: "posted"` (publicado por fora); na edição, o campo `status` MUST ser ignorado. Qualquer outra mudança de situação MUST passar pelo fluxo de aprovação.

#### Scenario: Criar post já aprovado
- **WHEN** o corpo de criação traz `status: "scheduled"`
- **THEN** o post é gravado como `draft`

### Requirement: Listar, criar, editar e apagar posts
O sistema SHALL oferecer `GET/POST /api/posts` e `GET/PUT/DELETE /api/posts/[id]` (acesso `org`), sempre filtrando pela organização. A listagem MUST aceitar `project`, `status`, `startDate`, `endDate`, `platform` e `fila=aprovacao` (estados `pending`, `approved`, `failed`, `missed` de qualquer data), limitada a 2000 posts. Post em `publishing` MUST recusar edição e exclusão com 409. Apagar um post MUST apagar as mídias dele.

#### Scenario: Apagar post em publicação
- **WHEN** alguém apaga um post com status `publishing`
- **THEN** a resposta é 409 e o post continua

#### Scenario: Falha ao ligar mídia na criação
- **WHEN** a criação traz `media` inválida
- **THEN** o post recém-criado é apagado e o erro volta para a tela

### Requirement: Importação em massa
O sistema SHALL aceitar `POST /api/posts/bulk` (acesso `org`) com `posts` de 1 a 500 itens, conferindo cada um (incluindo o projeto) antes de gravar qualquer um.

#### Scenario: Lista grande demais
- **WHEN** chegam 501 posts
- **THEN** a resposta é 400 e nada é gravado

### Requirement: Edição desfaz aprovação
O sistema MUST devolver para `pending` (com histórico "voltou_aprovacao" e limpeza da aprovação e do estado de publicação) um post `approved`, `scheduled`, `failed` ou `missed` que tiver algum campo realmente alterado; salvar sem mudança MUST não desfazer a aprovação. A gravação MUST conferir o estado de partida, e post marcado como incerto (`publish.uncertain`) MUST recusar edição com 409.

#### Scenario: Editar legenda de post agendado
- **WHEN** o dono altera a legenda de um post `scheduled`
- **THEN** o post volta para `pending` e precisa de nova aprovação

#### Scenario: Abrir e salvar sem mudar
- **WHEN** o post agendado é salvo com os mesmos valores
- **THEN** a situação continua `scheduled`

### Requirement: Ações do fluxo de aprovação
O sistema SHALL aceitar `POST /api/posts/[id]/workflow` com `action` em `request`, `approve`, `adjust`, `draft`, `retry` e `mark_posted`. Só quem pode gerenciar a organização (dono ou administrador) MUST poder `approve`, `adjust`, `retry` e `mark_posted`; membro recebe 403 e pode `request` e `draft`. Cada mudança MUST ser atômica (estado de partida no filtro, senão 409), entrar no histórico do post (últimos 60 registros) e, para aprovar, pedir ajuste, tentar de novo e marcar como publicado, no registro de auditoria. Ação desconhecida MUST dar 400 e post em `publishing` MUST dar 409.

#### Scenario: Membro tenta aprovar
- **WHEN** um membro sem permissão de gerenciar envia `action: "approve"`
- **THEN** a resposta é 403 pedindo a aprovação do dono

#### Scenario: Pedir ajuste
- **WHEN** o dono envia `adjust` com `note` em um post `pending`
- **THEN** o post volta a `draft` com a nota (até 500 caracteres) registrada

#### Scenario: Voltar para rascunho com publicação incerta
- **WHEN** alguém envia `draft` para post com `publish.uncertain`
- **THEN** a resposta é 409 pedindo conferir no Instagram primeiro

### Requirement: Conferência antes de aprovar
O sistema MUST aprovar só quando todos os itens da conferência estiverem ok: marcado para Instagram; formato `post`, `carrossel` ou `reel`; mídia compatível (post = 1 imagem, reel = 1 vídeo, carrossel = 2 a 10 mídias), sem problema de nível `erro`, com arquivo presente no servidor e `APP_URL` em https; legenda com até 2200 caracteres, 30 hashtags e 20 marcações; data e hora (Brasília) no futuro; e conta do Instagram ativa do projeto, não vencida e com permissão de publicar (conferida na Meta com cache de 24 horas). Post com pendência gravada pelo Estúdio (`blockers`) MUST ser recusado antes dessa conferência. Ao aprovar, o post MUST ir para `scheduled` com `publishAt` igual ao dia e horário marcados.

#### Scenario: Data no passado
- **WHEN** o dono aprova um post cujo horário já passou
- **THEN** a resposta é 400 listando o que falta

#### Scenario: Rascunho do Estúdio com pendência
- **WHEN** o dono aprova um post que tem `blockers`
- **THEN** a resposta é 400 "Ainda não dá para aprovar." seguida das pendências, e o post não muda

#### Scenario: Conta sem permissão de publicar
- **WHEN** a leitura do limite de publicação na Meta volta erro de permissão
- **THEN** a conta fica com `canPublish: false` e a aprovação é recusada pedindo reconectar com a permissão de publicar

### Requirement: Duas chaves de publicação
O sistema MUST publicar só com as duas chaves ligadas: `IG_PUBLISH_ENABLED` igual a `true` no servidor e `publishEnabled` da organização, que só o administrador da plataforma altera em Admin > Clientes. Com qualquer chave desligada, criar, aprovar e agendar MUST continuar permitido, mas nada sai, e a tela recebe a mensagem de publicação desligada.

#### Scenario: Chave do cliente desligada
- **WHEN** `IG_PUBLISH_ENABLED` está ligada mas a organização tem `publishEnabled` falso
- **THEN** o agendador pula a organização (conta em `skippedOrganizations`) e nenhum post dela é publicado

#### Scenario: Chave geral desligada
- **WHEN** `IG_PUBLISH_ENABLED` não é `true`
- **THEN** `POST /api/instagram/publish-due` responde `enabled: false` sem tocar em nenhum post

### Requirement: Publicar agora e simulação
O sistema SHALL aceitar `POST /api/instagram/publish` (acesso `org`): com `dryRun: true`, devolve o plano e a conferência sem publicar; sem `dryRun`, MUST exigir dono, as duas chaves ligadas (senão 403) e post `scheduled` já aprovado (senão 409), e então publicar pelo mesmo agendador, com a mesma trava.

#### Scenario: Membro tenta publicar agora
- **WHEN** um membro envia `{ postId }` sem `dryRun`
- **THEN** a resposta é 403

#### Scenario: Post em rascunho
- **WHEN** o dono pede publicar agora um post `draft`
- **THEN** a resposta é 409 dizendo que o post precisa estar aprovado

### Requirement: Agendador sem publicação duplicada
O sistema SHALL rodar o agendador por `POST /api/instagram/publish-due`, acessível só com `Authorization: Bearer` e `CRON_TOKEN` (login não entra). Em cada organização ativa com a chave ligada, MUST pegar até 10 posts `scheduled`, aprovados e com horário vencido, travando cada um atomicamente em `publishing` com um `lockId`; toda gravação seguinte MUST exigir a mesma trava. O id do container MUST ser gravado antes de publicar; na retomada, o sistema MUST consultar o estado do container em vez de criar outro. Trava parada há mais de 10 minutos MUST ser retomada, e mais de 3 retomadas MUST virar falha.

#### Scenario: Processo cai depois de publicar
- **WHEN** a rodada seguinte encontra o container com estado `PUBLISHED`
- **THEN** o sistema procura o post entre as 15 mídias recentes pela legenda e horário; achando, marca `posted`, senão marca falha com `publish.uncertain: true`

#### Scenario: Duas rodadas ao mesmo tempo
- **WHEN** dois processos tentam pegar o mesmo post
- **THEN** só um troca o post para `publishing` e o outro segue sem publicar

### Requirement: Tolerância de horário, limite e novas tentativas
O sistema MUST marcar o post como `missed` quando passar da tolerância do horário marcado (`IG_PUBLISH_TOLERANCE_MIN`, padrão 60 minutos) antes de criar ou publicar o container. Com o limite de publicações de 24h atingido (lido na API), MUST reagendar em 30 minutos. Erros temporários MUST ter no máximo 2 novas tentativas (2 e 10 minutos); erros documentados de mídia, legenda ou conta MUST virar `failed` com mensagem em português; container que demore mais de 30 minutos processando MUST virar falha. A ação `retry` do dono MUST exigir aprovação anterior e `confirm: true` quando a publicação estiver incerta.

#### Scenario: Agendador atrasado
- **WHEN** a rodada pega um post 2 horas depois do horário e a tolerância é de 60 minutos
- **THEN** o post vai para `missed` com a explicação e nada é publicado

#### Scenario: Publicado com sucesso
- **WHEN** o container fica `FINISHED` e a publicação devolve o id
- **THEN** o post vai para `posted` com `externalIds.instagram`, link quando disponível, histórico e auditoria `post.publicado`

### Requirement: Envio de mídia de um arquivo
O sistema SHALL aceitar `POST /api/uploads` (acesso `org`) com o arquivo no corpo, identificando o tipo pelos primeiros bytes (não pela extensão). JPEG, PNG e WebP até 30 MB MUST virar JPEG sRGB com largura entre 320 e 1440 px e até 8 MB; MP4 e MOV até 300 MB MUST ser analisados. HEIC e GIF MUST ser recusados com 415, assim como tipos desconhecidos. A cota por organização é de 5 GB (alterável por `MEDIA_QUOTA_MB`) e estourar MUST dar 413. `GET /api/uploads` devolve espaço usado, cota e limites.

#### Scenario: Foto do iPhone em HEIC
- **WHEN** chega um arquivo HEIC
- **THEN** a resposta é 415 explicando como mudar para formato compatível

#### Scenario: Espaço cheio
- **WHEN** o espaço usado da organização já atingiu a cota
- **THEN** a resposta é 413 e nada é gravado

### Requirement: Problemas de mídia e ajuste de proporção
O sistema MUST registrar em cada mídia os problemas encontrados com nível `erro` ou `aviso`: imagem fora da proporção 4:5 a 1,91:1 é erro; vídeo fora de H.264/HEVC, áudio que não seja AAC, duração fora de 3 s a 15 min, largura acima de 1920 px ou fps fora de 23 a 60 é erro; vídeo fora de 9:16, acima de 25 Mbps ou sem início rápido é aviso. `PUT /api/uploads/[id]` com `fit` `crop` ou `pad` MUST reprocessar só imagens com problema de proporção, gerando arquivo novo.

#### Scenario: Ajustar imagem larga com fundo
- **WHEN** a pessoa envia `{ fit: "pad" }` para uma imagem 2:1
- **THEN** a imagem é encaixada sobre fundo desfocado dela mesma dentro da proporção aceita e o arquivo antigo é apagado

#### Scenario: Ajuste em vídeo
- **WHEN** `fit` é pedido para uma mídia de vídeo
- **THEN** a resposta é 400

### Requirement: Ligação de mídia a post e limpeza
O sistema MUST aceitar no post no máximo 10 mídias, todas da organização e livres ou já deste post (mídia de outro post dá 409); as mídias que saírem da lista MUST ser apagadas. Mídia enviada e nunca ligada a post MUST ser apagada depois de 24 horas. `DELETE /api/uploads/[id]` MUST recusar com 409 mídia em uso em post.

#### Scenario: Reaproveitar mídia de outro post
- **WHEN** a lista de mídias traz um id já ligado a outro post
- **THEN** a resposta é 409 pedindo enviar o arquivo de novo

### Requirement: Vídeo grande em pedaços
O sistema SHALL aceitar `POST /api/uploads/partes` (acesso `owner`) com pedaços de até 4 MB (`envio` de 32 hex, `de`, `total`, `name`) para vídeos de até 1 GB, com no máximo 2 envios abertos por organização, reserva de 5 GB livres no disco e retomada pelo `next` quando o pedaço vier repetido ou fora de ordem. Ao completar, só MP4 ou MOV MUST virar mídia.

#### Scenario: Terceiro envio simultâneo
- **WHEN** já há dois vídeos sendo recebidos e começa outro
- **THEN** a resposta é 409

### Requirement: Arquivo público de mídia
O sistema SHALL servir `GET /api/media/[org]/[file]` sem login, aceitando só a forma exata de 24 hex para a organização e 48 hex com extensão `jpg`, `mp4`, `mov`, `png`, `mp3` ou `m4a` para o arquivo (nome sorteado de 192 bits, sem listagem), com suporte a `Range` (206/416), `X-Robots-Tag: noindex` e cache imutável. Qualquer outro caminho MUST dar 404.

#### Scenario: Tentativa de subir de pasta
- **WHEN** o pedido traz `..` ou um nome fora do padrão
- **THEN** a resposta é 404 sem ler o disco fora da pasta de mídia
