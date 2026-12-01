# Instagram: métricas e comentários

## Purpose
Conexão de contas do Instagram pela API oficial (colar token ou login do Instagram), renovação e teste do token, sincronização de métricas da conta e dos posts (com busca de histórico), painel e relatórios em texto por período, e leitura, estudo e resposta de comentários. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Conectar conta colando o token
O sistema SHALL conectar uma conta em `POST /api/instagram/connect` com `{ project, token }` (`connectInstagramFlow` em `src/lib/instagram/accounts.ts`), exigindo projeto da organização e token com 20+ caracteres. Token do login do Instagram MUST ser validado em `/me`, recusado se a conta não for profissional e, havendo `IG_APP_SECRET`, trocado por token de longa duração (sem troca, presume 60 dias). Token do login unificado do Facebook (EAA) SHALL listar as contas do Instagram das Páginas atribuídas e, havendo mais de uma sem `igUserId`, responder 200 com `choose` (lista sem token) para a tela escolher. O token MUST ser gravado criptografado e nunca devolvido.

#### Scenario: Token que enxerga várias contas
- **WHEN** um token EAA com duas contas do Instagram é colado sem `igUserId`
- **THEN** o sistema responde 200 com `choose` e não grava nada

#### Scenario: Conta pessoal
- **WHEN** o token pertence a uma conta que não é profissional
- **THEN** o sistema recusa a conexão

### Requirement: Login pelo Instagram (OAuth)
O sistema SHALL oferecer o login pelo Instagram apenas quando `IG_OAUTH_ENABLED=true`, `IG_APP_ID`, `IG_APP_SECRET` e um endereço de retorno (`IG_OAUTH_REDIRECT_URI` ou `APP_URL` + `/api/instagram/oauth/callback`) existirem (`src/lib/instagram/oauth.ts`). `GET /api/instagram/oauth/start?project=` MUST conferir o projeto da organização, assinar um `state` (usuário, organização, projeto e nonce; chave derivada de `AUTH_SECRET`, validade 10 minutos), gravar o nonce no cookie `ch_ig_oauth` e redirecionar para a autorização. `GET /api/instagram/oauth/callback` MUST exigir a sessão e o `state` do mesmo usuário, organização e navegador, trocar o código por token curto e depois longo, e sempre redirecionar para a tela do Instagram com `ig_ok` ou `ig_erro`. O escopo de publicar só SHALL ser pedido com `IG_PUBLISH_ENABLED=true`.

#### Scenario: Pessoa cancela a autorização
- **WHEN** o Instagram volta com `error_reason=user_denied`
- **THEN** o sistema redireciona com `ig_erro` "Você cancelou a autorização no Instagram. Nada foi conectado."

#### Scenario: State de outro navegador
- **WHEN** o callback chega sem o nonce correspondente no cookie
- **THEN** o sistema recusa e redireciona com mensagem para conectar de novo

### Requirement: Renovar e testar a conexão
O sistema SHALL testar a conta em `POST /api/instagram/accounts/[id]/test`, relendo o perfil em `/me` e atualizando usuário, tipo, seguidores e foto, e renovar em `POST /api/instagram/accounts/[id]/renew` (`renewInstagram`). A renovação MUST ser recusada com 409 quando o token tem menos de 24h e MUST NOT ser feita para tokens do login unificado do Facebook. Conta de outra organização MUST responder 404.

#### Scenario: Renovar token recém-obtido
- **WHEN** o token foi obtido há menos de 24 horas
- **THEN** o sistema responde 409 explicando que a Meta só renova após 24 horas

### Requirement: Sincronização de métricas
O sistema SHALL sincronizar em `POST /api/instagram/sync` (acesso `org+cron`): com login, as contas ativas do Instagram com token da organização da sessão (corpo opcional `{ project }` ou `{ account }`); com `CRON_TOKEN`, todas as organizações ativas, uma conta por vez (`syncAll` em `src/lib/instagram/sync.ts`). Cada conta SHALL renovar o token antes de vencer (falha na renovação vira aviso), gravar perfil e seguidores do dia, alcance/views diários da conta, mídias com métricas e o vínculo com posts do calendário pelo `externalIds.instagram`, e por fim ler os comentários dos posts recentes (falha vira aviso). Erro numa conta MUST ser gravado em `lastSyncError` sem interromper as demais. Token vencido MUST gerar erro pedindo novo token.

#### Scenario: Rotina diária
- **WHEN** a rotina chama a sincronização com o token de rotina e sem corpo
- **THEN** todas as organizações ativas são percorridas e a resposta traz `organizations`, `accounts`, `failed` e `results`

### Requirement: Busca de histórico
O sistema SHALL buscar histórico na primeira sincronização de uma conta (sem `lastSync` nem `mediaHistorySince`) ou quando pedido com `{ account, historico: true }` só com login (400 sem `account`); a rotina MUST NOT buscar histórico. O histórico SHALL trazer até 365 dias de posts e até 90 dias de métricas da conta, com tetos de 1.000 mídias, 1.500 chamadas e 4 minutos por rodada, guardando o que veio ao atingir um teto; a sincronização diária busca apenas os posts dos últimos 90 dias.

#### Scenario: Histórico pela rotina
- **WHEN** a rotina com `CRON_TOKEN` envia `historico: true`
- **THEN** o corpo é ignorado e o histórico não é buscado

