# Instagram: conexão, sincronização e métricas

## Purpose
Descreve como uma organização conecta contas profissionais do Instagram a seus projetos (token colado ou login pelo Instagram), como o ContentHub renova e testa essas conexões, sincroniza métricas da conta e dos posts, monta o painel e os relatórios em texto plano por período, recebe o webhook da Meta e funciona em modo demonstração. Rotas em `src/app/api/instagram/**` (exceto comentários e publicação) e lógica em `src/lib/instagram/**`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Conexão por token colado
O sistema SHALL conectar uma conta em `POST /api/instagram/connect` a partir de `{ project, token, accountId?, igUserId? }`, exigindo que o projeto pertença à organização da sessão (400 "Escolha o projeto dessa conta." sem projeto) e que o token tenha pelo menos 20 caracteres. O token SHALL ser validado na Meta antes de gravar e MUST ser guardado cifrado (AES-256-GCM com `CONTENTHUB_ENC_KEY`); a resposta MUST NOT devolver o token, só a forma pública da conta. Sucesso responde 201.

#### Scenario: Token curto
- **WHEN** o token colado tem menos de 20 caracteres
- **THEN** a resposta é 400 "Cole o token inteiro (ele é longo, costuma começar com IG ou EAA)." no campo `token`

#### Scenario: Token do login unificado com várias contas
- **WHEN** um token do login do Facebook (EAA) enxerga mais de uma conta do Instagram e não veio `igUserId`
- **THEN** a resposta é 200 com `choose` (lista das contas, sem token) e a tela reenvia com o `igUserId` escolhido

#### Scenario: Token que não enxerga contas
- **WHEN** o token EAA não lista nenhuma conta do Instagram
- **THEN** a resposta é 400 explicando que é preciso atribuir a Página e a conta ao usuário do sistema e gerar o token de novo

### Requirement: Login pelo Instagram (OAuth) atrás de chave
O sistema SHALL oferecer o login da empresa no Instagram apenas quando `IG_OAUTH_ENABLED` for `true` e existirem `IG_APP_ID` e `IG_APP_SECRET`; caso contrário `GET /api/instagram/oauth/start` responde 403 "O login pelo Instagram ainda não está liberado. Use o token.". O início SHALL conferir que o projeto é da organização, assinar um `state` com usuário, organização, projeto e nonce, gravar o nonce no cookie `ch_ig_oauth` (httpOnly, 10 minutos, caminho `/api/instagram/oauth`) e redirecionar para a autorização do Instagram. Os escopos SHALL vir de `IG_OAUTH_SCOPES` ou do padrão, incluindo a permissão de publicar só quando `IG_PUBLISH_ENABLED` for `true`.

#### Scenario: Retorno com state de outra sessão
- **WHEN** o callback chega com `state` que não confere com o usuário, a organização ou o nonce do cookie
- **THEN** a pessoa é redirecionada para a tela do Instagram com `ig_erro` e nada é conectado

#### Scenario: Pessoa cancela a autorização
- **WHEN** o callback recebe `error_reason=user_denied`
- **THEN** o redirecionamento leva `ig_erro` "Você cancelou a autorização no Instagram. Nada foi conectado." e o cookie é apagado

#### Scenario: Autorização concluída
- **WHEN** o callback recebe um `code` válido com state correto
- **THEN** a conta é gravada no projeto e o redirecionamento leva `ig_ok` com o nome de usuário

### Requirement: Ciclo de vida do token
O sistema SHALL tratar tokens do login do Instagram como válidos por 60 dias, pedindo renovação quando faltarem 15 dias ou menos (ou quando a validade for estimada), e só renovando tokens com mais de 24 horas de idade. Tokens do login unificado (usuário do sistema) sem validade SHALL ser tratados como "não expira" e MUST NOT ser renovados pelo sistema. Token vencido SHALL interromper a sincronização com mensagem pedindo um token novo.

