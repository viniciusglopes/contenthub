# Tráfego (anúncios da Meta)

## Purpose
Conecta contas de anúncio da Meta (Marketing API, host graph.facebook.com) a um projeto da organização, busca campanhas, conjuntos, anúncios e números diários (somente leitura), monta o painel de Tráfego do período escolhido e, atrás de duas chaves desligadas por padrão, permite ações que mudam o anúncio na Meta (pausar, ativar, orçamento diário, criar anúncio pausado a partir de um post). Cobre `src/app/api/trafego/**`, `src/lib/ads/**` e `src/models/Ads.ts` (AdAccount, AdObject, AdInsightDaily). Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Listar contas de anúncio sem expor o token
O sistema SHALL responder `GET /api/trafego/contas` (acesso `org`) com as contas de anúncio da organização da sessão, ordenadas por criação, opcionalmente filtradas por `?project=`, e MUST devolver apenas a forma pública da conta (`hasToken`, `tokenObtainedAt`, `igAccounts`, `lastSync`, `lastSyncError`, etc.), nunca o token de acesso.

#### Scenario: Lista sem token
- **WHEN** um usuário logado chama `GET /api/trafego/contas`
- **THEN** cada item traz `hasToken` como booleano e nenhum campo com o token cifrado ou em claro

#### Scenario: Filtro por projeto
- **WHEN** a chamada traz `?project=<id válido>`
- **THEN** só as contas daquele projeto da organização são devolvidas

### Requirement: Conectar conta por token colado, conferido na Meta
O sistema SHALL aceitar `POST /api/trafego/contas` (acesso `org`) com `{ project, adAccountId, token }`, MUST validar o projeto da organização, normalizar o id para o formato `act_...`, exigir token com pelo menos 30 caracteres (após remover espaços e prefixo `Bearer`), conferir na Meta o usuário e a conta antes de gravar, cifrar o token e responder 201 com a conta pública.

#### Scenario: Token que não enxerga a conta
- **WHEN** a Meta responde erro de parâmetro ao buscar a conta de anúncio informada
- **THEN** a rota responde 400 no campo `adAccountId` e nada é gravado

#### Scenario: Token curto
- **WHEN** o token colado tem menos de 30 caracteres
- **THEN** a rota responde 400 no campo `token`

#### Scenario: Reconexão da mesma conta
- **WHEN** já existe AdAccount com a mesma organização, projeto e `adAccountId`
- **THEN** o documento existente é atualizado (novo token cifrado, `active: true`, `lastSyncError` vazio) em vez de criar outro, respeitando o índice único `(organization, project, adAccountId)`

#### Scenario: Instagram ligado indisponível
- **WHEN** a leitura das contas do Instagram ligadas ao token falha
- **THEN** a conta é gravada com `igAccounts` vazio, sem erro para o usuário

### Requirement: Ajustar e desconectar conta
O sistema SHALL permitir `PUT /api/trafego/contas/[id]` (acesso `org`) para mudar `active` e `igUserId`, e `DELETE /api/trafego/contas/[id]` (acesso `org`) para apagar a conta junto com seus AdObject e AdInsightDaily, MUST recusar `igUserId` que não esteja entre os `igAccounts` do token e MUST NOT alterar nada na Meta ao desconectar.

#### Scenario: Instagram que o token não vê
- **WHEN** o `PUT` envia um `igUserId` ausente de `igAccounts`
- **THEN** a rota responde 400 no campo `igUserId`

#### Scenario: Desconectar
- **WHEN** o usuário chama `DELETE /api/trafego/contas/[id]` de uma conta da sua organização
- **THEN** a conta, as campanhas/conjuntos/anúncios e os números diários dela são apagados e a resposta é `{ ok: true }`

#### Scenario: Conta de outra organização
- **WHEN** o id não pertence à organização da sessão (ou é malformado)
- **THEN** a rota responde 404 "Conta de anúncio"

### Requirement: Sincronização somente leitura com janelas de dias
O sistema SHALL expor `POST /api/trafego/sync` (acesso `org+cron`, `maxDuration` 300 s) que busca campanhas, conjuntos, anúncios e insights por anúncio/dia na Meta, usando 90 dias na primeira busca e 30 dias nas seguintes, e MUST aceitar `dias` entre 1 e 365 somente junto com `account`.

