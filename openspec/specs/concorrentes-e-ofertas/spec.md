# Concorrentes e Ofertas

## Purpose
Acompanha concorrentes por projeto (Instagram via Business Discovery, YouTube via Data API v3, anúncios pela Biblioteca da Meta e produtos digitados à mão) e o módulo Ofertas: páginas anunciantes com contagem diária de anúncios ativos (API oficial ou manual), selo de temperatura, favoritos, histórico, lista da casa mantida pelo administrador e relatório do mês.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Cadastro de concorrente com limite por projeto
O sistema SHALL criar concorrentes via `POST /api/concorrentes` em um projeto da organização, exigindo nome com pelo menos 2 caracteres e ao menos um entre @ do Instagram, canal do YouTube ou página do Facebook, com limite de 30 concorrentes por projeto (`src/lib/competitors/competitors.ts`). O @ do Instagram é normalizado (aceita link, remove @, minúsculas) e MUST casar com `[a-z0-9._]{1,30}`; o YouTube aceita @handle, id `UC...` ou link do canal.

#### Scenario: Sem nenhuma fonte
- **WHEN** o cadastro não traz Instagram, YouTube nem página do Facebook
- **THEN** responde 400 "Informe pelo menos o @ do Instagram, o canal do YouTube ou a página do Facebook."

#### Scenario: 31º concorrente
- **WHEN** o projeto já tem 30 concorrentes
- **THEN** responde 400 "Limite de 30 concorrentes por projeto."

### Requirement: Edição e exclusão de concorrente
O sistema SHALL, em `PUT /api/concorrentes/[id]`, descartar a última leitura do Instagram ou do YouTube quando o respectivo identificador muda; em `DELETE`, apagar o concorrente e seu histórico diário, mantendo os produtos ligados sem o vínculo. Tudo restrito à organização da sessão.

#### Scenario: Troca de @
- **WHEN** o @ do Instagram de um concorrente é alterado
- **THEN** o campo `ig` volta a nulo até a próxima atualização

#### Scenario: Apagar concorrente com produtos
- **WHEN** um concorrente com produtos é apagado
- **THEN** os produtos continuam com `competitor` nulo

### Requirement: Instagram do concorrente exige token do Facebook
O sistema SHALL ler o Instagram público do concorrente pelo Business Discovery no host `graph.facebook.com`, usando o token de uma conta de anúncio ativa com `igUserId` (preferindo a do mesmo projeto, senão qualquer uma da organização), trazendo seguidores, total de posts e os 12 últimos posts. Sem essa conta, marca `sem_token` com a explicação `IG_DISCOVERY_NOTE`.

#### Scenario: Perfil não profissional
- **WHEN** a Meta responde erro de parâmetro (ou código 110) para o @
- **THEN** a leitura guarda o erro "A Meta não achou esse @ como conta profissional..." e o resultado do Instagram é `erro`

### Requirement: YouTube com chave do cliente ou da casa
O sistema SHALL usar a chave do YouTube da organização (`ApiCredential` ativo, serviço `youtube`) e, na falta, a chave da casa (`HouseCredential` serviço `youtube`), marcando `house: true` quando for a da casa. A chave MUST nunca ir para a tela nem para o log. Cada atualização de concorrente gasta até 3 unidades da cota (channels, playlistItems, videos) e traz até 10 vídeos recentes, marcando como short os de até 180 segundos.

#### Scenario: Nenhuma chave
- **WHEN** não há chave do cliente nem da casa
- **THEN** o resultado do YouTube é `sem_chave` com orientação para cadastrar em Configurações › APIs

#### Scenario: Cota esgotada
- **WHEN** o YouTube responde erro de quota
- **THEN** a leitura registra "A cota diária gratuita do YouTube acabou..." (429)

### Requirement: Atualização de concorrentes com login ou CRON_TOKEN
O sistema SHALL expor `POST /api/concorrentes/atualizar` com acesso "org+cron": com login, atualiza `{ competitor }` ou os de `{ project }` (ou todos da organização); com `CRON_TOKEN` e sem sessão, atualiza todos os concorrentes de todas as organizações ativas, até 200 por organização. Cada leitura bem-sucedida grava a foto do dia (`CompetitorDaily`, única por concorrente e data), usada para mostrar o crescimento de seguidores e inscritos.

