# Posts, aprovação e publicação no Instagram

## Purpose
Descreve como o ContentHub organiza projetos e posts de cada organização, o fluxo de aprovação (rascunho, aguardando aprovação, agendado, publicando, publicado, falhou, perdeu o horário), o envio e a guarda de mídia em disco, e a publicação agendada no Instagram feita pelo agendador. Toda rota nasce de `route()` (`src/lib/api.ts`) com acesso `org` (sessão da organização), exceto o arquivo público de mídia (`public`) e o agendador (`cron`). Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Projetos da organização
O sistema SHALL listar em `GET /api/projects` só os projetos ativos da organização da sessão, ordenados por nome, e SHALL criar projetos em `POST /api/projects` com nome de 2 a 80 caracteres, slug único dentro da organização (sufixo `-2`, `-3`... em caso de colisão), descrição de até 300 caracteres, cor só no formato `#RRGGBB` e plataformas filtradas para `instagram`, `tiktok`, `youtube`, `facebook` e `twitter`. Projetos MUST NOT ser apagados: `PUT /api/projects/[id]` aceita `{ active: false }` para tirá-los de cena.

#### Scenario: Nome curto demais
- **WHEN** a pessoa envia `POST /api/projects` com nome de 1 caractere
- **THEN** a resposta é 400 com a mensagem "Dê um nome ao projeto." no campo `name`

#### Scenario: Slug repetido
- **WHEN** já existe um projeto com slug `loja` na organização e outro com o mesmo nome é criado
- **THEN** o novo projeto recebe o slug `loja-2` e a resposta é 201

### Requirement: Criação e listagem de posts
O sistema SHALL aceitar do navegador apenas os campos `title`, `content`, `caption`, `format`, `platforms`, `scheduledDate`, `scheduledTime`, `status`, `tags`, `hashtags`, `cta`, `productionNotes`, `mediaUrls`, `project` e `media`; o campo `organization` MUST vir sempre da sessão. Na criação o status MUST ser `draft`, salvo quando vier `posted` (publicado por fora). O horário MUST seguir `HH:MM` (00:00 a 23:59) e o projeto MUST pertencer à organização. `GET /api/posts` SHALL filtrar por `project`, `status`, `platform` e intervalo `startDate`/`endDate`, limitado a 2.000 posts ordenados por data e hora; com `?fila=aprovacao` SHALL trazer os posts em `pending`, `approved`, `failed` e `missed` de qualquer mês.

#### Scenario: Horário inválido
- **WHEN** um post é criado com `scheduledTime` igual a `9h`
- **THEN** a resposta é 400 com "Informe o horário no formato 09:00."

#### Scenario: Status forjado na criação
- **WHEN** o corpo de `POST /api/posts` traz `status: "scheduled"`
- **THEN** o post é gravado como `draft` com histórico "criado"

#### Scenario: Mídia inválida desfaz o post
- **WHEN** o post é criado com uma lista de mídias que falha na ligação
- **THEN** o post recém-criado é apagado e o erro é devolvido

### Requirement: Importação em massa de posts
O sistema SHALL aceitar em `POST /api/posts/bulk` uma lista `posts` de 1 a 500 itens, conferindo cada um (campos permitidos e projeto da organização) antes de gravar qualquer um, e SHALL responder 201 com `{ count, posts }`.

#### Scenario: Lista acima do limite
- **WHEN** a lista tem 501 posts
- **THEN** a resposta é 400 com "No máximo 500 posts por vez." e nada é gravado

#### Scenario: Lista vazia
- **WHEN** `posts` está ausente ou vazio
- **THEN** a resposta é 400 com "Envie a lista de posts."

### Requirement: Edição e exclusão de posts protegidas durante a publicação
O sistema SHALL recusar com 409 a edição (`PUT /api/posts/[id]`) e a exclusão (`DELETE /api/posts/[id]`) de post em `publishing`, e SHALL recusar com 409 a edição de post com publicação incerta (`publish.uncertain`). A edição MUST NOT mudar o status diretamente e SHALL contar só campos que mudaram de verdade; quando houver mudança em post `approved`, `scheduled`, `failed` ou `missed`, o post SHALL voltar para `pending`, perdendo a aprovação, com histórico "voltou_aprovacao". A gravação SHALL incluir o status de partida no filtro, devolvendo 409 se o agendador tomou o post no meio. Apagar o post SHALL apagar também os arquivos de mídia dele.

