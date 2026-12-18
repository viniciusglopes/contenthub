# Instagram: conexão de conta, sincronização e métricas

## Purpose
Conecta contas profissionais do Instagram a projetos de uma organização (token colado ou login pelo Instagram), guarda o token criptografado com controle de validade e renovação, sincroniza perfil, alcance/visualizações diários e posts com suas métricas, e monta o painel por período e relatórios em texto plano. Tudo é só leitura na Meta.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Conexão por token colado
O sistema MUST conectar uma conta pelo `POST /api/instagram/connect` (acesso `org`) somente quando o projeto informado for da organização da sessão, o token limpo (sem espaços e sem prefixo "Bearer") tiver ao menos 20 caracteres e a Meta devolver id e nome de usuário da conta. O token é gravado criptografado e nunca volta para a tela (`publicAccount` expõe só `credentialsFilled`).

#### Scenario: Token curto demais
- **WHEN** o corpo traz `token` com menos de 20 caracteres
- **THEN** a resposta é 400 com campo `token` e nada é gravado

#### Scenario: Projeto de outra organização
- **WHEN** o `project` informado não pertence à organização da sessão
- **THEN** a conexão é recusada e nenhuma conta é criada

#### Scenario: Conexão bem-sucedida
- **WHEN** o token é válido e a conta é profissional
- **THEN** a resposta é 201 com a conta pública (sem token), `accountName` no formato `@usuario` e `active: true`

### Requirement: Somente conta profissional
O sistema MUST recusar conta cujo `account_type` informado pela Meta não seja `BUSINESS`, `MEDIA_CREATOR` ou `CREATOR`; quando a Meta não informar o tipo, a conexão MUST seguir sem bloqueio.

#### Scenario: Conta pessoal
- **WHEN** a Meta informa `account_type` igual a `PERSONAL`
- **THEN** a conexão falha com o erro de conta não profissional

### Requirement: Login unificado (token EAA) com escolha de conta
O sistema SHALL tratar tokens do login unificado do Facebook listando as contas do Instagram ligadas às Páginas que o token enxerga; com mais de uma conta e sem `igUserId`, a rota MUST responder 200 com `choose` (lista sem token) para a tela perguntar. Esse tipo de conta é gravado com `tokenKind: "facebook_login"`, `igPageId` e `igPageName`, e a validade vem do `debug_token` (sem validade = não expira).

#### Scenario: Token que não enxerga nenhuma conta
- **WHEN** o token EAA não tem Página com Instagram ligado
- **THEN** a resposta é 400 no campo `token` orientando atribuir a Página no Portfólio Empresarial

#### Scenario: Várias contas sem escolha
- **WHEN** o token enxerga duas ou mais contas e o corpo não traz `igUserId`
- **THEN** a resposta é 200 com `choose` e nenhuma conta é gravada

#### Scenario: Conta escolhida fora da lista
- **WHEN** o `igUserId` enviado não está entre as contas do token
- **THEN** a resposta é 400 no campo `igUserId`

### Requirement: Sem duplicar conta no mesmo projeto
O sistema MUST atualizar a conta existente, em vez de criar outra, quando a mesma conta do Instagram (mesmo `accountId`) for conectada de novo no mesmo projeto da organização; com `accountId` explícito no corpo, a conta MUST ser da organização, senão 404.

#### Scenario: Reconectar a mesma conta
- **WHEN** um token novo da mesma conta é colado no mesmo projeto
- **THEN** o registro existente recebe o novo token e dados, sem criar outro documento

### Requirement: Validade e troca do token do login do Instagram
O sistema SHALL, ao colar token do login do Instagram com `IG_APP_SECRET` configurado, tentar trocá-lo por um de longa duração; se a Meta recusar a troca (token já longo), MUST guardar o token colado com validade presumida de 60 dias (`tokenExpiryEstimated: true`). Erros de rede ou temporários na troca MUST interromper a conexão.

#### Scenario: Token já de longa duração
- **WHEN** a troca é recusada pela Meta com erro que não é de rede nem temporário
- **THEN** o token colado é guardado com `tokenExpiresAt` = agora + 60 dias e `tokenExpiryEstimated: true`

### Requirement: Plano de ação do token
O sistema SHALL classificar o token de cada conta em `ok`, `renovar`, `aguardar_24h`, `vencido`, `sem_token` ou `nao_expira`: token do login unificado sem validade é `nao_expira`; token vencido é `vencido`; token do Instagram com validade presumida ou com 15 dias ou menos para vencer é `renovar` se tiver ao menos 24 horas de idade, senão `aguardar_24h`.

