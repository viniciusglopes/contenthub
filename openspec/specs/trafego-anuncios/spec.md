# Tráfego (anúncios da Meta)

## Purpose
Conexão de contas de anúncio da Meta por projeto, sincronização de campanhas e números diários, painel por período e, com chaves ligadas, ações que alteram anúncios. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Conectar conta de anúncio
O sistema SHALL conectar uma conta por `POST /api/trafego/contas` (projeto, id `act_` e token), conferindo o token na Meta antes de gravar, guardando-o cifrado e nunca devolvendo-o à tela. Qualquer usuário da organização pode conectar, ajustar e desconectar.

#### Scenario: Conta que o token não enxerga
- **WHEN** a Meta recusa o id informado para o token
- **THEN** a resposta é 400 e nada é gravado

#### Scenario: Desconectar
- **WHEN** a conta é removida
- **THEN** o token, os objetos e os números guardados são apagados e nada muda na Meta

### Requirement: Sincronização somente leitura
O sistema MUST sincronizar por `POST /api/trafego/sync` (login ou `CRON_TOKEN`) campanhas, conjuntos, anúncios e números por anúncio e dia: 90 dias na primeira vez, 30 depois, ou de 1 a 365 dias quando pedido para uma conta. No cron, percorre as contas ativas das organizações ativas.

#### Scenario: Dias inválidos
- **WHEN** `dias` está fora de 1 a 365, ou vem sem conta
- **THEN** a resposta é 400

#### Scenario: Busca incompleta
- **WHEN** a paginação dos números não chega ao fim
- **THEN** a janela antiga não é apagada e a conta registra aviso de números incompletos

### Requirement: Erros da Meta
O sistema SHALL traduzir erros da Meta em mensagens em português (token inválido, permissão, limite, instabilidade, rede), guardar o último erro da conta e limitar o número de chamadas por cliente.

#### Scenario: Token vencido na sincronização
- **WHEN** a Meta recusa o token
- **THEN** o resultado da conta vem com `ok: false` e `lastSyncError` é preenchido

### Requirement: Painel por período
O sistema SHALL montar em `GET /api/trafego/painel` totais, comparação com o período anterior, série diária e linhas de campanha, conjunto e anúncio; métricas derivadas saem das somas, e compras/leads usam um único tipo de ação para não contar em dobro.

#### Scenario: Sem histórico para comparar
- **WHEN** os dados guardados não alcançam o início do período anterior
- **THEN** a comparação vem vazia

#### Scenario: Alcance
- **WHEN** o período não tem alcance exato guardado
- **THEN** o painel mostra a soma dos alcances diários marcada como não exata

### Requirement: Candidatos orgânicos
O sistema SHALL sugerir até 6 posts orgânicos do projeto como candidatos a anúncio, pela proporção de salvamentos, compartilhamentos, comentários e curtidas sobre o alcance, exigindo alcance mínimo.

#### Scenario: Poucos posts no período
- **WHEN** o período tem menos de 3 posts
- **THEN** a análise é ampliada para os últimos 90 dias

### Requirement: Ações na Meta com duas chaves
O sistema MUST permitir pausar, ativar, mudar orçamento diário e criar anúncio em `POST /api/trafego/acoes` somente para quem gere a conta, com `TRAFEGO_WRITE_ENABLED=true`, `Organization.adsWriteEnabled` e `confirm: true`, registrando cada ação na auditoria.

#### Scenario: Chaves desligadas
- **WHEN** falta uma das chaves
- **THEN** a resposta é 403 antes de ler a conta

#### Scenario: Sem confirmação
- **WHEN** as chaves estão ligadas e falta `confirm: true`
- **THEN** a resposta é 400

### Requirement: Limites das ações
O sistema SHALL criar anúncio a partir de post do Instagram sempre pausado, aceitar orçamento diário de 1 a 100.000 somente em campanha ou conjunto que já usem orçamento diário, e agir apenas em objetos já sincronizados da organização.

#### Scenario: Orçamento em anúncio
- **WHEN** se tenta mudar o orçamento de um anúncio
- **THEN** a resposta é 400
