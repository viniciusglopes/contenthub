# CRM: relatório de leads, vendas e custo

## Purpose
Descreve o relatório `GET /api/crm/relatorios` (`src/lib/crm/reports.ts`, tela `CrmReports`), que agrupa os leads que entraram no período e as vendas dos webhooks por campanha, conjunto, anúncio, post, automação ou origem, cruzando com o gasto do Tráfego (Meta Ads) só quando os ids batem. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Agrupamentos e toque de atribuição
O relatório SHALL aceitar `agrupar` igual a `campanha` (padrão), `conjunto`, `anuncio`, `post`, `automacao` ou `origem` e `toque` igual a `primeiro` (padrão) ou `ultimo`; agrupamento fora da lista MUST ser recusado.

#### Scenario: Agrupamento inválido
- **WHEN** o relatório é pedido com `agrupar=pais`
- **THEN** a resposta é 400 "Agrupamento inválido."

#### Scenario: Último toque
- **WHEN** o relatório é pedido com `toque=ultimo`
- **THEN** cada lead é atribuído pelo seu `lastTouch`, e a resposta informa `touch: "ultimo"`

### Requirement: Coorte de leads e ganhos do período
O relatório SHALL contar como leads os contatos da organização que entraram no CRM (`leadAt`) dentro do período e, desses, como ganhos os que estão numa etapa do tipo `won` do seu funil, somando o valor dos ganhos.

#### Scenario: Lead ganho fora do período
- **WHEN** um lead entrou antes do período escolhido
- **THEN** ele não é contado nem como lead nem como ganho

### Requirement: Vendas pagas, receita e reembolsos dos webhooks
O relatório SHALL incluir as vendas do período com tipo aprovada, reembolso ou chargeback, atribuídas pelo toque do lead ligado à venda ou, sem lead, pelos parâmetros da própria venda; aprovadas somam vendas e receita, reembolsos e chargebacks somam `refunds`.

#### Scenario: Venda sem lead
- **WHEN** uma venda aprovada não tem contato ligado mas traz id de campanha no toque
- **THEN** ela entra na linha dessa campanha

### Requirement: Custo só quando o id bate
O gasto do Tráfego no período SHALL aparecer na linha apenas quando o id da campanha, conjunto ou anúncio do lead é o mesmo do gasto (`basis: "real"`); por post (gasto dos anúncios feitos a partir do post) ou por UTM com o nome de uma campanha sincronizada, o custo MUST ser rotulado como `estimativa`; UTM com nome que não bate fica sem custo.

#### Scenario: UTM com nome desconhecido
- **WHEN** o lead só tem `utm_campaign` com um nome que não corresponde a nenhuma campanha sincronizada
- **THEN** a linha aparece como "utm_campaign: <nome>" sem custo e com a observação explicando

#### Scenario: Campanha com gasto e nenhum lead
- **WHEN** uma campanha teve gasto no período e nenhum lead
- **THEN** ela aparece no relatório com zero leads e o gasto

### Requirement: Métricas derivadas
Para linhas com custo, o relatório SHALL calcular custo por lead, custo por ganho, CPA (gasto / vendas pagas) e ROAS ((receita − reembolsos) / gasto), arredondados em centavos, e os totais com o gasto total do período e o gasto casado.

#### Scenario: Moedas diferentes
- **WHEN** a organização tem contas de anúncio em moedas diferentes
- **THEN** `currency` é "mista" e as notas avisam que os gastos foram somados sem conversão

### Requirement: Exportação em CSV
Com `formato=csv`, o relatório SHALL ser devolvido como anexo `relatorio-leads-<grupo>.csv` em UTF-8 com BOM, com colunas de grupo, id, nome, leads, ganhos, vendas, receita, reembolsos, gasto, custos, CPA, ROAS, base do custo e observação.

#### Scenario: Baixar por anúncio
- **WHEN** o relatório é pedido com `agrupar=anuncio&formato=csv`
- **THEN** a resposta é o anexo `relatorio-leads-anuncio.csv`