#### Scenario: Token presumido com menos de 24 horas
- **WHEN** o token tem validade presumida e foi obtido há 2 horas
- **THEN** a ação é `aguardar_24h`

#### Scenario: Token perto de vencer
- **WHEN** faltam 10 dias para vencer e o token tem mais de 24 horas
- **THEN** a ação é `renovar`

### Requirement: Renovar e testar conta
O sistema SHALL oferecer `POST /api/instagram/accounts/[id]/renew` e `POST /api/instagram/accounts/[id]/test` (acesso `org`), sempre filtrando a conta pela organização da sessão (outra organização = 404). A renovação MUST recusar com 409 token com menos de 24 horas e MUST devolver a conta sem mudança quando for do login unificado. O teste MUST reler o perfil na Meta e atualizar nome, tipo, seguidores e foto.

#### Scenario: Renovar cedo demais
- **WHEN** o token foi obtido há menos de 24 horas
- **THEN** a resposta é 409 explicando que a Meta só renova depois de 24 horas

#### Scenario: Renovar conta do login unificado
- **WHEN** a conta tem `tokenKind` `facebook_login`
- **THEN** nada é renovado e a conta volta como está

### Requirement: Login pelo Instagram (OAuth) atrás de chave
O sistema MUST manter o login pelo Instagram indisponível a menos que `IG_OAUTH_ENABLED` seja `true`, `IG_APP_ID` e `IG_APP_SECRET` existam e haja endereço de retorno (`IG_OAUTH_REDIRECT_URI` ou `APP_URL`). `GET /api/instagram/oauth/start?project=` (acesso `org`) MUST conferir o projeto, assinar um `state` com organização, usuário, projeto e nonce (validade de 10 minutos) e gravar o nonce em cookie httpOnly `ch_ig_oauth`. Os escopos padrão são `instagram_business_basic` e `instagram_business_manage_insights`, mais `instagram_business_content_publish` quando `IG_PUBLISH_ENABLED` for `true` (ou a lista de `IG_OAUTH_SCOPES`).

#### Scenario: Chave desligada
- **WHEN** `IG_OAUTH_ENABLED` não é `true` e alguém chama o início do login
- **THEN** a resposta é 403 orientando usar o token

#### Scenario: Retorno com state de outro navegador
- **WHEN** o callback chega com `state` de outro usuário, outra organização, vencido ou sem o cookie do nonce
- **THEN** nada é conectado e a pessoa volta para `/?view=instagram` com `ig_erro`

#### Scenario: Pessoa cancela no Instagram
- **WHEN** o callback traz `error` com `error_reason=user_denied`
- **THEN** a pessoa volta para a tela com `ig_erro` dizendo que nada foi conectado

#### Scenario: Autorização concluída
- **WHEN** o código é trocado por token curto e depois longo com sucesso
- **THEN** a conta é gravada no projeto do `state`, o cookie é apagado e a pessoa volta com `ig_ok`

### Requirement: Sincronização de métricas
O sistema SHALL sincronizar pelo `POST /api/instagram/sync` (acesso `org+cron`, `maxDuration` 300 s) as contas ativas do Instagram com token, uma por vez: com login, só as da organização da sessão (filtros opcionais `project` e `account`); com `Authorization: Bearer` e `CRON_TOKEN`, todas as organizações ativas, sem corpo. A resposta MUST trazer `ok`, `organizations`, `accounts`, `failed` e os resultados por conta. Falha de uma conta MUST ser gravada em `lastSyncError` sem derrubar as outras.

#### Scenario: Cron diário
- **WHEN** a rotina chama com o token de cron
- **THEN** todas as organizações ativas são percorridas e nenhuma busca de histórico é feita

#### Scenario: Token vencido na sincronização
- **WHEN** o plano do token é `vencido`
- **THEN** a conta fica com `lastSyncError` pedindo gerar token novo e o resultado vem com `ok: false`

### Requirement: Conteúdo de cada sincronização
Cada sincronização MUST: renovar o token quando o plano for `renovar` (falha vira aviso); gravar seguidores do dia; buscar alcance e visualizações da conta dia a dia (os últimos 30 dias que faltarem, sempre rebuscando os 3 mais recentes); listar os posts dos últimos 90 dias (até 200) com métricas por tipo, tentando a lista reduzida (`reach`, `likes`, `comments`, `saved`, `shares`) quando a completa falhar; e atualizar as métricas do post do calendário ligado pelo `externalIds.instagram`. Os comentários dos posts recentes MUST ser buscados no fim, e falha neles vira aviso.

