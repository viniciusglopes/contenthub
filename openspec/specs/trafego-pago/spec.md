# Tráfego pago

## Purpose
Conexão de contas de anúncio da Meta por projeto, sincronização somente leitura de campanhas/conjuntos/anúncios e números diários, painel do período com comparação e sugestão de posts orgânicos para impulsionar, e ações de escrita na Meta atrás de duas chaves desligadas. Código em `src/app/api/trafego/*`, `src/lib/ads/*` e `src/models/Ads.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Conectar conta de anúncio por token
O sistema SHALL conectar uma conta em `POST /api/trafego/contas` (acesso `org`) com `{ project, adAccountId, token }`, validando o projeto da organização, o formato do id (`act_...`) e o token (mín. 30 caracteres), conferindo na Meta (`me` e a conta) antes de gravar o token cifrado; a mesma combinação organização+projeto+conta MUST ser atualizada em vez de duplicada.

#### Scenario: Token sem acesso à conta
- **WHEN** a Meta responde erro de parâmetro ao ler a conta
- **THEN** responde 400 no campo `adAccountId` dizendo que o token não enxerga a conta

#### Scenario: Conexão bem-sucedida
- **WHEN** o token e a conta são válidos
- **THEN** grava nome, moeda, fuso, situação, contas do Instagram ligadas (se a permissão existir) e responde 201 com `publicAdAccount`

### Requirement: Token nunca volta para a tela
O sistema MUST expor contas apenas por `publicAdAccount` (`src/lib/ads/accounts.ts`), que devolve `hasToken` e metadados, nunca o token.

#### Scenario: Listar contas
- **WHEN** um membro chama `GET /api/trafego/contas[?project=<id>]`
- **THEN** recebe as contas da organização (filtradas por projeto, se informado) sem o campo de token

### Requirement: Ajustar e desconectar conta
O sistema SHALL permitir em `PUT /api/trafego/contas/[id]` ativar/inativar a conta e escolher `igUserId` apenas entre as contas do Instagram visíveis ao token, e em `DELETE` apagar a conta, campanhas e números guardados localmente sem alterar nada na Meta.

#### Scenario: Instagram não visível
- **WHEN** `igUserId` não está em `igAccounts` da conta
- **THEN** responde 400 no campo `igUserId`

#### Scenario: Desconectar
- **WHEN** o membro exclui a conta
- **THEN** `AdObject` e `AdInsightDaily` da conta são apagados junto com a `AdAccount`

### Requirement: Sincronização somente leitura
O sistema SHALL, em `POST /api/trafego/sync` (acesso `org+cron`, `maxDuration` 300), buscar campanhas, conjuntos, anúncios e insights diários por anúncio: 90 dias na primeira busca, 30 nas seguintes, e até 365 com `{ account, dias }`; a janela antiga MUST ser trocada só quando a busca de insights terminar completa.

#### Scenario: Cron
- **WHEN** a rota é chamada com `Authorization: Bearer <CRON_TOKEN>` sem corpo
- **THEN** sincroniza todas as contas ativas de todas as organizações ativas e devolve `{ ok, organizations, accounts, failed, results }`

#### Scenario: Dias inválidos ou sem conta
- **WHEN** `dias` não é inteiro de 1 a 365, ou vem sem `account`
- **THEN** responde 400 no campo correspondente

#### Scenario: Busca incompleta
- **WHEN** a Meta tem mais páginas do que o limite de chamadas permite
- **THEN** grava `lastSyncError` avisando que os números podem estar incompletos e não apaga dados da janela

### Requirement: Painel do período
O sistema SHALL montar em `GET /api/trafego/painel?project=<id>[&account][&periodo|&dias|&de&ate]` totais, série diária, linhas por campanha/conjunto/anúncio ordenadas por gasto e cobertura, comparando com o período anterior só quando `insightsSince` alcança o início dele.

#### Scenario: Sem dados do período anterior
- **WHEN** `insightsSince` é posterior a `prevFrom`
- **THEN** `canCompare` é falso e as variações vêm `null`

#### Scenario: Objeto excluído na Meta
- **WHEN** há números de um id que não está mais entre os objetos sincronizados
- **THEN** a linha aparece como `(removido da Meta) <id>` com status `DELETED`

#### Scenario: Projeto sem conta
- **WHEN** o projeto não tem conta de anúncio
- **THEN** responde com `account: null`, `dashboard: null`, candidatos orgânicos e estado de escrita

### Requirement: Alcance exato quando disponível
O sistema SHALL usar o alcance da conta buscado por período-padrão (`reachByRange`) quando existir para o intervalo, e caso contrário a soma diária com `exact: false`.

#### Scenario: Período personalizado
- **WHEN** o período escolhido não tem alcance guardado
- **THEN** `reach.exact` é falso e o valor é a soma dos alcances diários

### Requirement: Posts orgânicos candidatos a anúncio
O sistema SHALL sugerir até 6 posts do Instagram (sem stories) do período, ou dos últimos 90 dias se houver menos de 3, com alcance mínimo de max(50, metade da mediana), ordenados por (salvos×3 + compartilhamentos×3 + comentários×2 + curtidas) / alcance, marcando os que já estão em anúncio (`pickCandidates` em `src/lib/ads/metrics.ts`).

#### Scenario: Poucos posts no período
- **WHEN** o período tem menos de 3 posts
- **THEN** a busca usa os últimos 90 dias e `widened` é verdadeiro

### Requirement: Ações de escrita atrás de duas chaves
O sistema MUST recusar com 403 qualquer `POST /api/trafego/acoes` (acesso `owner`) a menos que `TRAFEGO_WRITE_ENABLED === "true"` e `Organization.adsWriteEnabled === true`, e MUST exigir `confirm: true`; ações aceitas são `pause`, `activate`, `budget` e `create_ad`, cada uma registrada em auditoria (`trafego.*`).

#### Scenario: Chaves desligadas
- **WHEN** uma das chaves está desligada
- **THEN** responde 403 com a mensagem de que o painel é só leitura

#### Scenario: Orçamento diário
- **WHEN** a ação é `budget` em campanha ou conjunto com orçamento diário e valor de 1 a 100.000
- **THEN** envia `daily_budget` em centavos à Meta, atualiza o `AdObject` e audita antes/depois; em anúncio ou item sem orçamento diário responde 400

#### Scenario: Criar anúncio a partir de post
- **WHEN** a ação é `create_ad` com conjunto sincronizado e `igMediaId` válido
- **THEN** cria o criativo e o anúncio sempre com status `PAUSED`; sem página ligada ao Instagram responde 400

### Requirement: Modo demonstração
O sistema SHALL substituir as chamadas à Meta por simulador (`src/lib/ads/mock.ts`) somente quando `IG_MOCK === "1"`, usando a versão da API de `META_API_VERSION` (padrão `v25.0`) no modo real.

#### Scenario: Ambiente de demonstração
- **WHEN** `IG_MOCK=1`
- **THEN** sync, painel e ações usam campanhas simuladas sem rede
