# Ofertas

## Purpose
O módulo Ofertas (Concorrentes › Ofertas) acompanha páginas anunciantes pela contagem diária de anúncios ativos, vinda da API oficial da Biblioteca de Anúncios da Meta ou digitada por uma pessoa. Há duas listas com o mesmo formato: a da organização e a "lista da casa", curada pelo administrador da plataforma e vista por quem tem o módulo ligado. Cada oferta recebe um selo calculado por regras configuráveis, histórico, favoritos por usuário e um relatório mensal. Código em src/lib/offers/**, src/models/Offer.ts e rotas src/app/api/ofertas/** e src/app/api/admin/ofertas/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cadastro de ofertas da organização
O sistema SHALL criar ofertas via POST /api/ofertas com nome (2+ caracteres), id numérico da página, link da oferta, forma de contar ("api" ou "manual"), etiquetas (estrutura, nicho, produto, idioma, países) e observações. MUST exigir id da página quando a contagem for pela API, recusar página já cadastrada na organização e limitar a 500 ofertas por organização.

#### Scenario: Contagem pela API sem página
- **WHEN** a oferta é enviada com counting "api" e sem id da página
- **THEN** a rota responde 400 pedindo o id numérico ou a contagem manual

#### Scenario: Etiqueta inválida
- **WHEN** estrutura, nicho ou idioma não pertencem às listas permitidas
- **THEN** a rota responde 400 "Etiqueta inválida."

### Requirement: Listagem com estatísticas e selo
GET /api/ofertas SHALL devolver as ofertas da organização com estatísticas dos últimos dias (contagem atual, variação de 1 e 7 dias, minigráfico de 30 dias), selo, favorito do usuário, link da Biblioteca pública, regras do selo, países, tipo de token disponível ("conta", "casa" ou nulo), se o módulo está ligado e o aviso de cobertura da API.

#### Scenario: Oferta sem contagens
- **WHEN** a oferta ainda não tem nenhuma contagem
- **THEN** o selo é "Sem histórico"

### Requirement: Selo por regras configuráveis
O selo MUST ser a primeira regra satisfeita pela contagem e pela variação de 7 dias; regras que dependem de variação são puladas quando não há base de 7 a 10 dias atrás. Contagem zero com queda SHALL virar "Parou". Sem regras personalizadas, valem as padrão: Escalando, Crescendo, Caindo e Estável.

#### Scenario: Oferta que parou
- **WHEN** a contagem atual é 0 e a variação de 7 dias é negativa
- **THEN** o selo é "Parou"

### Requirement: Token da Biblioteca por organização
O sistema SHALL contar as ofertas da organização com o token de uma conta de anúncio ativa dela; sem conta, e com Organization.offersEnabled ligado, MUST usar o token da casa (serviço meta_ad_library em HouseCredential, cifrado). Sem token, a oferta MUST ficar com o erro explicando como conseguir um.

#### Scenario: Sem token nenhum
- **WHEN** a organização não tem conta de anúncio e não tem o módulo ligado
- **THEN** a contagem retorna status "sem_token" e o erro fica registrado na oferta

### Requirement: Contagem diária pela API
POST /api/ofertas/atualizar SHALL aceitar sessão ({ offer? }: uma ou todas as ofertas de contagem pela API da organização) ou cron sem corpo (todas as organizações ativas e a lista da casa). A contagem MUST consultar ads_archive com anúncios ativos, a página e os países configurados, paginando até OFFERS_MAX_PAGES páginas de OFFERS_PAGE_SIZE itens; parar no teto grava complete=false. A rodada usa teto de chamadas OFFERS_RUN_MAX_CALLS. Uma contagem manual do mesmo dia MUST prevalecer e a API não a sobrescreve.

#### Scenario: Já existe contagem manual hoje
- **WHEN** a oferta já tem contagem manual na data de hoje
- **THEN** a API não é chamada para ela e o status é "manual_hoje"

#### Scenario: Teto de paginação
- **WHEN** a paginação atinge o teto de páginas
- **THEN** a contagem é gravada com complete=false (leitura "pelo menos N")

### Requirement: Países pedidos à API
Os países da consulta MUST seguir a prioridade: variável OFFERS_AD_COUNTRIES, depois a configuração do administrador, depois os 27 países da União Europeia. A lista SHALL aceitar no máximo 30 países.

#### Scenario: Variável definida
- **WHEN** OFFERS_AD_COUNTRIES está definida
- **THEN** ela prevalece sobre a configuração salva e a tela de config indica countriesFromEnv

### Requirement: Contagem manual
O sistema SHALL registrar contagem manual via POST /api/ofertas/[id]/contagem (e /api/admin/ofertas/[id]/contagem para a casa) com count inteiro de 0 a 1.000.000, data de hoje ou até 7 dias atrás e observação de pelo menos 3 caracteres sobre a origem do número, guardando quem registrou e quando.

#### Scenario: Data antiga
- **WHEN** a data enviada é de mais de 7 dias atrás ou futura
- **THEN** a rota responde 400 pedindo data de hoje ou de até 7 dias atrás

### Requirement: Histórico, edição e exclusão
GET /api/ofertas/[id]/historico SHALL devolver o histórico de até 90 dias com origem, autor e observação. PUT /api/ofertas/[id] SHALL editar etiquetas, links e forma de contar; DELETE MUST apagar a oferta, seu histórico e os favoritos que apontam para ela.

#### Scenario: Apagar oferta favoritada
- **WHEN** uma oferta da organização com favoritos é apagada
- **THEN** os favoritos e o histórico dela também são apagados

### Requirement: Favoritos por usuário
POST /api/ofertas/favoritos com { kind: "org"|"casa", id, on } SHALL ligar ou desligar o favorito do usuário dentro da organização. Favoritar oferta da casa MUST exigir o módulo ligado e oferta ativa.

#### Scenario: Casa sem módulo
- **WHEN** um usuário sem o módulo tenta favoritar uma oferta da casa
- **THEN** a rota responde 404 "Oferta"

### Requirement: Lista da casa e relatório mensal
GET /api/ofertas/casa, /api/ofertas/casa/[id]/historico e /api/ofertas/casa/relatorio MUST exigir Organization.offersEnabled ou administrador fora do "entrar como", respondendo 403 caso contrário. Só o administrador vê ofertas arquivadas. O relatório SHALL listar até 20 ofertas da casa que mais cresceram no mês (?mes=AAAA-MM, padrão o mês atual), com texto plano.

#### Scenario: Módulo desligado
- **WHEN** um membro de organização sem offersEnabled abre a lista da casa
- **THEN** a rota responde 403 com a mensagem de que o módulo Ofertas não está ligado

### Requirement: Administração da lista da casa
As rotas /api/admin/ofertas/** MUST exigir administrador da plataforma. O administrador SHALL criar, editar e contar agora ofertas da casa; "apagar" MUST arquivar (active=false), mantendo o histórico e permitindo voltar. Criação, alteração e arquivamento são auditados, e página repetida na casa é recusada com 409.

#### Scenario: Arquivar
- **WHEN** o administrador chama DELETE em uma oferta da casa
- **THEN** ela fica active=false, some para os clientes e a resposta traz archived=true

### Requirement: Configuração do módulo
GET/PUT /api/admin/ofertas/config SHALL permitir ao administrador salvar regras do selo (1 a 10), voltar às regras padrão, salvar países, salvar, testar (1 chamada à API) e apagar o token da casa. O token MUST ser gravado cifrado e nunca devolvido: a resposta só informa se existe e o último teste. Ação desconhecida SHALL responder 400.

#### Scenario: Token incompleto
- **WHEN** o token enviado não tem de 40 a 600 caracteres válidos
- **THEN** a rota responde 400 dizendo que o token parece incompleto

#### Scenario: Testar sem token
- **WHEN** o administrador pede testar_token sem token cadastrado
- **THEN** a rota responde 400 "Cadastre o token primeiro."
