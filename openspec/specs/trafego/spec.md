# Tráfego (anúncios da Meta)

## Purpose
Liga contas de anúncio da Meta aos projetos por token colado, busca campanhas, conjuntos, anúncios e números diários (só leitura), monta o painel do período, sugere posts orgânicos como candidatos a anúncio e, com duas chaves ligadas, permite pausar, ativar, mudar orçamento e criar anúncio pausado.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Conectar conta de anúncio por token colado
O sistema SHALL conectar uma conta de anúncio a um projeto da organização via `POST /api/trafego/contas` com `{ project, adAccountId, token }`, conferindo o token na Meta (`/me` e a conta `act_...`) antes de gravar (`src/lib/ads/accounts.ts`, `connectAdAccount`). O ID é normalizado para `act_<5 a 25 dígitos>`; tokens com menos de 30 caracteres (após remover espaços e prefixo "Bearer") são recusados. A chave única é organização + projeto + adAccountId; reconectar a mesma conta troca o token do registro existente.

#### Scenario: Token não enxerga a conta
- **WHEN** a Meta responde erro de parâmetro ao ler a conta informada
- **THEN** a rota responde 400 no campo `adAccountId` com "Esse token não enxerga essa conta de anúncio..." e nada é gravado

#### Scenario: ID inválido
- **WHEN** o `adAccountId` não tem entre 5 e 25 dígitos
- **THEN** a rota responde 400 pedindo para conferir o ID da conta

#### Scenario: Projeto de outra organização
- **WHEN** o `project` não pertence à organização da sessão
- **THEN** `assertProject` recusa a operação

### Requirement: Token criptografado e nunca devolvido
O sistema MUST guardar o token da conta de anúncio criptografado em `credentials.accessToken` (função `encrypt`, chave `CONTENTHUB_ENC_KEY`) e MUST nunca devolvê-lo à tela; `publicAdAccount` expõe só `hasToken`, `tokenObtainedAt`, `metaUserName`, status e dados de sincronização. O cliente da Graph API não registra a URL em log porque ela carrega o token.

#### Scenario: Listar contas
- **WHEN** a tela chama `GET /api/trafego/contas[?project=]`
- **THEN** recebe as contas da organização da sessão, ordenadas por criação, sem o token

### Requirement: Instagram ligado para concorrentes
O sistema SHALL, ao conectar, buscar as páginas do token com a conta do Instagram ligada (`/me/accounts`, até 3 páginas de resultado) e guardar em `igAccounts`; sem permissão, segue sem elas. O `igUserId` escolhido é mantido se ainda existir na lista, senão vira o primeiro. Em `PUT /api/trafego/contas/[id]` é possível trocar `active` e `igUserId`, que MUST estar entre os `igAccounts` do token.

#### Scenario: Escolher Instagram que o token não vê
- **WHEN** o `PUT` envia um `igUserId` que não está em `igAccounts`
- **THEN** responde 400 "Essa conta do Instagram não aparece para esse token."

### Requirement: Desconectar apaga só os dados locais
O sistema SHALL, em `DELETE /api/trafego/contas/[id]`, apagar a conta de anúncio, seus `AdObject` e `AdInsightDaily` da organização, sem mudar nada na Meta.

#### Scenario: Desconectar conta
- **WHEN** o usuário desconecta uma conta da sua organização
- **THEN** token, campanhas e números guardados somem e a resposta é `{ ok: true }`

### Requirement: Sincronização só leitura com janela de dias
O sistema SHALL buscar campanhas, conjuntos, anúncios e insights por anúncio e por dia (`level=ad`, `time_increment=1`) em `syncAdAccount`: 90 dias na primeira busca, 30 dias nas seguintes, no máximo 365. Os números diários da janela só são apagados e regravados quando a busca de insights terminou completa; busca pela metade não apaga nada. Compras e leads usam UM tipo de ação por ordem de prioridade (ex.: `omni_purchase` antes de `purchase`) para não contar em dobro.

#### Scenario: Busca incompleta
- **WHEN** a paginação atinge o limite de páginas ou o teto de 400 chamadas do cliente
- **THEN** as linhas existentes da janela não são apagadas e `lastSyncError` registra que os números podem estar incompletos

#### Scenario: Erro da Meta
- **WHEN** a Meta devolve erro conhecido (token inválido, permissão, limite, instabilidade)
- **THEN** a conta grava a mensagem amigável em `lastSyncError` e o resultado volta com `ok: false`, sem derrubar as demais contas

### Requirement: Rota de sincronização com login ou CRON_TOKEN
O sistema SHALL expor `POST /api/trafego/sync` com acesso "org+cron": com login, sincroniza `{ account }` ou as contas ativas de `{ project }` (ou todas as ativas da organização); com `Authorization: Bearer <CRON_TOKEN>` e sem sessão, ignora o corpo e sincroniza todas as contas ativas de todas as organizações ativas, janela padrão. O parâmetro `dias` (1 a 365) só vale com login e MUST vir junto com `account`.

#### Scenario: Buscar mais dias sem conta
- **WHEN** o corpo traz `dias` sem `account`
- **THEN** responde 400 "Escolha a conta para buscar mais dias."