### Requirement: Período do painel e dos relatórios
O sistema SHALL resolver o período (`src/lib/instagram/period.ts`, dias de Brasília) por `periodo=7d|30d|90d|mes|mes-passado`, `dias=N` (1 a 366) ou `de=AAAA-MM-DD&ate=AAAA-MM-DD` (até 12 meses, sem datas futuras, fim não antes do início), com padrão de 30 dias, comparando com o período anterior de mesmo tamanho. Período inválido MUST responder 400 com `error` e `field`.

#### Scenario: Data final antes da inicial
- **WHEN** o pedido traz `ate` anterior a `de`
- **THEN** o sistema responde 400 com `field: "ate"`

### Requirement: Painel da conta
O sistema SHALL devolver em `GET /api/instagram/dashboard?project=&account=&<período>` o painel de UMA conta conectada da organização (a pedida ou a primeira), lendo apenas o banco, com contas disponíveis, painel do período, total de posts, post mais antigo e indicador de modo demonstração. Sem conta conectada, MUST responder com `account: null`.

#### Scenario: Projeto sem conta
- **WHEN** o projeto não tem conta do Instagram conectada
- **THEN** a resposta traz `account: null` e `dashboard: null`

### Requirement: Relatórios em texto
O sistema SHALL gerar em `GET /api/instagram/report` (acesso `org+cron`) relatórios em texto plano por conta ativa: `tipo=segunda` (padrão), `tipo=raiox`, relatório "do período" quando há parâmetros de período e `tipo=comentarios` (estudo dos comentários do período, padrão 30 dias). Com login, só as contas da organização da sessão (filtro `project` opcional); com `CRON_TOKEN`, todas as organizações ativas, ignorando `project`. O relatório MUST apenas ler o banco, sem chamar a Meta.

#### Scenario: Relatório da segunda pela rotina
- **WHEN** a rotina chama `GET /api/instagram/report` com o token de rotina
- **THEN** a resposta traz um texto por conta ativa de cada organização ativa

### Requirement: Leitura de comentários
O sistema SHALL buscar comentários (com respostas) somente para leitura em `POST /api/instagram/comments/sync` com `{ account }` e um escopo: `media` (um post), período (`periodo`/`dias`/`de`+`ate`) ou, sem escopo, os posts dos últimos 30 dias (`syncComments` em `src/lib/instagram/comments.ts`), com tetos de mídias, chamadas e tempo por rodada. Comentário que sumiu no Instagram MUST ser apagado na busca seguinte. O sistema SHALL guardar em `InstagramComment` apenas @, texto, data, curtidas, vínculo de resposta, oculto, respondido e classificação, sem id de usuário ou foto, e MUST apagar os comentários ao desconectar a conta. Quando o Instagram informa mais comentários do que liberou, o sistema SHALL mostrar o aviso de diferença (`gapOf`).

#### Scenario: Conta de outra organização
- **WHEN** o pedido traz `account` de outra organização
- **THEN** o sistema responde 404

#### Scenario: Sem conta informada
- **WHEN** o corpo não traz `account`
- **THEN** o sistema responde 400 com `field: "account"`

### Requirement: Painel de comentários de um post e estudo do período
O sistema SHALL devolver em `GET /api/instagram/comments?media=<id Instagram>` ou `?post=<id do post>` a mídia, métricas, comentários guardados, aviso de diferença, estudo, relatório e situação da chave de resposta; post ainda não encontrado no Instagram MUST responder com `media: null` e o motivo. `GET /api/instagram/comments/study` SHALL fazer o estudo dos posts publicados no período para uma conta. A classificação SHALL usar a interface única de `src/lib/comments/classify.ts` com as categorias elogio, dúvida, objeção, preço, intenção, reclamação, marcação, spam e outro, pelo provedor de regras em português (`rules.ts`); o contrato de IA em sequência com fallback (`llm.ts`) MUST NOT chamar nenhum serviço enquanto não houver adaptador registrado.

#### Scenario: Post do calendário ainda não sincronizado
- **WHEN** `?post=` aponta para um post sem mídia correspondente sincronizada
- **THEN** a resposta traz `media: null` e orienta sincronizar a conta depois de publicado

### Requirement: Responder comentário
O sistema SHALL enviar resposta pública em `POST /api/instagram/comments/[id]/reply` com `{ message, confirm: true }` somente com `IG_COMMENT_REPLY_ENABLED=true` E `Organization.commentReplyEnabled` (ligada só pelo administrador); com qualquer chave desligada MUST responder 403 antes de ler ou enviar qualquer coisa. A mensagem MUST ter de 1 a 1000 caracteres, `confirm` diferente de `true` MUST gerar 409, comentário oculto MUST ser recusado, e resposta a uma resposta SHALL ir para o comentário pai. O sistema SHALL gravar a resposta como comentário próprio com quem enviou, marcar o original como respondido e registrar `comentario.respondido` no `AuditLog`. Ocultar e apagar comentários MUST NOT existir.

#### Scenario: Chave desligada
- **WHEN** a organização não tem a resposta liberada pelo administrador
- **THEN** o sistema responde 403 e nada é enviado ao Instagram

#### Scenario: Envio sem confirmação
- **WHEN** a resposta chega sem `confirm: true`
- **THEN** o sistema responde 409 lembrando que a resposta é pública