#### Scenario: Rodada do cron
- **WHEN** o agendador chama a rota com `CRON_TOKEN`
- **THEN** a resposta traz `organizations`, `competitors`, o total de `ytUnits` gastas e os resultados por concorrente

### Requirement: Anúncios do concorrente pela Biblioteca
O sistema SHALL, em `POST /api/concorrentes/[id]/anuncios`, tentar a API da Biblioteca de Anúncios (`ads_archive`, anúncios ativos, país BR, até 25) com o token de uma conta de anúncio ativa, por id numérico da página ou por termo, e SHALL sempre devolver também o link da busca pública da Biblioteca filtrada no Brasil, com a nota de que anúncio comercial que rodou só no Brasil não vem pela API.

#### Scenario: Sem conta de anúncio
- **WHEN** a organização não tem conta de anúncio ativa
- **THEN** a resposta traz zero anúncios, o erro "Sem token da Meta..." e o `adLibraryUrl` público

### Requirement: Produtos de concorrentes digitados à mão
O sistema SHALL manter a tabela de produtos (`/api/concorrentes/produtos`) apenas por digitação (nome, plataforma, preço, promessa, link, observações), com limite de 300 produtos por projeto, preço entre 0 e 1.000.000, link começando com http(s) e concorrente vinculado MUST ser do mesmo projeto.

#### Scenario: Concorrente de outro projeto
- **WHEN** o produto é ligado a um concorrente de outro projeto
- **THEN** responde 400 "Esse concorrente é de outro projeto."

### Requirement: Cadastro de ofertas da organização
O sistema SHALL criar ofertas da organização (`POST /api/ofertas`) com nome, id numérico da página do Facebook (extraído também de links da Biblioteca), link da oferta, forma de contagem (`api` ou `manual`) e etiquetas (estrutura, nicho, idioma, produto, até 10 países), com limite de 500 ofertas por organização e sem página repetida. Contagem pela API MUST ter `pageId`. Apagar a oferta remove histórico e favoritos ligados a ela.

#### Scenario: Página repetida
- **WHEN** a organização cadastra um `pageId` que já está na lista dela
- **THEN** responde 409 "Essa página já está na sua lista."

#### Scenario: Contagem pela API sem página
- **WHEN** `counting` é `api` e não há `pageId`
- **THEN** responde 400 pedindo o id da página ou contagem manual

### Requirement: Contagem diária pela API oficial
O sistema SHALL contar anúncios ativos por página paginando a API oficial `ads_archive` até o fim (250 por página, no máximo 40 páginas, ajustáveis por `OFFERS_PAGE_SIZE` e `OFFERS_MAX_PAGES`), gravando uma linha por página e dia com `complete: false` quando parar no teto. Os países pedidos vêm de `OFFERS_AD_COUNTRIES`, senão da configuração do administrador, senão dos 27 países da UE. A rodada tem teto de chamadas `OFFERS_RUN_MAX_CALLS` (padrão 3000). O sistema MUST nunca ler as páginas públicas da Biblioteca por robô; o link público é só para a pessoa abrir.

#### Scenario: Contagem manual no mesmo dia
- **WHEN** já existe contagem manual da página no dia
- **THEN** a contagem pela API daquele dia é pulada com status `manual_hoje`

#### Scenario: Sem token
- **WHEN** a organização não tem token disponível
- **THEN** a oferta registra o erro e o resultado é `sem_token`

### Requirement: Token da Biblioteca por organização
O sistema SHALL usar, para as ofertas da organização, o token da conta de anúncio ativa dela; sem conta, e somente com `Organization.offersEnabled`, o token da casa (`HouseCredential` serviço `meta_ad_library`). A lista da casa usa sempre o token da casa.

#### Scenario: Sem conta e sem módulo
- **WHEN** a organização não tem conta de anúncio e o módulo Ofertas está desligado
- **THEN** não há token e a tela recebe `token: null`

### Requirement: Rota de atualização de ofertas
O sistema SHALL expor `POST /api/ofertas/atualizar` ("org+cron"): com login conta só a organização da sessão (`{ offer }` ou todas de contagem pela API); com `CRON_TOKEN` conta todas as organizações ativas e também a lista da casa. A resposta resume `counted`, `errors`, `noToken`, `manualToday` e `calls`.

#### Scenario: Cron diário
- **WHEN** o agendador chama a rota com `CRON_TOKEN`
- **THEN** as ofertas de todas as organizações ativas e as ativas da lista da casa são contadas