#### Scenario: Cron diário
- **WHEN** o agendador chama a rota com o `CRON_TOKEN` válido
- **THEN** a resposta traz `organizations`, `accounts`, `failed` e os resultados por conta

### Requirement: Painel por período
O sistema SHALL montar em `GET /api/trafego/painel?project=...` (períodos 7d, 30d, 90d, mês, mês passado, `dias=N` ou `de/ate`) os totais somados das linhas diárias, a série por dia, e as listas por campanha, conjunto e anúncio ordenadas por gasto. Métricas derivadas (CPM, CPC, CTR, custo por compra/lead, ROAS) são calculadas a partir das somas, não como média de médias. Itens parados e sem gasto no período ficam fora; itens com número mas que não existem mais na Meta aparecem como "(removido da Meta)". Sem conta no projeto, o painel volta vazio mas com os candidatos orgânicos.

#### Scenario: Comparação com período anterior
- **WHEN** os dados guardados (`insightsSince`) não chegam ao começo do período anterior
- **THEN** a comparação percentual vem nula ("sem comparação") e `prevTotals` é nulo

#### Scenario: Alcance
- **WHEN** o período escolhido é um dos períodos-padrão já medidos na sincronização
- **THEN** o alcance mostrado é o real da conta (`exact: true`); caso contrário é a soma do alcance diário com `exact: false`

### Requirement: Candidatos a anúncio pelos posts orgânicos
O sistema SHALL sugerir até 6 posts orgânicos do projeto (exceto stories) com pontuação = (salvos×3 + compartilhamentos×3 + comentários×2 + curtidas) / alcance, exigindo alcance mínimo de max(50, metade da mediana). Com menos de 3 posts no período, olha os últimos 90 dias (`widened`). Cada candidato indica se já está em anúncio e quanto gastou.

#### Scenario: Post de pouco alcance
- **WHEN** um post tem alcance abaixo do mínimo calculado
- **THEN** ele não entra na lista de candidatos

### Requirement: Ações de escrita com duas chaves desligadas por padrão
O sistema MUST só executar ações na Meta (`POST /api/trafego/acoes`) quando `TRAFEGO_WRITE_ENABLED=true` no servidor E `Organization.adsWriteEnabled=true` (ligado pelo administrador em Admin › Clientes, com auditoria). Sem as duas, responde 403 antes de ler qualquer outra coisa. A rota exige acesso "owner" (dono da conta ou quem pode gerenciar). O painel informa o estado das chaves em `write`.

#### Scenario: Chave global desligada
- **WHEN** `TRAFEGO_WRITE_ENABLED` não é `true`
- **THEN** a ação responde 403 dizendo que ali é só leitura

#### Scenario: Usuário sem permissão de gerência
- **WHEN** um membro que não pode gerenciar chama a rota
- **THEN** responde 403 "Só o dono da conta pode fazer isso."

### Requirement: Confirmação explícita e ações permitidas
O sistema MUST exigir `confirm: true` no corpo e uma ação entre `pause`, `activate`, `budget` e `create_ad`; o item alvo MUST existir nos dados sincronizados da organização e da conta. Cada ação bem-sucedida grava auditoria (`trafego.pausado`, `trafego.ativado`, `trafego.orcamento`, `trafego.anuncio_criado`).

#### Scenario: Sem confirmação
- **WHEN** o corpo não traz `confirm: true`
- **THEN** responde 400 "Confirme a ação: ela muda o anúncio de verdade na Meta."

### Requirement: Limites do orçamento diário
O sistema SHALL aceitar orçamento diário só em campanha ou conjunto, entre 1 e 100.000 na moeda da conta (vírgula aceita), convertido para centavos, e só para itens que já usam orçamento diário.

#### Scenario: Orçamento em anúncio
- **WHEN** a ação `budget` mira `level=ad`
- **THEN** responde 400 "Orçamento é da campanha ou do conjunto, não do anúncio."

#### Scenario: Item com orçamento vitalício
- **WHEN** o item não tem `dailyBudget`
- **THEN** responde 400 orientando ajustar pelo Gerenciador

### Requirement: Criar anúncio sempre pausado a partir de post
O sistema MUST criar o anúncio novo (criativo do post do Instagram + anúncio no conjunto escolhido) sempre com `status: PAUSED`, exigindo conjunto sincronizado, `igMediaId` numérico (5 a 40 dígitos) e página ligada ao Instagram visível pelo token.

#### Scenario: Token sem página
- **WHEN** a conta não tem Instagram com `pageId`
- **THEN** responde 400 explicando que sem a página a Meta não cria o anúncio

### Requirement: Modo demonstração sem internet
O sistema SHALL trocar as chamadas à Meta e ao YouTube por simuladores quando `IG_MOCK=1` (`ensureAdsMock`), sem sair para a internet.

#### Scenario: Demonstração
- **WHEN** `IG_MOCK=1` e uma conta é conectada ou sincronizada
- **THEN** os dados vêm do simulador em `src/lib/ads/mock.ts`
