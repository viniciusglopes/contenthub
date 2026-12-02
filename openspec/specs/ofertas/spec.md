# Ofertas

## Purpose
Monitoramento de ofertas (páginas anunciantes) pela contagem diária de anúncios ativos na Biblioteca de Anúncios da Meta ou por contagem manual, com deltas, selo de temperatura, favoritos por usuário, uma "lista da casa" curada pelo administrador e relatório das mais escaladas do mês. Código em `src/app/api/ofertas/*`, `src/app/api/admin/ofertas/*`, `src/lib/offers/*` e `src/models/Offer.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Cadastro de ofertas da organização
O sistema SHALL criar, editar e excluir ofertas da organização em `POST /api/ofertas`, `PUT /api/ofertas/[id]` e `DELETE /api/ofertas/[id]` (acesso `org`), com nome de 2 a 100 caracteres, link `http(s)://`, etiquetas validadas (`structure`, `niche`, `language`, `product`, até 10 países) e forma de contar `api` ou `manual`, limitado a 500 ofertas por conta (`MAX_OFFERS_PER_ORG`).

#### Scenario: Contagem pela API sem id da página
- **WHEN** `counting` é `api` (padrão) e não há `pageId` numérico
- **THEN** responde 400 no campo `pageId`

#### Scenario: Página repetida
- **WHEN** o `pageId` já está na lista da organização
- **THEN** responde 409 "Essa página já está na sua lista."

#### Scenario: Exclusão
- **WHEN** uma oferta da organização é excluída
- **THEN** o histórico diário e os favoritos que apontam para ela são apagados

### Requirement: Listagem com estatísticas e selo
O sistema SHALL listar em `GET /api/ofertas` as ofertas da organização com estatísticas dos últimos 45 dias (`computeStats` em `src/lib/offers/heat.ts`: última contagem, delta de 1 dia, delta de 7 dias aceitando base de 7 a 10 dias antes, aviso de fontes misturadas, minigráfico de 30 dias), o selo de temperatura, favoritos do usuário, tipo de token disponível, se o módulo está ligado e a nota de cobertura.

#### Scenario: Fontes diferentes no delta
- **WHEN** a última contagem é manual e a base é da API (ou vice-versa)
- **THEN** o delta é calculado com `mixedSources: true`

### Requirement: Selo de temperatura por regras ordenadas
O sistema SHALL atribuir o selo pela primeira regra que bater (padrão: Escalando ≥50 anúncios e ≥30% em 7 dias; Crescendo ≥5 e ≥10%; Caindo ≤-15%; Estável), retornando "Sem histórico" sem contagem ou sem delta de 7 dias exigido, e "Parou" quando a contagem é 0 com queda.

#### Scenario: Oferta zerada
- **WHEN** a última contagem é 0 e o delta de 7 dias é negativo
- **THEN** o selo é `parou`

#### Scenario: Sem comparação
- **WHEN** não há contagem de 7 a 10 dias antes
- **THEN** nenhuma regra com delta bate e o selo é `sem_historico`

### Requirement: Contagem diária pela API oficial
O sistema SHALL contar em `POST /api/ofertas/atualizar` (acesso `org+cron`, `maxDuration` 300) os anúncios ativos distintos por página em `/ads_archive` nos países configurados, gravando um registro por oferta e dia; o cron sem corpo MUST contar todas as organizações ativas e também a lista da casa, com teto de chamadas `OFFERS_RUN_MAX_CALLS` (padrão 3000).

#### Scenario: Contagem manual já feita hoje
- **WHEN** a oferta já tem contagem manual na data de hoje
- **THEN** a API não sobrescreve e o resultado é `manual_hoje`

#### Scenario: Sem token
- **WHEN** a organização não tem conta de anúncio ativa nem acesso ao token da casa
- **THEN** o resultado é `sem_token` e a oferta guarda o erro em `last.error`

#### Scenario: Limite da Meta
- **WHEN** a Meta responde limite de chamadas
- **THEN** grava a mensagem de espera em `last.error` e o resultado é `erro`

### Requirement: Token da Biblioteca de Anúncios
O sistema SHALL usar o token da conta de anúncio ativa da organização (`kind: "conta"`) e, apenas se não houver e `Organization.offersEnabled` estiver ligado, o token da casa (`kind: "casa"`, serviço `meta_ad_library`), que nunca é devolvido à tela.