### Requirement: Contagem manual com origem obrigatória
O sistema SHALL aceitar contagem manual (`POST /api/ofertas/[id]/contagem` e `/api/admin/ofertas/[id]/contagem`) com número inteiro de 0 a 1.000.000, data de hoje até 7 dias atrás e observação de pelo menos 3 caracteres dizendo de onde veio, guardando quem registrou.

#### Scenario: Data antiga
- **WHEN** a data informada é de mais de 7 dias atrás ou futura
- **THEN** responde 400 "A data precisa ser de hoje ou de até 7 dias atrás."

### Requirement: Números do cartão e selo de temperatura
O sistema SHALL mostrar em cada oferta a última contagem, variação contra o dia anterior e contra 7 dias antes (aceitando base de 7 a 10 dias), aviso de fontes misturadas (API x manual) e minigráfico de 30 dias, e SHALL calcular o selo pela primeira regra que bater, em ordem. Padrão: Escalando (≥50 anúncios e alta ≥30% em 7 dias), Crescendo (≥5 e ≥10%), Caindo (≤−15%), Estável; sem contagem ou sem comparação de 7 dias, "Sem histórico"; contagem zero com queda, "Parou".

#### Scenario: Oferta escalando
- **WHEN** a última contagem é 60 e era 40 há 7 dias
- **THEN** o selo é "Escalando"

### Requirement: Favoritos por usuário
O sistema SHALL guardar favoritos por usuário dentro da organização (`POST /api/ofertas/favoritos` com `{ kind: "org"|"casa", id, on }`); favoritar oferta da casa MUST exigir o módulo Ofertas e oferta ativa.

#### Scenario: Favoritar da casa sem módulo
- **WHEN** um usuário sem módulo Ofertas favorita uma oferta da casa
- **THEN** responde "não encontrado"

### Requirement: Lista da casa e relatório exigem o módulo Ofertas
O sistema SHALL liberar a lista da casa (`GET /api/ofertas/casa`), o histórico de oferta da casa e o relatório "Mais escaladas do mês" (`GET /api/ofertas/casa/relatorio?mes=AAAA-MM`) somente quando `Organization.offersEnabled` é verdadeiro ou o usuário é administrador da plataforma sem estar personificando um cliente; caso contrário responde 403 com `MODULE_OFF`. Clientes veem só ofertas ativas; o relatório lista até 20 ofertas com alta entre a primeira e a última contagem do mês (mínimo de 2 contagens).

#### Scenario: Módulo desligado
- **WHEN** um usuário de organização sem `offersEnabled` abre a lista da casa
- **THEN** responde 403 "A lista da casa faz parte do módulo Ofertas..."

#### Scenario: Mês futuro
- **WHEN** o relatório é pedido para um mês posterior ao atual
- **THEN** responde 400 "Mês inválido"

### Requirement: Histórico de 90 dias
O sistema SHALL devolver em `GET /api/ofertas/[id]/historico` (e na versão da casa) as contagens dos últimos 90 dias, do mais novo para o mais antigo, com fonte, países, chamadas, quem registrou e observação.

#### Scenario: Ver histórico
- **WHEN** o usuário abre o histórico de uma oferta da sua organização
- **THEN** recebe `from`, `to`, estatísticas e as linhas do período

### Requirement: Administração da lista da casa e configuração
O sistema MUST restringir `/api/admin/ofertas/*` ao administrador da plataforma (outros recebem 404). O administrador cria ofertas da casa (sem página repetida), edita, arquiva no lugar de apagar (`DELETE` marca `active: false` e mantém o histórico), conta agora pela API e, em `/api/admin/ofertas/config`, altera regras do selo (1 a 10 regras validadas) ou volta às padrão, define países, salva, testa (1 chamada) e apaga o token da casa. O token MUST ser guardado criptografado e nunca devolvido (só "tem token" e o último teste). As ações são auditadas.

#### Scenario: Apagar oferta da casa
- **WHEN** o administrador chama `DELETE /api/admin/ofertas/[id]`
- **THEN** a oferta é arquivada, some para os clientes e a resposta é `{ ok: true, archived: true }`

#### Scenario: Usuário comum na rota admin
- **WHEN** um usuário que não é administrador chama `/api/admin/ofertas`
- **THEN** responde 404 "Não encontrado."