#### Scenario: Editar post aprovado
- **WHEN** a legenda de um post `scheduled` é alterada
- **THEN** o post volta para `pending`, `publishAt` e a aprovação são limpos e o histórico registra "Editado depois de aprovado: precisa de nova aprovação"

#### Scenario: Salvar sem mudar nada
- **WHEN** um post aprovado é aberto e salvo com os mesmos valores
- **THEN** a aprovação é mantida e o status não muda

#### Scenario: Apagar durante publicação
- **WHEN** `DELETE /api/posts/[id]` é chamado para um post em `publishing`
- **THEN** a resposta é 409 e o post não é apagado

### Requirement: Fluxo de aprovação por ações
O sistema SHALL aceitar em `POST /api/posts/[id]/workflow` as ações `request`, `approve`, `adjust`, `draft`, `retry` e `mark_posted`, cada uma atômica (estado de partida no filtro do update; conflito devolve 409 "O post mudou de situação enquanto você olhava."). `approve`, `adjust`, `retry` e `mark_posted` MUST ser exclusivas de quem pode gerenciar (dono ou administrador), devolvendo 403 para membro. Nenhuma ação SHALL valer para post em `publishing` (409). Ação desconhecida SHALL devolver 400. Aprovação, pedido de ajuste, nova tentativa e marcação manual SHALL ir para o AuditLog; o histórico do post guarda no máximo as 60 entradas mais recentes.

#### Scenario: Membro pede aprovação
- **WHEN** um membro envia `action: "request"` para um post em `draft`, `failed` ou `missed`
- **THEN** o post passa para `pending` com o nome de quem pediu e a data do pedido

#### Scenario: Membro tenta aprovar
- **WHEN** um membro envia `action: "approve"`
- **THEN** a resposta é 403 "Só o dono da conta pode aprovar. Peça a aprovação."

#### Scenario: Pedido de ajuste
- **WHEN** o dono envia `action: "adjust"` com nota para um post `pending`, `approved` ou `scheduled`
- **THEN** o post volta para `draft`, a nota (até 500 caracteres, padrão "Precisa de ajuste.") fica em `review.note` e a aprovação é removida

#### Scenario: Marcar como publicado à mão
- **WHEN** o dono envia `action: "mark_posted"`
- **THEN** o post vai para `posted` com histórico "Marcado como publicado à mão"

### Requirement: Conferência antes de aprovar
O sistema SHALL, ao aprovar, rodar a conferência `checkPost` e MUST recusar com 400 listando o que falta quando algum item falhar ou quando o post tiver `blockers`. Os itens são: marcado para o Instagram; formato `post`, `carrossel` ou `reel`; mídia compatível (post = 1 imagem, reel = 1 vídeo, carrossel = 2 a 10 mídias, sem problemas de nível "erro", arquivo presente no disco e `APP_URL` em https); legenda até 2.200 caracteres, 30 hashtags e 20 menções; data e hora no futuro; conta do Instagram do projeto ativa, com token não vencido e permissão de publicar. A permissão SHALL ser sondada na Meta (leitura do limite de publicação) quando a última conferência positiva tiver mais de 24 horas. Ao aprovar, o post SHALL ir para `scheduled` com `publishAt` igual ao dia e horário de Brasília marcados. `GET /api/posts/[id]/workflow` SHALL devolver o post, a conferência, as chaves de publicação, se quem olha pode aprovar e a tolerância em minutos.

#### Scenario: Aprovar com data no passado
- **WHEN** o dono aprova um post cujo horário já passou
- **THEN** a resposta é 400 começando por "Ainda não dá para aprovar. Falta:" e citando que o horário já passou

#### Scenario: Conta sem permissão de publicar
- **WHEN** a sonda na Meta devolve erro de permissão, token inválido ou conta não profissional
- **THEN** a conta é marcada com `canPublish = false` e o item "conta" falha pedindo nova conexão com a permissão de publicar

### Requirement: Nova tentativa de publicação
O sistema SHALL permitir `retry` só para posts em `failed` ou `missed` que tenham aprovação registrada, repetindo a conferência sem exigir data futura, e devolvendo o post a `scheduled` com vencimento imediato e contadores de tentativa zerados. Quando a publicação anterior estiver incerta (`publish.uncertain`), a ação MUST exigir `confirm: true`; sem confirmação a resposta é 409 pedindo conferência no perfil.

#### Scenario: Retry incerto sem confirmação
- **WHEN** o dono envia `retry` sem `confirm` para um post com `publish.uncertain`
- **THEN** a resposta é 409 explicando que o Instagram pode ter publicado o post