#### Scenario: Renovação manual cedo demais
- **WHEN** `POST /api/instagram/accounts/[id]/renew` é chamado para token com menos de 24 horas
- **THEN** a resposta é 409 explicando que a Meta só deixa renovar com mais de 24 horas

#### Scenario: Renovação de token do login unificado
- **WHEN** a renovação é pedida para conta conectada por token EAA
- **THEN** a conta é devolvida sem alteração

#### Scenario: Token vencido na sincronização
- **WHEN** a sincronização encontra o token vencido
- **THEN** a conta falha com 400 pedindo para gerar um novo token e colar em Configurações

### Requirement: Teste de conexão
O sistema SHALL, em `POST /api/instagram/accounts/[id]/test`, ler o perfil da conta na Meta (só contas da organização da sessão) e atualizar nome de usuário, tipo de conta, seguidores e foto, devolvendo a forma pública da conta sem token.

#### Scenario: Teste de conta válida
- **WHEN** o dono testa uma conta conectada
- **THEN** os dados de perfil são atualizados e a resposta traz a conta sem o token

### Requirement: Sincronização diária e por pedido
O sistema SHALL sincronizar em `POST /api/instagram/sync` (acesso login OU Bearer do `CRON_TOKEN`): com login, as contas ativas da organização da sessão, opcionalmente só de um `project` ou `account`; pelo cron, sem corpo, todas as organizações ativas, uma de cada vez. A sincronização comum SHALL conferir os últimos 30 dias de métricas da conta, rebuscando sempre os 3 dias mais recentes, e os posts dos últimos 90 dias. A resposta SHALL trazer `ok`, quantidade de organizações, contas, falhas e o resultado de cada conta.

#### Scenario: Cron diário
- **WHEN** a rotina chama a sincronização com o Bearer do `CRON_TOKEN`
- **THEN** todas as organizações ativas são percorridas e o histórico de 12 meses nunca é buscado

#### Scenario: Conta com falha
- **WHEN** uma das contas falha na Meta
- **THEN** as demais continuam, `ok` vem `false` e `failed` conta a falha

### Requirement: Histórico de 12 meses sob pedido
O sistema SHALL buscar o histórico apenas com login e corpo `{ account, historico: true }`, exigindo a conta (400 "Escolha a conta para buscar o histórico." sem ela). O histórico SHALL cobrir até 365 dias de posts e até 90 dias de métricas da conta (limite de guarda da Meta), parando após 5 dias seguidos sem dado, e MUST respeitar os limites de segurança por rodada: 1.000 posts, 1.500 chamadas e 240 segundos.

#### Scenario: Histórico sem conta
- **WHEN** o corpo traz `historico: true` sem `account`
- **THEN** a resposta é 400 no campo `account`

### Requirement: Períodos de análise
O sistema SHALL resolver o período em dias de Brasília, inclusivo, com precedência `de`/`ate` > `dias` > `periodo` > padrão de 30 dias, aceitando `periodo` igual a `7d`, `30d`, `90d`, `mes` e `mes-passado`, e comparando sempre com o período anterior de mesmo tamanho. Entradas inválidas MUST gerar 400 com o campo, nunca um período corrigido: data no futuro, data final antes da inicial, intervalo maior que 366 dias, `dias` fora de 1 a 366 ou período desconhecido.

#### Scenario: Intervalo longo demais
- **WHEN** o pedido traz `de` e `ate` com mais de 366 dias de distância
- **THEN** a resposta é 400 "Escolha um intervalo de até 12 meses." no campo `ate`

#### Scenario: Período desconhecido
- **WHEN** o pedido traz `periodo=ano`
- **THEN** a resposta é 400 "Período desconhecido. Use 7d, 30d, 90d, mes, mes-passado ou as datas de e até."

### Requirement: Painel de uma conta
O sistema SHALL devolver em `GET /api/instagram/dashboard` o painel de uma conta conectada da organização da sessão (a pedida em `account` ou a primeira, opcionalmente filtrada por `project`), no período pedido, lendo só o banco, sem chamar a Meta. A resposta SHALL incluir a conta pública, a lista de contas, o painel, o período, o total de posts com a data do mais antigo e o indicador `demo`. Sem conta conectada, SHALL responder com `account: null` e `dashboard: null`.

