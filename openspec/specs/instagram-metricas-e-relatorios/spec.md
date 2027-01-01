# Instagram: métricas, painel e relatórios

## Purpose
Descreve a sincronização de métricas das contas do Instagram (perfil, alcance diário da conta, posts e insights), a busca de histórico, o painel por período e os relatórios em texto plano. Código principal: `src/lib/instagram/sync.ts`, `period.ts`, `stats.ts`, `report.ts`, `data.ts`, modelos `InstagramMedia` e `SocialAccount`, rotas `src/app/api/instagram/sync`, `dashboard` e `report`, e a tela `src/components/instagram/InstagramPanel.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Sincronização por sessão ou por rotina
`POST /api/instagram/sync` SHALL sincronizar, com login, as contas ativas do Instagram com token da organização da sessão (filtráveis por `project` ou `account`) e, com `Authorization: Bearer` do `CRON_TOKEN` e sem corpo, MUST percorrer todas as organizações ativas, uma de cada vez e uma conta por vez.

#### Scenario: Rotina diária
- **WHEN** a rotina chama a rota com o token de rotina
- **THEN** todas as organizações ativas são sincronizadas e a resposta traz totais de organizações, contas e falhas

#### Scenario: Falha de uma conta
- **WHEN** a sincronização de uma conta dá erro
- **THEN** o erro amigável é gravado em `lastSyncError` da conta e as demais seguem

### Requirement: Histórico só na primeira sincronização ou a pedido
O sistema SHALL buscar o histórico (até 12 meses de posts e até 90 dias de alcance da conta) na primeira sincronização da conta ou quando pedido com `{ account, historico: true }` por uma pessoa logada; a rotina MUST nunca buscar histórico, e pedir histórico sem `account` MUST dar 400.

#### Scenario: Histórico sem conta
- **WHEN** a pessoa envia `historico: true` sem `account`
- **THEN** a rota responde 400 no campo `account`

#### Scenario: Sincronização diária
- **WHEN** uma conta já sincronizada é atualizada pela rotina
- **THEN** só os posts dos últimos 90 dias são buscados

### Requirement: Tetos de segurança do histórico
A busca de histórico MUST parar ao atingir 1.000 posts, 1.500 chamadas ou 4 minutos por rodada, ou quando a Meta limitar, guardando o que já veio e registrando um aviso com o motivo da parada.

#### Scenario: Meta limita no meio
- **WHEN** a Meta devolve limite de chamadas durante o histórico
- **THEN** os posts já lidos ficam gravados, `historyNote` registra a parada e o aviso sugere buscar de novo em cerca de 1 hora

#### Scenario: Cobertura nunca encolhe
- **WHEN** uma rodada termina antes do fim
- **THEN** `mediaHistorySince` fica com a data mais antiga entre a alcançada agora e a já coberta antes

### Requirement: Renovação automática do token na sincronização
Antes de ler a Meta, a sincronização SHALL renovar o token do login do Instagram quando a ação do token for `renovar` e MUST interromper a conta com erro amigável quando o token estiver vencido; falha na renovação SHALL virar aviso sem derrubar a sincronização.

#### Scenario: Token vencido
- **WHEN** a conta tem o token vencido
- **THEN** a conta não é sincronizada e `lastSyncError` pede um token novo

### Requirement: Dados gravados por organização e ligados aos posts do calendário
A sincronização SHALL gravar seguidores e alcance/views diários da conta, as mídias (`InstagramMedia`) com métricas e um retrato diário, e MUST atualizar as métricas do post do calendário da mesma organização e projeto cujo `externalIds.instagram` coincide com a mídia.

#### Scenario: Post do calendário publicado
- **WHEN** uma mídia sincronizada tem o id gravado em um post do calendário
- **THEN** views, curtidas, comentários, compartilhamentos e salvamentos do post são atualizados e a mídia fica ligada ao post

### Requirement: Período em dias de Brasília com validação estrita
O painel e os relatórios SHALL aceitar `periodo=7d|30d|90d|mes|mes-passado`, `dias=N` (1 a 366) ou `de`/`ate` em AAAA-MM-DD, com precedência `de`/`ate` > `dias` > `periodo` e padrão de 30 dias; entrada inválida MUST responder 400 com mensagem e o campo, nunca um período corrigido.

#### Scenario: Data no futuro
- **WHEN** `ate` é posterior a hoje em Brasília
- **THEN** a resposta é 400 com o campo `ate`

#### Scenario: Intervalo longo demais
- **WHEN** o intervalo entre `de` e `ate` passa de 12 meses
- **THEN** a resposta é 400 pedindo um intervalo de até 12 meses

### Requirement: Painel de uma conta só lê o banco
`GET /api/instagram/dashboard` SHALL montar o painel de uma conta conectada da organização (a pedida ou a primeira) para o período, comparando com o período anterior do mesmo tamanho, e MUST não chamar a Meta; sem base suficiente a variação percentual MUST vir `null`.

#### Scenario: Organização sem conta
- **WHEN** a organização não tem conta conectada
- **THEN** a resposta traz `account` nulo, lista vazia e `dashboard` nulo

#### Scenario: Sem dado anterior
- **WHEN** não há dado do período anterior para comparar
- **THEN** o percentual vem `null` ("sem comparação ainda")

### Requirement: Relatórios em texto plano
`GET /api/instagram/report` SHALL devolver relatórios em texto plano (sem markdown e sem travessão) por conta ativa: `tipo=segunda` (padrão), `tipo=raiox`, relatório do período quando houver parâmetros de período e `tipo=comentarios` para o estudo dos comentários; com o token de rotina MUST percorrer todas as organizações ativas e ignorar `project`, e MUST só ler o banco.

#### Scenario: Período informado
- **WHEN** o pedido traz `periodo=7d` e `tipo=raiox`
- **THEN** o relatório devolvido é o do período e o `tipo` é ignorado

#### Scenario: Chamada da rotina
- **WHEN** a rota é chamada com o token de rotina
- **THEN** a resposta traz um relatório por conta ativa de cada organização ativa, com nome da organização e do projeto

### Requirement: Dois alcances distintos
O sistema SHALL apresentar separadamente o "alcance da conta" (soma do alcance de cada dia, em que a mesma pessoa pode contar mais de uma vez) e o "alcance dos posts do período" (soma só dos posts publicados no período), sem tratá-los como comparáveis.

#### Scenario: Relatório do período
- **WHEN** o relatório do período é gerado
- **THEN** o alcance da conta vem explicado como soma dos dias
