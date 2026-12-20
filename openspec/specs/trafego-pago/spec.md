# Tráfego pago (Meta Ads)

## Purpose
Conecta contas de anúncio da Meta a projetos da organização por token colado, sincroniza campanhas, conjuntos, anúncios e números diários (só leitura na Meta), monta o painel do período e sugere posts orgânicos candidatos a anúncio. As ações que escrevem na Meta (pausar, ativar, mudar orçamento diário, criar anúncio pausado) existem, mas nascem desligadas atrás de duas chaves.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c). Atualizado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Conectar conta de anúncio por token colado
O sistema SHALL permitir, em `POST /api/trafego/contas` (sessão da organização), conectar uma conta de anúncio a um projeto com `{ project, adAccountId, token }`, conferindo o token na Meta (`/me` e a conta `act_...`) antes de gravar, e gravando nome, moeda, fuso, situação da conta, nome do usuário Meta e as contas do Instagram ligadas às Páginas que o token enxerga.

#### Scenario: Conexão válida
- **WHEN** o usuário envia um projeto da própria organização, um id de conta com 5 a 25 dígitos (com ou sem `act_`) e um token com pelo menos 30 caracteres que enxerga a conta
- **THEN** a conta é gravada (ou atualizada, se já existir para o mesmo projeto e id) com o token criptografado, `active: true`, e a resposta é 201 com os dados públicos da conta

#### Scenario: Dados inválidos
- **WHEN** falta o projeto, o id da conta não tem 5 a 25 dígitos ou o token tem menos de 30 caracteres
- **THEN** a resposta é 400 com mensagem amigável e o campo (`project`, `adAccountId` ou `token`)

#### Scenario: Token não enxerga a conta
- **WHEN** a Meta responde erro de parâmetro ao ler a conta de anúncio
- **THEN** a resposta é 400 no campo `adAccountId` dizendo que o token não enxerga essa conta

#### Scenario: Sem permissão de Páginas
- **WHEN** a leitura das Páginas e Instagram ligados falha
- **THEN** a conta é conectada mesmo assim, com a lista de Instagram vazia

### Requirement: Token nunca volta para a tela
O sistema MUST guardar o token da conta de anúncio criptografado e MUST NOT devolvê-lo em nenhuma resposta; a tela recebe apenas `hasToken`, `tokenObtainedAt` e demais dados públicos.

#### Scenario: Listar contas
- **WHEN** o usuário chama `GET /api/trafego/contas` (opcionalmente com `?project=`)
- **THEN** recebe as contas da própria organização ordenadas por criação, cada uma com `hasToken` e sem o token

### Requirement: Ajustar e desconectar conta
O sistema SHALL permitir em `PUT /api/trafego/contas/{id}` ativar/inativar a conta (`active`) e escolher qual Instagram ligado (`igUserId`) usar para concorrentes, e em `DELETE /api/trafego/contas/{id}` apagar a conta junto com campanhas e números guardados localmente, sem apagar nada na Meta.

#### Scenario: Instagram que o token não enxerga
- **WHEN** o `igUserId` enviado não está na lista de Instagram da conta
- **THEN** a resposta é 400 no campo `igUserId`

#### Scenario: Desconectar
- **WHEN** o usuário apaga a conta
- **THEN** a conta, seus objetos (campanhas, conjuntos, anúncios) e os números diários são removidos do banco local e a resposta é `{ ok: true }`

### Requirement: Sincronização só leitura com janela por padrão
O sistema SHALL buscar campanhas, conjuntos, anúncios e insights por anúncio e por dia, usando 90 dias na primeira sincronização e 30 dias nas seguintes, com no máximo 365 dias por vez, sem escrever nada na Meta.

#### Scenario: Primeira sincronização
- **WHEN** a conta ainda não tem `insightsSince`
- **THEN** a busca cobre os últimos 90 dias e grava `insightsSince` com o dia mais antigo buscado

#### Scenario: Buscar mais dias
- **WHEN** o usuário envia `{ account, dias }` com `dias` inteiro de 1 a 365
- **THEN** a sincronização dessa conta cobre esse número de dias

#### Scenario: Dias inválidos ou sem conta
- **WHEN** `dias` não é inteiro entre 1 e 365, ou `dias` vem sem `account`
- **THEN** a resposta é 400 no campo `dias` ou `account`

### Requirement: Busca pela metade não apaga números
O sistema MUST substituir os números diários da janela apenas quando a paginação dos insights terminou; com busca incompleta MUST manter os dados antigos e registrar aviso em `lastSyncError`.

