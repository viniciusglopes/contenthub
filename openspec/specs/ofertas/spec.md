# Ofertas (anúncios ativos por página)

## Purpose
Acompanha, dia a dia, quantos anúncios ativos cada página anunciante tem na Biblioteca de Anúncios da Meta (API oficial `ads_archive`) ou por contagem manual, com variação, selo de temperatura, favoritos por usuário e histórico. Oferece também a lista da casa (curadoria da plataforma) com relatório mensal, liberada pelo módulo Ofertas, e a administração do módulo.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c). Atualizado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Cadastrar oferta da organização
O sistema SHALL permitir em `POST /api/ofertas` criar uma oferta com `{ name, pageId?, offerUrl?, counting, tags, notes? }`: nome com 2 a 100 caracteres, `counting` `api` ou `manual` (padrão `api`), link `http(s)://` e etiquetas `structure` (vsl, pagina_vendas, quiz, outro), `niche` (info, nutra, ecommerce, servico, outro), `language` (pt, es, en, outro), `product` (até 60 caracteres) e até 10 países.

#### Scenario: Contagem pela API sem id da página
- **WHEN** `counting` é `api` e não há `pageId`
- **THEN** a resposta é 400 no campo `pageId` sugerindo a contagem manual

#### Scenario: Etiqueta inválida
- **WHEN** uma etiqueta tem valor fora da lista permitida
- **THEN** a resposta é 400 "Etiqueta inválida."

### Requirement: Id da página extraído do link
O sistema SHALL aceitar no `pageId` o número puro (5 a 25 dígitos) ou um link com `view_all_page_id=` ou `id=`, extraindo o número.

#### Scenario: Link colado
- **WHEN** o usuário cola o link da Biblioteca com `view_all_page_id=` seguido de dígitos
- **THEN** apenas o número é gravado como `pageId`

#### Scenario: Sem número
- **WHEN** o valor não contém um id numérico válido
- **THEN** a resposta é 400 no campo `pageId`

### Requirement: Limites e duplicidade
O sistema MUST limitar a 500 ofertas por organização e MUST recusar com 409 uma página (`pageId`) repetida dentro da mesma organização ou, para o administrador, dentro da lista da casa.

#### Scenario: Página repetida
- **WHEN** a organização cadastra um `pageId` que já tem
- **THEN** a resposta é 409 "Essa página já está na sua lista."

#### Scenario: Limite atingido
- **WHEN** a organização já tem 500 ofertas
- **THEN** a resposta é 400 com o limite

### Requirement: Listar, editar e apagar ofertas
O sistema SHALL listar em `GET /api/ofertas` as ofertas da organização com estatísticas dos últimos 45 dias, selo, favorito do usuário, regras do selo em texto, países usados, tipo de token disponível (`conta`, `casa` ou nulo), se o módulo está ligado e a nota de cobertura; SHALL editar em `PUT /api/ofertas/{id}` e, em `DELETE /api/ofertas/{id}`, apagar a oferta, seu histórico e os favoritos que apontam para ela.

#### Scenario: Apagar oferta
- **WHEN** o usuário apaga uma oferta da organização
- **THEN** a oferta, as contagens diárias e os favoritos dela são removidos

### Requirement: Contagem pela API oficial
O sistema SHALL contar anúncios ativos paginando `ads_archive` com `ad_active_status: ACTIVE`, um `search_page_ids` por vez e os países configurados, contando ids distintos, com página de 250 itens e até 40 páginas (`OFFERS_PAGE_SIZE`, `OFFERS_MAX_PAGES`), e MUST marcar a contagem como incompleta quando parar no teto.

#### Scenario: Teto de paginação
- **WHEN** a página tem mais anúncios do que cabem em 40 páginas
- **THEN** a contagem é gravada com `complete: false` (mostrada como "pelo menos N")

#### Scenario: Erro da Biblioteca
- **WHEN** a Meta recusa por permissão, token vencido ou limite
- **THEN** a mensagem amigável correspondente é gravada como último erro da oferta e o resultado é `erro`

### Requirement: Países pedidos à API
O sistema MUST usar os países da variável `OFFERS_AD_COUNTRIES` quando definida; senão os configurados pelo administrador; senão os 27 países da União Europeia; códigos devem ter 2 letras e no máximo 30 países.

#### Scenario: Variável definida
- **WHEN** `OFFERS_AD_COUNTRIES` está definida
- **THEN** ela vale sobre a configuração da tela e `countriesFromEnv` é verdadeiro na configuração do administrador