#### Scenario: Retry de post não aprovado
- **WHEN** o post em `failed` não tem `approval.at`
- **THEN** a resposta é 409 "Esse post precisa ser aprovado de novo."

### Requirement: Duas chaves de publicação
O sistema SHALL publicar no Instagram somente quando a chave geral `IG_PUBLISH_ENABLED` for exatamente `true` E a organização tiver `publishEnabled === true`. Com qualquer uma desligada, criar, aprovar e agendar continuam permitidos, mas nada sai sozinho, e a tela recebe a mensagem "Publicação automática desligada para esta conta.".

#### Scenario: Chave geral desligada
- **WHEN** `IG_PUBLISH_ENABLED` não é `true` e o agendador roda
- **THEN** a resposta traz `enabled: false` e a mensagem "Publicação automática desligada (IG_PUBLISH_ENABLED). Nada foi publicado." sem tocar em nenhum post

#### Scenario: Organização com chave desligada
- **WHEN** a chave geral está ligada mas a organização não tem `publishEnabled`
- **THEN** o agendador pula a organização e a conta em `skippedOrganizations`

### Requirement: Publicar agora e simulação
O sistema SHALL aceitar em `POST /api/instagram/publish` o corpo `{ postId, dryRun: true }`, que devolve o plano de publicação e a conferência sem publicar nada, e `{ postId }`, que publica imediatamente um post já aprovado passando pelo mesmo agendador. Publicar agora MUST exigir quem pode gerenciar (403 "Só o dono da conta pode publicar."), as duas chaves ligadas (403) e post em `scheduled` com aprovação (409).

#### Scenario: Simulação
- **WHEN** um membro envia `{ postId, dryRun: true }`
- **THEN** recebe `enabled`, o plano (`IMAGE`, `CAROUSEL` ou `REELS`) ou a lista de erros e a conferência, sem publicação

#### Scenario: Outra rodada já pegou o post
- **WHEN** o post já foi travado por outra rodada do agendador
- **THEN** a resposta é 409 "Esse post já está sendo publicado por outra rodada."

### Requirement: Agendador de publicação sem duplicidade
O sistema SHALL expor `POST /api/instagram/publish-due` apenas com `Authorization: Bearer` do `CRON_TOKEN` (login não entra). A rodada SHALL percorrer as organizações ativas com publicação ligada e publicar até 10 posts por organização em `scheduled`, aprovados, com `publishAt` vencido e sem espera pendente. Cada post SHALL ser travado atomicamente (troca de `scheduled` para `publishing` com id de trava) e todo passo seguinte MUST exigir a mesma trava; travas paradas há mais de 10 minutos SHALL ser retomadas. O id do container SHALL ser gravado antes de publicar, para que a retomada consulte o estado do container em vez de criar outro post. Em sucesso o post vai para `posted` com `externalIds.instagram` e, quando houver, o permalink. A resposta SHALL trazer contagens de publicados, falhas, perdidos e aguardando.

#### Scenario: Chamada sem token de rotina
- **WHEN** alguém logado chama `POST /api/instagram/publish-due` sem o Bearer do `CRON_TOKEN`
- **THEN** a chamada é recusada e nada é publicado

#### Scenario: Processo morreu após criar o container
- **WHEN** uma rodada encontra um post em `publishing` com trava velha e container já criado
- **THEN** consulta o container no Instagram e, se já estiver publicado, só grava o id em vez de publicar de novo

### Requirement: Tolerância, novas tentativas e limite da Meta
O sistema SHALL marcar o post como `missed` (perdeu o horário) quando passar da tolerância depois do horário marcado, sendo a tolerância `IG_PUBLISH_TOLERANCE_MIN` (mínimo 1) ou 60 minutos por padrão. Falhas temporárias SHALL ter no máximo 2 novas tentativas, após 2 e 10 minutos; limite de publicações em 24 horas atingido SHALL reagendar em 30 minutos; container em processamento SHALL ser reconsultado a cada minuto por até 30 minutos. Antes de criar o container o sistema MUST ler o limite de publicação da conta e recusar quando usado >= total.

#### Scenario: Atraso além da tolerância
- **WHEN** o post deveria ter saído há mais de 60 minutos (tolerância padrão)
- **THEN** o post vai para `missed` com o motivo e o horário marcado no histórico

#### Scenario: Limite de 24 horas atingido
- **WHEN** a conta já usou todas as publicações das últimas 24 horas e ainda está dentro da tolerância
- **THEN** o post volta para `scheduled` com nova tentativa em 30 minutos