#### Scenario: Dias fora do intervalo
- **WHEN** o corpo traz `dias` não inteiro, menor que 1 ou maior que 365
- **THEN** a rota responde 400 no campo `dias`

#### Scenario: Dias sem conta
- **WHEN** o corpo traz `dias` válido sem `account`
- **THEN** a rota responde 400 no campo `account`

#### Scenario: Chamada pela rotina
- **WHEN** a chamada vem com `Authorization: Bearer <CRON_TOKEN>` e sem sessão
- **THEN** o corpo é ignorado e são sincronizadas todas as contas `active` de todas as organizações ativas, com resposta `{ ok, organizations, accounts, failed, results }`

#### Scenario: Filtro por projeto com login
- **WHEN** o usuário envia `{ project }` sem `account`
- **THEN** só as contas ativas daquele projeto são sincronizadas (id inválido não casa nenhuma conta)

### Requirement: Busca pela metade não apaga números
O sistema SHALL substituir os AdInsightDaily da janela buscada somente quando a busca de insights terminou completa, e MUST registrar em `lastSyncError` o aviso de números possivelmente incompletos quando alguma listagem não terminou.

#### Scenario: Paginação incompleta
- **WHEN** a Meta tem mais dados do que o cliente buscou em uma rodada
- **THEN** os números antigos da janela não são apagados, as linhas novas são gravadas por upsert e `lastSyncError` recebe o aviso de dados possivelmente incompletos

#### Scenario: Erro amigável na sincronização
- **WHEN** a Meta devolve erro classificado (token inválido, limite, rede)
- **THEN** a conta recebe `lastSyncError` com a mensagem e o resultado daquela conta vem com `ok: false`, sem interromper as demais

### Requirement: Teto de chamadas e classificação de erros da Meta
O cliente da Graph API SHALL usar a versão de `META_API_VERSION` (padrão `v25.0`) e MUST parar com erro 429 ao atingir o teto de chamadas por cliente (400 por padrão), classificando erros de limite (códigos 4, 17, 32, 613, 80004 ou HTTP 429) como 429 e erros de rede/temporários como 502.

#### Scenario: Laço de paginação
- **WHEN** um mesmo cliente tenta a 401ª chamada
- **THEN** a chamada é recusada com 429 "chamadas demais à Meta numa vez só"

#### Scenario: Limite de taxa da Meta
- **WHEN** a Meta responde com código 17
- **THEN** o erro vira `MetaApiError` do tipo `limite` com status 429

### Requirement: Painel de Tráfego por projeto e período
O sistema SHALL responder `GET /api/trafego/painel` (acesso `org`) exigindo `?project=` da organização, aceitar `account` e o seletor de período do Instagram (`periodo`, `dias`, `de`/`ate`), e MUST devolver totais, comparação com o período anterior, série diária, linhas por campanha/conjunto/anúncio, cobertura, candidatos orgânicos e o estado das chaves de escrita.

#### Scenario: Projeto ausente
- **WHEN** a chamada não traz `project` válido
- **THEN** a rota responde 404 "Projeto"

#### Scenario: Conta pedida inexistente
- **WHEN** `account` é informado e não pertence ao projeto
- **THEN** a rota responde 404 "Conta de anúncio"

#### Scenario: Projeto sem conta
- **WHEN** o projeto não tem conta de anúncio
- **THEN** a resposta traz `dashboard: null`, `account: null`, os candidatos orgânicos e o estado `write`

#### Scenario: Sem comparação possível
- **WHEN** os dados guardados (`insightsSince`) não chegam ao início do período anterior
- **THEN** `canCompare` é falso, `prevTotals` é nulo e todas as variações em `compare` são nulas

### Requirement: Linhas do painel e itens removidos da Meta
O painel SHALL omitir itens sem gasto no período que não estejam com status `ACTIVE`, MUST listar com o nome "(removido da Meta) <id>" e status `DELETED` os ids que têm números mas não constam mais nos objetos sincronizados, e ordenar cada nível por gasto decrescente.

#### Scenario: Anúncio excluído na Meta
- **WHEN** há insights de um `adId` que não existe mais em AdObject
- **THEN** a linha aparece como "(removido da Meta) <id>" com `active: false`