#### Scenario: Organização sem conta
- **WHEN** a organização não tem conta do Instagram conectada
- **THEN** a resposta traz `account: null`, `accounts: []` e `dashboard: null`

#### Scenario: Conta de outra organização
- **WHEN** `account` aponta para conta de outra organização
- **THEN** ela não é encontrada e o painel usa a primeira conta da própria organização

### Requirement: Relatórios em texto plano
O sistema SHALL gerar em `GET /api/instagram/report` (login OU Bearer do `CRON_TOKEN`) relatórios em texto plano, sem markdown e sem travessão, para cada conta ativa: `tipo=segunda` (padrão, última semana fechada de segunda a domingo contra a anterior), `tipo=raiox` (30 dias fechando em ontem), relatório do período quando houver parâmetros de período (o `tipo` é ignorado) e `tipo=comentarios` (estudo dos comentários do período, 30 dias por padrão). Com login, só as contas da organização da sessão; pelo cron, todas as organizações ativas e o filtro `project` é ignorado. O relatório MUST só ler o banco.

#### Scenario: Relatório da segunda pelo cron
- **WHEN** a rotina chama sem parâmetros com o Bearer do `CRON_TOKEN`
- **THEN** recebe `tipo: "segunda"` e um texto por conta ativa de cada organização ativa, com `lastSync` e `lastSyncError`

#### Scenario: Período informado
- **WHEN** a pessoa chama com `?periodo=mes&tipo=raiox`
- **THEN** o `tipo` devolvido é `periodo` e o texto compara o mês corrente com o período anterior de mesmo tamanho

### Requirement: Webhook do Instagram
O sistema SHALL expor `/api/instagram/webhook` sem login. `GET` SHALL devolver o `hub.challenge` só quando o token de verificação bater com `IG_WEBHOOK_VERIFY_TOKEN` (senão 403). `POST` MUST responder 503 sem segredo configurado (`IG_WEBHOOK_SECRET` ou `IG_APP_SECRET`), 413 para corpo acima de 512 KB, 401 quando a assinatura `X-Hub-Signature-256` não conferir no corpo cru, e 400 para JSON inválido; só então os eventos são processados. Sem `AUTOMACOES_ENABLED=true` o evento é respondido com 200 sem guardar nada.

#### Scenario: Assinatura inválida
- **WHEN** a Meta (ou outro) envia `POST` com assinatura que não confere
- **THEN** a resposta é 401 "Assinatura inválida." e nada é processado

#### Scenario: Verificação do painel
- **WHEN** o painel da Meta chama `GET` com o token de verificação correto
- **THEN** a resposta é 200 com o valor de `hub.challenge` em texto plano

### Requirement: Modo demonstração
O sistema SHALL, com `IG_MOCK=1`, substituir as chamadas à Meta por respostas de exemplo geradas localmente (perfil, posts, métricas e comentários com autores inventados), sem nenhuma saída para a internet, e SHALL sinalizar `demo: true` no painel.

#### Scenario: Painel em demonstração
- **WHEN** `IG_MOCK=1` e a pessoa abre o painel
- **THEN** os dados vêm do gerador de exemplo e a resposta traz `demo: true`

### Requirement: Isolamento das contas por organização
O sistema MUST operar conexão, teste, renovação, sincronização, painel e relatório apenas sobre contas e projetos da organização da sessão (ou, no cron, de cada organização percorrida isoladamente), e a forma pública da conta MUST NOT incluir o token, apenas quais credenciais estão preenchidas.

#### Scenario: Renovar conta de outra organização
- **WHEN** a pessoa chama `POST /api/instagram/accounts/[id]/renew` com id de conta de outra organização
- **THEN** a conta não é encontrada e nada é alterado