#### Scenario: Organização sem conta e sem módulo
- **WHEN** não há conta de anúncio e `offersEnabled` é falso
- **THEN** `token` vem `null` em `GET /api/ofertas`

### Requirement: Países consultados
O sistema SHALL consultar os países de `OFFERS_AD_COUNTRIES` quando definido, senão os configurados pelo administrador, senão os 27 países da União Europeia (`apiCountries` em `src/lib/offers/adlibrary.ts`), aceitando no máximo 30 códigos ISO de 2 letras.

#### Scenario: País inválido
- **WHEN** o administrador envia um código fora do padrão de 2 letras
- **THEN** responde 400 no campo `countries`

### Requirement: Contagem manual auditável
O sistema SHALL registrar contagem manual em `POST /api/ofertas/[id]/contagem` (e `POST /api/admin/ofertas/[id]/contagem` para a casa) com inteiro de 0 a 1.000.000, data de hoje até 7 dias atrás e observação de pelo menos 3 caracteres, guardando quem registrou.

#### Scenario: Data antiga
- **WHEN** a data é anterior a 7 dias ou futura
- **THEN** responde 400 no campo `date`

#### Scenario: Sem observação
- **WHEN** a observação tem menos de 3 caracteres
- **THEN** responde 400 no campo `note`

### Requirement: Histórico de 90 dias
O sistema SHALL devolver em `GET /api/ofertas/[id]/historico` e `GET /api/ofertas/casa/[id]/historico` as contagens dos últimos 90 dias com origem (API ou manual), países, chamadas, quem registrou e observação, do mais recente para o mais antigo.

#### Scenario: Oferta da casa arquivada
- **WHEN** um usuário que não é administrador pede o histórico de oferta da casa arquivada
- **THEN** responde 404

### Requirement: Favoritos por usuário
O sistema SHALL marcar e desmarcar favoritos em `POST /api/ofertas/favoritos` com `{ kind: "org"|"casa", id, on }`, únicos por organização+usuário+tipo+oferta; favoritar oferta da casa MUST exigir o módulo Ofertas e oferta ativa.

#### Scenario: Tipo inválido
- **WHEN** `kind` não é `org` nem `casa`
- **THEN** responde 400 no campo `kind`

### Requirement: Lista da casa e módulo Ofertas
O sistema SHALL mostrar a lista da casa em `GET /api/ofertas/casa` apenas com o módulo ligado (`offersEnabled` ou administrador sem personificação), marcando como novas as criadas hoje, e SHALL permitir ao administrador criar, editar e arquivar ofertas da casa em `/api/admin/ofertas` e `/api/admin/ofertas/[id]` com auditoria; `DELETE` MUST apenas arquivar (`active: false`).

#### Scenario: Módulo desligado
- **WHEN** usuário de organização sem `offersEnabled` acessa a lista da casa ou o relatório
- **THEN** responde 403 com `MODULE_OFF`

#### Scenario: Apagar oferta da casa
- **WHEN** o administrador chama `DELETE /api/admin/ofertas/[id]`
- **THEN** a oferta é arquivada, o histórico permanece e é registrado `ofertas.casa_arquivada`

### Requirement: Configuração do módulo pelo administrador
O sistema SHALL permitir em `GET/PUT /api/admin/ofertas/config` editar as regras do selo (1 a 10, ids únicos), voltar ao padrão, definir países, salvar, testar (1 chamada a `/ads_archive`) e apagar o token da casa, sempre auditando e devolvendo apenas `token.has` e o último teste; e em `POST /api/admin/ofertas/atualizar` contar a lista da casa na hora.

#### Scenario: Testar sem token
- **WHEN** `acao: "testar_token"` sem token cadastrado
- **THEN** responde 400 "Cadastre o token primeiro."

#### Scenario: Token malformado
- **WHEN** o token não casa `^[A-Za-z0-9_|-]{40,600}$`
- **THEN** responde 400 no campo `token`

### Requirement: Relatório das mais escaladas do mês
O sistema SHALL gerar em `GET /api/ofertas/casa/relatorio?mes=AAAA-MM` (padrão mês atual) as até 20 ofertas da casa com maior crescimento entre a primeira e a última contagem do mês (mínimo 2 contagens, crescimento positivo), em itens e texto plano.

#### Scenario: Mês futuro
- **WHEN** `mes` é posterior ao mês atual ou mal formatado
- **THEN** responde 400 no campo `mes`