#### Scenario: Campanha parada sem gasto
- **WHEN** uma campanha não tem gasto no período e o status efetivo não é `ACTIVE`
- **THEN** ela não aparece nas linhas

### Requirement: Alcance exato ou soma diária
O sistema SHALL guardar, a cada sincronização, o alcance da conta para cada período-padrão (exceto "datas") e o painel MUST usá-lo como `exact: true` quando o período bate; caso contrário MUST usar a soma do alcance diário com `exact: false`.

#### Scenario: Período personalizado
- **WHEN** o período escolhido não corresponde a um período-padrão guardado
- **THEN** `reach.exact` é falso e o valor é a soma diária

### Requirement: Candidatos orgânicos a anúncio
O sistema SHALL sugerir até 6 posts orgânicos do projeto (excluindo stories) no período e, quando houver menos de 3 posts, MUST ampliar a busca para os últimos 90 dias e marcar `widened: true`, indicando para cada candidato se já está em anúncio (`inAds`) e o gasto associado.

#### Scenario: Poucos posts no período
- **WHEN** o período tem 2 posts não-story
- **THEN** a seleção usa os posts dos últimos 90 dias e `widened` é verdadeiro

### Requirement: Ações na Meta atrás de duas chaves
O sistema SHALL aceitar `POST /api/trafego/acoes` apenas para o dono da organização (ou administrador; acesso `owner`, senão 403) e MUST responder 403 antes de ler qualquer dado quando `TRAFEGO_WRITE_ENABLED` não for `true` ou `Organization.adsWriteEnabled` não for `true`.

#### Scenario: Chave do servidor desligada
- **WHEN** `TRAFEGO_WRITE_ENABLED` não é `true`
- **THEN** a rota responde 403 com a mensagem de que ações nos anúncios estão desligadas (só leitura)

#### Scenario: Membro sem permissão
- **WHEN** um membro que não é dono chama a rota
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

### Requirement: Validação e auditoria das ações
Com as chaves ligadas, o sistema SHALL aceitar `action` em `pause`, `activate`, `budget` ou `create_ad`, MUST exigir `confirm: true`, MUST localizar o objeto (`level` + `id`) entre os sincronizados da conta e MUST registrar auditoria (`trafego.pausado`, `trafego.ativado`, `trafego.orcamento`, `trafego.anuncio_criado`) com usuário e IP.

#### Scenario: Sem confirmação
- **WHEN** a ação vem sem `confirm: true`
- **THEN** a rota responde 400 no campo `confirm`

#### Scenario: Orçamento fora do limite
- **WHEN** `dailyBudget` é menor que 1 ou maior que 100.000
- **THEN** a rota responde 400 no campo `dailyBudget`

#### Scenario: Orçamento em anúncio
- **WHEN** `action` é `budget` com `level` `ad`
- **THEN** a rota responde 400 informando que orçamento é da campanha ou do conjunto

#### Scenario: Item sem orçamento diário
- **WHEN** o objeto não tem `dailyBudget` guardado
- **THEN** a rota responde 400 pedindo ajuste pelo Gerenciador

#### Scenario: Orçamento aplicado
- **WHEN** o orçamento é válido
- **THEN** o valor é convertido para centavos, enviado à Meta como `daily_budget`, gravado no AdObject e auditado com antes e depois

### Requirement: Criar anúncio sempre pausado a partir de post
A ação `create_ad` SHALL criar um criativo a partir do post do Instagram (`igMediaId` com 5 a 40 dígitos) e um anúncio no conjunto informado, e MUST criá-lo sempre com status `PAUSED`, exigindo que o token enxergue a página ligada ao Instagram.

#### Scenario: Conjunto inexistente
- **WHEN** `adsetId` não corresponde a um conjunto sincronizado da conta
- **THEN** a rota responde 404 "Conjunto de anúncios"

#### Scenario: Sem página ligada
- **WHEN** a conta do Instagram escolhida não tem `pageId`
- **THEN** a rota responde 400 explicando que a Meta não cria o anúncio sem a página

#### Scenario: Criação
- **WHEN** os dados são válidos
- **THEN** a resposta é `{ ok: true, id, status: "PAUSED" }`
