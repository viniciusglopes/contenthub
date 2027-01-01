# Tráfego (Meta Ads)

## Purpose
O módulo Tráfego liga contas de anúncio da Meta a projetos da organização, busca campanhas, conjuntos, anúncios e números diários pela Marketing API (leitura) e mostra um painel por período, com comparação, alcance e posts orgânicos candidatos a anúncio. Ações que mudam anúncios na Meta (pausar, ativar, orçamento diário, criar anúncio pausado) ficam atrás de duas chaves desligadas por padrão. Código em src/lib/ads/**, src/models/Ads.ts, src/components/trafego/** e rotas src/app/api/trafego/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Conectar conta de anúncio por token colado
O sistema SHALL conectar (ou trocar o token de) uma conta de anúncio de um projeto da organização via POST /api/trafego/contas com { project, adAccountId, token }, validando o projeto com assertProject, normalizando o ID para o formato act_..., exigindo token com pelo menos 30 caracteres e conferindo o token e o acesso à conta na Meta antes de gravar. O token MUST ser gravado cifrado em credentials.accessToken (AES-256-GCM) e a conta é única por organização, projeto e adAccountId.

#### Scenario: Token que não enxerga a conta
- **WHEN** a Meta responde erro de parâmetro ao ler a conta informada
- **THEN** a rota responde 400 com a mensagem de que o token não enxerga essa conta de anúncio e nada é gravado

#### Scenario: Conexão bem-sucedida
- **WHEN** o token é válido e enxerga a conta
- **THEN** a conta é criada ou atualizada com nome, moeda, fuso, situação, nome do usuário da Meta, contas do Instagram ligadas (se a permissão existir) e active=true, e a rota responde 201 com a visão pública

### Requirement: Token nunca volta para a tela
O sistema MUST devolver contas de anúncio apenas pela visão pública (publicAdAccount), que informa hasToken e metadados mas nunca o token. A listagem GET /api/trafego/contas SHALL filtrar pela organização da sessão e, opcionalmente, por ?project.

#### Scenario: Listar contas do projeto
- **WHEN** um membro chama GET /api/trafego/contas?project=<id>
- **THEN** recebe as contas daquele projeto da sua organização, ordenadas por criação, sem o campo do token

### Requirement: Ajustar e desconectar conta
O sistema SHALL permitir, via PUT /api/trafego/contas/[id], ativar/inativar a conta e escolher o igUserId usado para concorrentes, recusando com 400 um igUserId que não esteja entre as contas do Instagram vistas pelo token. O DELETE SHALL apagar a conta, suas campanhas/conjuntos/anúncios (AdObject) e números diários (AdInsightDaily) guardados, sem alterar nada na Meta.

#### Scenario: Desconectar
- **WHEN** o usuário desconecta uma conta de anúncio
- **THEN** o token e os dados locais dessa conta são apagados e a resposta é { ok: true }

### Requirement: Sincronização somente leitura
O sistema SHALL sincronizar uma conta buscando campanhas, conjuntos, anúncios e insights por anúncio e por dia, gravando por upsert. A janela padrão MUST ser 90 dias na primeira busca e 30 dias nas seguintes, com no máximo 365 dias. Os números da janela SHALL ser substituídos só quando a busca de insights terminar completa; busca incompleta MUST registrar aviso em lastSyncError. O alcance exato dos períodos-padrão é buscado em chamadas próprias e guardado em reachByRange.

#### Scenario: Busca incompleta
- **WHEN** a Meta tem mais páginas do que o teto de chamadas permite
- **THEN** nada da janela é apagado, as linhas obtidas são gravadas e lastSyncError avisa que os números podem estar incompletos

#### Scenario: Erro conhecido da Meta
- **WHEN** a Meta devolve erro classificado (token inválido, permissão, limite, instabilidade)
- **THEN** a mensagem amigável fica em lastSyncError e o resultado da conta vem com ok=false

### Requirement: Rota de sync com login ou cron
POST /api/trafego/sync SHALL aceitar sessão ou cron (Authorization Bearer com CRON_TOKEN). Com login, aceita { account } ou { project }, e { account, dias } para buscar de 1 a 365 dias; com cron, sem corpo, MUST sincronizar todas as contas ativas de todas as organizações ativas.

#### Scenario: Dias inválidos
- **WHEN** o usuário envia dias fora de 1..365 ou dias sem account
- **THEN** a rota responde 400 explicando o erro

#### Scenario: Cron diário
- **WHEN** o cron chama a rota sem corpo
- **THEN** cada conta ativa é sincronizada e a resposta traz totais de organizações, contas, falhas e os resultados

### Requirement: Painel do projeto por período
GET /api/trafego/painel SHALL exigir ?project de um projeto da organização e aceitar account e os parâmetros de período (periodo, dias, de/ate). Sem account, MUST usar a primeira conta ativa (ou a primeira). O painel SHALL trazer totais, série diária, linhas por campanha/conjunto/anúncio ordenadas por gasto, cobertura dos dados e estado das ações de escrita.

#### Scenario: Projeto sem conta de anúncio
- **WHEN** o projeto não tem conta conectada
- **THEN** a resposta traz accounts vazio, dashboard null, os candidatos orgânicos e o estado de escrita

#### Scenario: Conta pedida inexistente
- **WHEN** ?account não pertence ao projeto
- **THEN** a rota responde 404 "Conta de anúncio"

### Requirement: Comparação, alcance e itens removidos
O painel MUST mostrar comparação com o período anterior somente quando insightsSince for anterior ou igual ao início do período anterior; caso contrário, compare vem com valores nulos. O alcance SHALL ser o exato de reachByRange quando existir e, senão, a soma diária marcada como não exata. Itens parados e sem gasto no período MUST ficar fora da lista, e números de itens que sumiram da Meta SHALL aparecer como "(removido da Meta)".

#### Scenario: Dados insuficientes para comparar
- **WHEN** os dados guardados começam depois do início do período anterior
- **THEN** canCompare é false e prevTotals é null

### Requirement: Candidatos orgânicos a anúncio
O sistema SHALL listar até 6 posts orgânicos do Instagram do projeto (exceto stories) com melhor pontuação no período, indicando se já viraram anúncio e quanto gastaram. Com menos de 3 posts no período, MUST ampliar a busca para os últimos 90 dias e sinalizar widened.

#### Scenario: Poucos posts
- **WHEN** o período tem menos de 3 posts
- **THEN** a busca usa os últimos 90 dias e widened=true

### Requirement: Ações de escrita atrás de duas chaves
As ações pause, activate, budget e create_ad via POST /api/trafego/acoes MUST exigir papel de dono (ou administrador), a variável TRAFEGO_WRITE_ENABLED igual a "true" e Organization.adsWriteEnabled=true; sem as duas, a rota SHALL responder 403 antes de ler qualquer coisa. Toda ação MUST exigir confirm=true e é registrada em auditoria.

#### Scenario: Chave desligada
- **WHEN** TRAFEGO_WRITE_ENABLED não é "true" ou a organização não tem adsWriteEnabled
- **THEN** a rota responde 403 dizendo que as ações estão desligadas e o painel fica só leitura

#### Scenario: Sem confirmação
- **WHEN** as chaves estão ligadas mas confirm não é true
- **THEN** a rota responde 400 pedindo confirmação

### Requirement: Regras das ações na Meta
O orçamento diário MUST ser aceito só para campanha ou conjunto, entre 1 e 100.000 na moeda da conta, convertido para centavos, e recusado quando o item não usa orçamento diário. O create_ad SHALL criar o criativo a partir de um post do Instagram e o anúncio SEMPRE com status PAUSED, exigindo conjunto existente e página ligada ao Instagram.

#### Scenario: Orçamento em anúncio
- **WHEN** a ação budget é pedida com level "ad"
- **THEN** a rota responde 400 explicando que orçamento é da campanha ou do conjunto

#### Scenario: Criar anúncio
- **WHEN** create_ad é pedido com conjunto e post válidos
- **THEN** o anúncio é criado pausado na Meta e a resposta traz status "PAUSED"

### Requirement: Simulador de demonstração
O sistema SHALL substituir as chamadas à Meta e ao YouTube por simuladores somente quando a variável IG_MOCK for "1"; sem ela, as chamadas reais são usadas.

#### Scenario: Modo demonstração
- **WHEN** IG_MOCK é "1"
- **THEN** conectar, sincronizar e ler concorrentes usam dados simulados sem chamadas de rede