#### Scenario: Paginação interrompida
- **WHEN** a Meta tem mais páginas do que o teto de paginação permite
- **THEN** nenhuma linha da janela é apagada antes do upsert, `lastSyncStats.complete` fica falso e `lastSyncError` avisa que os números podem estar incompletos

#### Scenario: Erro conhecido da Meta
- **WHEN** a Meta devolve erro classificado (token inválido, permissão, limite, instabilidade)
- **THEN** a mensagem amigável é gravada em `lastSyncError` e o resultado daquela conta volta com `ok: false`

### Requirement: Rotas de sincronização por sessão ou rotina
O sistema SHALL expor `POST /api/trafego/sync` (acesso `org+cron`, `maxDuration` 300 s): com sessão sincroniza `{ account }` ou as contas ativas de `{ project }` (ou todas as ativas da organização); com `Authorization: Bearer` e `CRON_TOKEN`, sem sessão, o código da rota sincroniza todas as contas ativas de todas as organizações ativas com a janela padrão, mas hoje a chamada externa com `CRON_TOKEN` e sem cookie é barrada pelo proxy, porque a rota não está em `CRON_PATHS` (`src/lib/auth.ts`).

#### Scenario: Chamada externa da rotina barrada no proxy
- **WHEN** uma rotina externa chama `POST /api/trafego/sync` com `Authorization: Bearer` e `CRON_TOKEN` válido, sem cookie de sessão
- **THEN** o proxy responde 401 "Sessão expirada ou não autenticada. Entre de novo." e a rota não é executada

#### Scenario: Lógica da rotina dentro da rota
- **WHEN** o pedido chega à rota com o token de cron válido e sem sessão
- **THEN** cada conta ativa de cada organização ativa é sincronizada e a resposta traz `organizations`, `accounts`, `failed` e `results`

#### Scenario: Sem sessão e sem token de cron
- **WHEN** a chamada não tem sessão nem `CRON_TOKEN` válido
- **THEN** a resposta é 401

### Requirement: Limites de chamadas à Meta
O sistema MUST limitar cada cliente da Graph API a 400 chamadas por uso, MUST seguir a paginação apenas no host `graph.facebook.com` e MUST NOT registrar em log URLs que carregam o token.

#### Scenario: Laço de paginação
- **WHEN** um mesmo cliente atinge 400 chamadas
- **THEN** a operação para com erro 429 pedindo período menor

#### Scenario: Próxima página em outro host
- **WHEN** o link `paging.next` não começa com o host do Facebook
- **THEN** a paginação para e o resultado é marcado como incompleto

### Requirement: Classificação de erros da Meta
O sistema SHALL traduzir erros da Graph API em mensagens em português por tipo: token inválido (códigos 190, 102, 463, 467), permissão (3, 10, 200-299), limite (4, 17, 32, 613, 80004 ou HTTP 429, status 429), temporário (1, 2 ou HTTP 5xx, status 502), parâmetro (100), rede (status 502) e desconhecido.

#### Scenario: Limite atingido
- **WHEN** a Meta responde com código 613
- **THEN** o usuário recebe status 429 com a mensagem de esperar alguns minutos

### Requirement: Painel do período
O sistema SHALL responder em `GET /api/trafego/painel?project=` (com `account` opcional e o seletor de período `periodo`, `dias` ou `de`/`ate`) os totais, comparação com o período anterior, alcance, série diária e linhas por campanha, conjunto e anúncio ordenadas por gasto.

#### Scenario: Conta escolhida automaticamente
- **WHEN** não é informada `account`
- **THEN** o painel usa a primeira conta ativa do projeto (ou a primeira conta)

#### Scenario: Conta inexistente
- **WHEN** `account` informada não pertence ao projeto
- **THEN** a resposta é 404

#### Scenario: Projeto sem conta de anúncio
- **WHEN** o projeto não tem conta conectada
- **THEN** a resposta traz `dashboard: null`, os candidatos orgânicos e o estado das ações de escrita

### Requirement: Comparação e alcance honestos
O sistema MUST comparar com o período anterior apenas quando `insightsSince` cobre o início do período anterior, e MUST usar o alcance exato da conta quando houver para o intervalo, senão a soma diária marcada como não exata.

#### Scenario: Sem dados do período anterior
- **WHEN** `insightsSince` é posterior ao início do período anterior
- **THEN** `canCompare` é falso, `compare` traz nulos e `prevTotals` é nulo

#### Scenario: Alcance por soma diária
- **WHEN** não há alcance da conta gravado para o intervalo exato
- **THEN** `reach.exact` é falso e o valor é a soma do alcance diário

### Requirement: Itens listados no painel
O sistema SHALL listar apenas itens com gasto no período ou ativos, e SHALL mostrar como "(removido da Meta)" os ids que têm números mas não estão mais na lista da Meta.