### Requirement: Token usado na contagem
O sistema SHALL contar com o token da conta de anúncio ativa da organização; sem conta, MUST usar o token da casa apenas se a organização tiver o módulo Ofertas (`offersEnabled`) ligado.

#### Scenario: Sem token
- **WHEN** a organização não tem conta de anúncio e não tem o módulo (ou a casa não tem token)
- **THEN** cada oferta fica com status `sem_token` e o erro pedindo para conectar conta em Tráfego ou pedir o módulo

### Requirement: Contagem manual vale mais no dia
O sistema SHALL registrar contagem manual em `POST /api/ofertas/{id}/contagem` com `{ count, note, date? }` (inteiro de 0 a 1.000.000, data de hoje até 7 dias atrás, observação de 3 a 300 caracteres), guardando quem registrou, e MUST NOT sobrescrever pela API uma contagem manual do mesmo dia.

#### Scenario: API no dia com contagem manual
- **WHEN** a rotina roda num dia que já tem contagem manual para a oferta
- **THEN** a oferta é pulada com status `manual_hoje`

#### Scenario: Data fora da janela
- **WHEN** a data é futura ou anterior a 7 dias atrás
- **THEN** a resposta é 400 no campo `date`

#### Scenario: Sem observação
- **WHEN** a observação tem menos de 3 caracteres
- **THEN** a resposta é 400 no campo `note`

### Requirement: Rotina e botão de contagem
O sistema SHALL expor `POST /api/ofertas/atualizar` (acesso `org+cron`, `maxDuration` 300 s): com sessão conta a oferta `{ offer }` ou todas as de contagem pela API da organização; com `CRON_TOKEN` e sem sessão o código da rota conta todas as organizações ativas e a lista da casa, com teto de chamadas por rodada em `OFFERS_RUN_MAX_CALLS` (padrão 3000), mas hoje a chamada externa com `CRON_TOKEN` e sem cookie é barrada pelo proxy, porque a rota não está em `CRON_PATHS` (`src/lib/auth.ts`). Rodar de novo no mesmo dia atualiza a linha do dia.

#### Scenario: Chamada externa da rotina barrada no proxy
- **WHEN** uma rotina externa chama `POST /api/ofertas/atualizar` com `Authorization: Bearer` e `CRON_TOKEN` válido, sem cookie de sessão
- **THEN** o proxy responde 401 "Sessão expirada ou não autenticada. Entre de novo." e a rota não é executada

#### Scenario: Lógica da rotina dentro da rota
- **WHEN** o pedido chega à rota com o token de cron válido, sem sessão
- **THEN** a resposta traz `counted`, `errors`, `noToken`, `manualToday`, `calls` e `results`, incluindo as ofertas ativas da lista da casa

#### Scenario: Oferta manual no botão
- **WHEN** a oferta pedida é de contagem manual
- **THEN** ela não é contada pela API e volta com a mensagem de que é de contagem manual

### Requirement: Estatísticas do cartão
O sistema SHALL calcular, a partir da última contagem, a variação contra o dia anterior (só se houver contagem nele) e contra 7 dias antes (aceitando de 7 a 10 dias, a mais próxima de 7), percentuais com uma casa, sinal de fontes misturadas (API x manual) e a curva dos 30 dias terminando na última contagem.

#### Scenario: Sem base de 7 dias
- **WHEN** não há contagem entre 7 e 10 dias antes da última
- **THEN** `delta7` e `delta7Pct` são nulos

### Requirement: Selo de temperatura
O sistema SHALL aplicar as regras do selo em ordem, valendo a primeira que bate; padrão: Escalando (≥ 50 anúncios e alta ≥ 30% em 7 dias), Crescendo (≥ 5 e alta ≥ 10%), Caindo (variação ≤ -15%) e Estável (demais com comparação de 7 dias).

#### Scenario: Sem histórico
- **WHEN** não há contagem, ou nenhuma regra bate por falta de comparação de 7 dias
- **THEN** o selo é "Sem histórico"

#### Scenario: Parou
- **WHEN** a última contagem é zero e a variação de 7 dias é negativa
- **THEN** o selo é "Parou"

### Requirement: Favoritos por usuário
O sistema SHALL marcar ou desmarcar favorito por usuário em `POST /api/ofertas/favoritos` com `{ kind: "org"|"casa", id, on }`, aceitando oferta da casa apenas para quem tem o módulo e apenas se ela estiver ativa.

#### Scenario: Casa sem módulo
- **WHEN** um usuário sem o módulo tenta favoritar oferta da casa
- **THEN** a resposta é de oferta não encontrada