### Requirement: Plano de publicação por formato
O sistema SHALL montar a legenda final juntando à legenda as hashtags do post que ainda não aparecem nela, e SHALL planejar: `post` como IMAGE (1 imagem JPEG), `carrossel` como CAROUSEL (2 a 10 itens, imagens JPEG ou vídeos) e `reel` como REELS (1 vídeo MP4 ou MOV). Toda mídia MUST estar em URL https. Post que já tem `externalIds.instagram` MUST ser recusado. Outros formatos SHALL ser recusados com "ainda não é publicado pelo ContentHub (só post, carrossel e reel)".

#### Scenario: Post com PNG
- **WHEN** um post de formato `post` aponta para uma URL `.png`
- **THEN** o plano é recusado com "A imagem precisa ser JPEG"

#### Scenario: Post já publicado
- **WHEN** o post tem `externalIds.instagram`
- **THEN** o plano é recusado com "Esse post já foi publicado no Instagram."

### Requirement: Envio de mídia em disco por organização
O sistema SHALL receber em `POST /api/uploads` um arquivo por pedido (corpo cru, `?name=` e `?fit=crop|pad` opcionais), gravando na pasta da organização da sessão sob `MEDIA_DIR` (padrão `/data/media` em produção) com nome sorteado de 48 caracteres hexadecimais. Imagens JPEG, PNG e WebP até 30 MB SHALL ser convertidas para JPEG (rotação EXIF, sem transparência, largura entre 320 e 1440 px, menos de 8 MB); vídeos MP4 e MOV até 300 MB SHALL ser guardados com suas características e problemas apontados. HEIC, GIF e tipos desconhecidos MUST ser recusados com 415. A cota por organização SHALL ser `MEDIA_QUOTA_MB` ou 5 GB, e estourar tamanho ou cota devolve 413. `GET /api/uploads` SHALL devolver espaço usado, cota e limites. Mídia nunca ligada a post SHALL ser apagada após 24 horas (limpeza disparada a cada novo envio).

#### Scenario: Foto HEIC
- **WHEN** a pessoa envia uma foto HEIC
- **THEN** a resposta é 415 explicando como enviar em formato compatível

#### Scenario: Cota cheia
- **WHEN** o espaço usado da organização já atingiu a cota
- **THEN** a resposta é 413 e o arquivo não é gravado

#### Scenario: Imagem fora da proporção
- **WHEN** uma imagem fica fora de 4:5 a 1,91:1 sem `fit`
- **THEN** ela é aceita com problema de nível "erro" de código `proporcao`, e `PUT /api/uploads/[id]` com `{ fit: "crop" | "pad" }` pode ajustá-la

### Requirement: Ligação e exclusão de mídia
O sistema SHALL ligar ao post a lista ordenada de ids de mídia em `media`, com no máximo 10 itens, aceitando só mídias da organização livres ou já deste post (409 se estiver em outro post), e SHALL apagar as que saíram da lista. `DELETE /api/uploads/[id]` SHALL recusar com 409 mídia que esteja em um post. `PUT /api/uploads/[id]` SHALL recusar ajuste de vídeo com 400.

#### Scenario: Mídia de outro post
- **WHEN** um post tenta usar uma mídia já ligada a outro post
- **THEN** a resposta é 409 "Essa mídia já está em outro post. Envie o arquivo de novo."

#### Scenario: Apagar mídia em uso
- **WHEN** `DELETE /api/uploads/[id]` é chamado para mídia ligada a um post
- **THEN** a resposta é 409 "Essa mídia está em um post. Tire do post e salve."

### Requirement: Arquivo público de mídia para a Meta
O sistema SHALL servir `GET /api/media/[org]/[file]` sem login, aceitando só o formato exato de 24 hexadecimais para a organização e 48 hexadecimais com extensão conhecida para o arquivo, sem listagem, e respondendo 404 sem cache para qualquer outro caminho ou arquivo ausente. A resposta SHALL suportar `Range` (206, ou 416 para faixa inválida) e cabeçalhos `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` e `X-Robots-Tag: noindex`.

#### Scenario: Caminho com travessia
- **WHEN** o pedido traz `..` ou um nome fora do padrão
- **THEN** a resposta é 404 "Não encontrado."

#### Scenario: Pedido parcial de vídeo
- **WHEN** a Meta pede `Range: bytes=0-1023` de um MP4
- **THEN** a resposta é 206 com `Content-Range` e 1.024 bytes