#### Scenario: Insights de uma mídia indisponíveis
- **WHEN** a Meta não devolve insights de uma mídia nem na lista reduzida
- **THEN** a mídia é gravada com `insightsError` e o resultado traz aviso com a quantidade de mídias sem métricas detalhadas

### Requirement: Busca de histórico com tetos de segurança
O sistema SHALL fazer busca de histórico na primeira sincronização da conta ou quando o corpo trouxer `{ account, historico: true }` (exige `account`, senão 400; o cron nunca busca histórico). O histórico MUST buscar até 365 dias de posts e até 90 dias de métricas da conta (parando após 5 dias seguidos sem dado), limitado a 1000 posts, 1500 chamadas e 240 segundos por rodada; ao parar antes do fim, MUST guardar o que veio, informar o motivo em `stopped`/`historyNote` e nunca reduzir `mediaHistorySince` já alcançado.

#### Scenario: Histórico sem conta
- **WHEN** o corpo traz `historico: true` sem `account`
- **THEN** a resposta é 400 no campo `account`

#### Scenario: Meta limita as chamadas no meio do histórico
- **WHEN** a Meta devolve erro de limite durante a busca de histórico
- **THEN** a rodada para, os posts já gravados ficam, e o aviso pede para esperar cerca de 1 hora e buscar de novo

### Requirement: Períodos do painel
O sistema MUST resolver o período a partir de `de`/`ate` (precedência), `dias` ou `periodo` (`7d`, `30d`, `90d`, `mes`, `mes-passado`), com padrão de 30 dias, em dias de Brasília inclusivos, e comparar sempre com o período imediatamente anterior de mesmo tamanho. Entrada inválida MUST virar 400 com o campo, sem "consertar" o período: datas no futuro, data final antes da inicial, intervalo acima de 366 dias, `dias` fora de 1 a 366 ou `periodo` desconhecido.

#### Scenario: Intervalo maior que 12 meses
- **WHEN** `de` e `ate` cobrem mais de 366 dias
- **THEN** a resposta é 400 no campo `ate`

#### Scenario: Data inicial no futuro
- **WHEN** `de` é posterior a hoje
- **THEN** a resposta é 400 no campo `de`

### Requirement: Painel da conta
O sistema SHALL servir `GET /api/instagram/dashboard` (acesso `org`) lendo só o banco: escolhe a conta pedida em `account` (ou a primeira conectada, filtrável por `project`) e devolve seguidores e variação no período, alcance e visualizações da conta (soma dos dias), posts publicados no período ordenados por salvamentos + compartilhamentos, top 10, cobertura de dados (`accountSince`, `followersSince`, `mediaSince`), sinais de período incompleto e o indicador `demo`. A comparação de posts com o período anterior MUST ser `null` quando a busca de posts não cobrir o período anterior inteiro.

#### Scenario: Organização sem conta conectada
- **WHEN** não há conta do Instagram com token na organização
- **THEN** a resposta traz `account: null`, `dashboard: null` e o período resolvido

### Requirement: Relatórios em texto plano
O sistema SHALL servir `GET /api/instagram/report` (acesso `org+cron`, só lê o banco) com um relatório em texto plano por conta ativa: `tipo=segunda` (padrão), `tipo=raiox`, relatório do período quando houver parâmetros de período (o `tipo` é ignorado) e `tipo=comentarios` (estudo dos comentários do período, padrão 30 dias). Os textos MUST sair sem markdown e terminar com o aviso de que os dados da Meta podem atrasar até 48h e a data da última sincronização. No cron, MUST percorrer todas as organizações ativas e ignorar `project`.

#### Scenario: Cron pede o relatório de segunda
- **WHEN** a rotina chama sem parâmetros com o token de cron
- **THEN** volta um relatório de segunda por conta ativa de cada organização ativa, com nome da organização e do projeto

### Requirement: Modo demonstração
O sistema SHALL, com `IG_MOCK` igual a `1`, responder no lugar da Meta com dados de exemplo (perfil, posts, insights, comentários, OAuth, publicação e limite de publicação), sem sair para a internet, e marcar `demo: true` nas respostas do painel e dos comentários. No modo demonstração, o início do OAuth MUST voltar direto ao callback com um código de demonstração.

#### Scenario: Ver telas sem token real
- **WHEN** `IG_MOCK` é `1` e alguém conecta e sincroniza uma conta
- **THEN** os dados vêm do simulador e o painel indica `demo: true`