#### Scenario: Tipo inválido
- **WHEN** `kind` não é `org` nem `casa`
- **THEN** a resposta é 400 no campo `kind`

### Requirement: Histórico de 90 dias
O sistema SHALL devolver em `GET /api/ofertas/{id}/historico` (e `GET /api/ofertas/casa/{id}/historico` para a lista da casa) as contagens dos últimos 90 dias, da mais nova para a mais antiga, com fonte, se completa, países, chamadas, quem registrou e observação.

#### Scenario: Histórico da casa arquivada
- **WHEN** um cliente pede o histórico de uma oferta da casa arquivada
- **THEN** a resposta é de não encontrado (o administrador, fora do "entrar como", vê)

### Requirement: Lista da casa atrás do módulo
O sistema MUST liberar `GET /api/ofertas/casa`, o histórico da casa e o relatório mensal só para organizações com `offersEnabled` ligado ou para o administrador fora do "entrar como"; clientes veem só ofertas ativas, com marcação `isNew` e contador `newToday` para as adicionadas hoje.

#### Scenario: Módulo desligado
- **WHEN** um usuário de organização sem o módulo acessa a lista da casa
- **THEN** a resposta é 403 dizendo que o módulo Ofertas não está ligado

### Requirement: Relatório "Mais escaladas do mês"
O sistema SHALL gerar em `GET /api/ofertas/casa/relatorio?mes=AAAA-MM` (padrão o mês atual) as até 20 ofertas da casa com maior alta entre a primeira e a última contagem do mês (exigindo ao menos 2 contagens e alta positiva), com texto plano pronto para copiar e marcação quando há contagem manual.

#### Scenario: Mês inválido ou futuro
- **WHEN** `mes` não está no formato AAAA-MM ou é posterior ao mês atual
- **THEN** a resposta é 400 no campo `mes`

#### Scenario: Nenhuma alta
- **WHEN** nenhuma oferta subiu no mês
- **THEN** o texto informa que não houve alta e que são precisas ao menos 2 contagens

### Requirement: Administração da lista da casa
O sistema SHALL permitir ao administrador da plataforma listar todas as ofertas da casa (inclusive arquivadas) em `GET /api/admin/ofertas`, criar em `POST`, editar em `PUT /api/admin/ofertas/{id}` (incluindo `active`), registrar contagem manual em `POST /api/admin/ofertas/{id}/contagem` e contar pela API em `POST /api/admin/ofertas/atualizar`; o `DELETE` MUST arquivar (`active: false`), sem apagar o histórico. Criar, alterar e arquivar geram auditoria.

#### Scenario: Não administrador
- **WHEN** um usuário que não é administrador chama uma rota `/api/admin/ofertas`
- **THEN** a resposta é 404

#### Scenario: Arquivar
- **WHEN** o administrador apaga uma oferta da casa
- **THEN** ela fica `active: false`, some para os clientes e a resposta traz `archived: true`

### Requirement: Configuração do módulo
O sistema SHALL expor em `GET/PUT /api/admin/ofertas/config` (só administrador) as regras do selo, os países e o token da casa, com as ações `regras` (1 a 10 regras, ids únicos de 2 a 30 caracteres, campos numéricos até 1.000.000 em módulo, tom red/orange/green/gray/blue), `regras_padrao`, `paises`, `token`, `testar_token` e `apagar_token`, registrando auditoria das alterações.

#### Scenario: Token nunca volta
- **WHEN** o administrador consulta a configuração
- **THEN** recebe só se há token e o último teste, nunca o token

#### Scenario: Token incompleto
- **WHEN** o token salvo não tem 40 a 600 caracteres permitidos
- **THEN** a resposta é 400 no campo `token`

#### Scenario: Testar token
- **WHEN** o administrador testa o token
- **THEN** é feita 1 chamada a `ads_archive` e o resultado (ok e mensagem) é gravado como último teste

#### Scenario: Ação desconhecida
- **WHEN** `acao` não é uma das previstas
- **THEN** a resposta é 400

### Requirement: Sem coleta automatizada das páginas públicas
O sistema MUST NOT ler as páginas públicas da Biblioteca de Anúncios por robô; o link da Biblioteca (com `view_all_page_id` quando há id e país único das etiquetas, senão `ALL`) só abre a busca no navegador da pessoa.

#### Scenario: Botão Biblioteca
- **WHEN** a oferta é exibida
- **THEN** `libraryUrl` aponta para a busca pública e nenhuma leitura dessa página é feita pelo servidor