#### Scenario: Item parado sem gasto
- **WHEN** uma campanha não tem números no período e não está `ACTIVE`
- **THEN** ela não aparece nas linhas do painel

### Requirement: Compras e leads sem contagem dupla
O sistema MUST pegar um único tipo de ação por linha, pela ordem `omni_purchase`, `purchase`, `offsite_conversion.fb_pixel_purchase`, `onsite_web_purchase` para compras e `lead`, `onsite_conversion.lead_grouped`, `offsite_conversion.fb_pixel_lead` para leads.

#### Scenario: Vários tipos de compra na mesma linha
- **WHEN** a Meta devolve `omni_purchase` e `purchase` na mesma linha
- **THEN** só o valor de `omni_purchase` é contado

### Requirement: Candidatos a anúncio pelos posts orgânicos
O sistema SHALL sugerir até 6 posts orgânicos do projeto (sem stories) com maior pontuação `(salvos*3 + compartilhamentos*3 + comentários*2 + curtidas) / alcance`, considerando só posts com alcance de pelo menos o maior entre 50 e metade da mediana, e marcando quais já estão em anúncios e quanto gastaram.

#### Scenario: Poucos posts no período
- **WHEN** o período tem menos de 3 posts
- **THEN** a busca se amplia para os últimos 90 dias e `widened` é verdadeiro

### Requirement: Ações de escrita atrás de duas chaves
O sistema MUST recusar com 403 qualquer ação em `POST /api/trafego/acoes` a menos que a variável `TRAFEGO_WRITE_ENABLED` seja `true` E a organização tenha `adsWriteEnabled` ligado pelo administrador; a rota exige papel de dono (`owner`).

#### Scenario: Chaves desligadas
- **WHEN** qualquer uma das duas chaves está desligada
- **THEN** a resposta é 403 com a mensagem de que a tela é só leitura, antes de ler a conta ou o corpo da ação

#### Scenario: Membro sem papel de dono
- **WHEN** um membro que não gerencia a conta chama a rota
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

#### Scenario: Estado exposto no painel
- **WHEN** o painel é carregado
- **THEN** a resposta traz `write` com `on`, `global`, `org` e a mensagem

### Requirement: Validação e auditoria das ações
Com as chaves ligadas, o sistema SHALL aceitar apenas `action` em `pause`, `activate`, `budget`, `create_ad`, MUST exigir `confirm: true` e SHALL registrar auditoria (`trafego.pausado`, `trafego.ativado`, `trafego.orcamento`, `trafego.anuncio_criado`).

#### Scenario: Sem confirmação
- **WHEN** a ação vem sem `confirm: true`
- **THEN** a resposta é 400 no campo `confirm`

#### Scenario: Pausar ou ativar
- **WHEN** a ação é `pause` ou `activate` para um objeto sincronizado (`level` campaign, adset ou ad)
- **THEN** o status `PAUSED` ou `ACTIVE` é enviado à Meta, gravado localmente e auditado

### Requirement: Orçamento diário
O sistema MUST aceitar mudança de orçamento só em campanha ou conjunto que já usa orçamento diário, com valor de 1 a 100.000 na moeda da conta, convertido para centavos.

#### Scenario: Orçamento em anúncio
- **WHEN** a ação `budget` aponta para `level: "ad"`
- **THEN** a resposta é 400 no campo `level`

#### Scenario: Valor fora da faixa ou item sem orçamento diário
- **WHEN** o valor é menor que 1, maior que 100.000, ou o item não tem `dailyBudget`
- **THEN** a resposta é 400 no campo `dailyBudget`

### Requirement: Criar anúncio sempre pausado
O sistema MUST criar anúncio a partir de um post do Instagram (`igMediaId` com 5 a 40 dígitos) num conjunto já sincronizado, sempre com status `PAUSED`, exigindo que o token enxergue a Página ligada ao Instagram.

#### Scenario: Criação válida
- **WHEN** a ação `create_ad` traz conjunto existente e post válido
- **THEN** são criados o criativo e o anúncio na Meta com `status: "PAUSED"` e a resposta traz o id e `status: "PAUSED"`

#### Scenario: Sem Página ligada
- **WHEN** a conta não tem Instagram com `pageId`
- **THEN** a resposta é 400 explicando que sem a Página a Meta não cria o anúncio

### Requirement: Modo de demonstração
O sistema SHALL usar simuladores da Meta e do YouTube, sem sair para a internet, apenas quando a variável `IG_MOCK` vale `1`.

#### Scenario: Demonstração ligada
- **WHEN** `IG_MOCK` é `1` e uma sincronização roda
- **THEN** as chamadas vão ao simulador local
