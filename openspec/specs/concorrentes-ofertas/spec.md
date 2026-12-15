# Concorrentes e Ofertas

## Purpose
Acompanha concorrentes de cada projeto (Instagram público via Business Discovery, YouTube público, tentativa na API da Biblioteca de Anúncios e tabela manual de produtos) e ofertas (páginas do Facebook cuja quantidade de anúncios ativos é contada por dia, pela API oficial da Biblioteca de Anúncios ou manualmente), com selo de temperatura, favoritos por usuário, uma "lista da casa" curada pelo administrador da plataforma e relatório mensal. Cobre `src/app/api/concorrentes/**`, `src/app/api/ofertas/**`, `src/app/api/admin/ofertas/**`, `src/lib/competitors/**`, `src/lib/offers/**` e os modelos `Competitor` e `Offer`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Listar concorrentes do projeto com crescimento
O sistema SHALL responder `GET /api/concorrentes?project=<id>` (acesso `org`) com os concorrentes do projeto da organização, a última leitura pública, o crescimento (`igFollowers`, `ytSubscribers`) entre a primeira e a última foto diária, e um bloco `sources` indicando se há fonte de Instagram (conta de anúncio ativa com `igUserId`), se há chave do YouTube (própria ou da casa) e as notas sobre limitações da Meta.

#### Scenario: Projeto ausente ou de outra organização
- **WHEN** `project` está ausente, malformado ou não pertence à organização
- **THEN** a rota responde 404

#### Scenario: Crescimento com uma única foto
- **WHEN** o concorrente tem só um registro diário
- **THEN** `growth.igFollowers` e `growth.ytSubscribers` vêm nulos

### Requirement: Cadastro e edição de concorrente com limites
O sistema SHALL aceitar `POST /api/concorrentes` com `{ project, name, instagram?, youtube?, facebookPage?, notes? }` e `PUT /api/concorrentes/[id]`, MUST exigir nome com 2 a 80 caracteres, pelo menos um entre Instagram, YouTube ou página do Facebook, @ do Instagram no padrão `[a-z0-9._]{1,30}`, referência de YouTube reconhecível, e MUST limitar a 30 concorrentes por projeto.

#### Scenario: Sem nenhuma fonte
- **WHEN** o cadastro não traz Instagram, YouTube nem página do Facebook
- **THEN** a rota responde 400 no campo `instagram`

#### Scenario: Limite por projeto
- **WHEN** o projeto já tem 30 concorrentes
- **THEN** a rota responde 400 "Limite de 30 concorrentes por projeto."

#### Scenario: Troca de @ limpa a leitura antiga
- **WHEN** o `PUT` muda o Instagram (ou o YouTube) do concorrente
- **THEN** a leitura guardada daquela rede (`ig` ou `yt`) é zerada

### Requirement: Apagar concorrente preserva produtos
O sistema SHALL, em `DELETE /api/concorrentes/[id]`, apagar o concorrente e seu histórico diário (CompetitorDaily) e MUST manter os produtos ligados, apenas removendo o vínculo (`competitor: null`).

#### Scenario: Concorrente com produtos
- **WHEN** um concorrente com produtos é apagado
- **THEN** os produtos continuam existindo com `competitor` nulo e a resposta é `{ ok: true }`

### Requirement: Atualização pública de Instagram e YouTube
O sistema SHALL expor `POST /api/concorrentes/atualizar` (acesso `org+cron`, `maxDuration` 300 s) que lê o Instagram por Business Discovery com o token de uma conta de anúncio ativa com Instagram ligado (preferindo a do mesmo projeto) e o YouTube com a chave da organização ou da casa, gravando uma foto diária por concorrente; com login aceita `{ competitor }` ou `{ project }`, e no cron percorre todas as organizações ativas, no máximo 200 concorrentes por organização.

#### Scenario: Sem token do Facebook
- **WHEN** não há conta de anúncio ativa com `igUserId` na organização
- **THEN** o resultado do Instagram é `sem_token` e a leitura guarda a nota explicando que é preciso o token do login do Facebook

#### Scenario: Perfil não profissional
- **WHEN** a Meta responde erro de parâmetro (ou código 110) para o @
- **THEN** o resultado é `erro` com a mensagem de que só contas profissionais aparecem

#### Scenario: Sem chave do YouTube
- **WHEN** não há chave do serviço `youtube` da organização nem da casa
- **THEN** o resultado do YouTube é `sem_chave`

#### Scenario: Cota do YouTube esgotada
- **WHEN** o YouTube responde erro de cota
- **THEN** a leitura registra o erro amigável (429) e o total de unidades gastas aparece em `ytUnits`

### Requirement: Biblioteca de Anúncios para concorrente
O sistema SHALL, em `POST /api/concorrentes/[id]/anuncios`, tentar a API da Biblioteca de Anúncios com o token de uma conta de anúncio ativa (do projeto ou da organização), guardar até 25 anúncios e MUST sempre devolver também o link da busca pública da Meta filtrada no Brasil (por id da página quando `facebookPage` tem 5 a 25 dígitos, senão por palavra).

#### Scenario: Sem conta de anúncio
- **WHEN** a organização não tem conta de anúncio ativa
- **THEN** `adLibrary` vem com `count: 0` e erro pedindo para conectar uma conta em Tráfego, junto com `adLibraryUrl`

#### Scenario: Permissão recusada
- **WHEN** a Meta recusa por permissão
- **THEN** o erro guardado explica a confirmação de identidade exigida pela API da Biblioteca

### Requirement: Produtos dos concorrentes
O sistema SHALL manter em `/api/concorrentes/produtos` (GET por projeto, POST) e `/api/concorrentes/produtos/[id]` (PUT, DELETE) uma tabela manual com nome (2 a 120), plataforma, preço (0 a 1.000.000), promessa, link `http(s)://` e observações, MUST limitar a 300 produtos por projeto e MUST recusar vínculo com concorrente de outro projeto.

#### Scenario: Concorrente de outro projeto
- **WHEN** o produto é ligado a um concorrente cujo projeto difere do projeto do produto
- **THEN** a rota responde 400 no campo `competitor`

#### Scenario: Link inválido
- **WHEN** `link` não começa com `http://` ou `https://`
- **THEN** a rota responde 400 no campo `link`

#### Scenario: Limite de produtos
- **WHEN** o projeto já tem 300 produtos
- **THEN** a criação responde 400 "Limite de 300 produtos por projeto."

### Requirement: Ofertas da organização
O sistema SHALL responder `GET /api/ofertas` (acesso `org`) com os cartões das ofertas da organização (estatísticas dos últimos 45 dias, selo, favoritos do usuário), regras do selo, países, tipo de token disponível (`conta`, `casa` ou nulo), se o módulo está ligado e `canAdmin` (administrador sem "entrar como"), e SHALL aceitar `POST /api/ofertas`, `PUT` e `DELETE /api/ofertas/[id]`, com no máximo 500 ofertas por organização.

#### Scenario: Contagem pela API sem página
- **WHEN** a oferta tem `counting: "api"` sem `pageId` numérico
- **THEN** a rota responde 400 no campo `pageId`

#### Scenario: Página repetida
- **WHEN** a organização já tem uma oferta com o mesmo `pageId`
- **THEN** a rota responde 409 no campo `pageId`

#### Scenario: Etiqueta fora da lista
- **WHEN** `tags.structure`, `tags.niche` ou `tags.language` traz valor desconhecido
- **THEN** a rota responde 400 "Etiqueta inválida."

#### Scenario: Apagar oferta
- **WHEN** a oferta é apagada
- **THEN** o histórico diário e os favoritos que apontam para ela também são apagados

### Requirement: Contagem diária pela API oficial
O sistema SHALL expor `POST /api/ofertas/atualizar` (acesso `org+cron`, `maxDuration` 300 s) que conta anúncios ativos por página nos países configurados (env `OFFERS_AD_COUNTRIES`, senão a configuração do administrador, senão os 27 países da UE), usando o token da conta de anúncio da organização ou, se o módulo Ofertas estiver ligado, o token da casa; no cron MUST também contar a lista da casa, e MUST respeitar o teto `OFFERS_RUN_MAX_CALLS` (padrão 3000) por cliente.

#### Scenario: Contagem manual do dia prevalece
- **WHEN** já existe contagem manual hoje para a página
- **THEN** a API não sobrescreve e o resultado é `manual_hoje`

#### Scenario: Sem token
- **WHEN** a organização não tem conta de anúncio ativa nem acesso ao token da casa
- **THEN** o resultado é `sem_token` e o erro fica registrado na oferta

#### Scenario: Oferta de contagem manual
- **WHEN** a oferta pedida tem `counting: "manual"`
- **THEN** ela não é contada pela API

### Requirement: Contagem manual com origem registrada
O sistema SHALL aceitar `POST /api/ofertas/[id]/contagem` (acesso `org`) e `POST /api/admin/ofertas/[id]/contagem` (acesso `admin`) com `{ count, note, date? }`, MUST exigir `count` inteiro de 0 a 1.000.000, data de hoje até 7 dias atrás e observação com pelo menos 3 caracteres, e MUST guardar quem registrou e quando, respondendo 201.

#### Scenario: Data antiga
- **WHEN** `date` é anterior a 7 dias atrás ou futura
- **THEN** a rota responde 400 no campo `date`

#### Scenario: Sem origem
- **WHEN** `note` tem menos de 3 caracteres
- **THEN** a rota responde 400 no campo `note`

### Requirement: Selo de temperatura e histórico
O sistema SHALL calcular para cada oferta a última contagem, variação de 1 dia e de 7 dias (aceitando base de 7 a 10 dias antes), aviso de fontes misturadas e minigráfico de 30 dias, e MUST classificar o selo pelas regras configuradas (padrão: Escalando com ≥50 anúncios e +30% em 7 dias; Crescendo com ≥5 e +10%; Caindo com −15% ou menos; Estável), com "Sem histórico" quando não há contagem e "Parou" quando a contagem é zero e caiu; `GET /api/ofertas/[id]/historico` SHALL devolver os 90 dias de histórico.

#### Scenario: Oferta sem contagem
- **WHEN** a oferta nunca foi contada
- **THEN** o selo é "Sem histórico"

#### Scenario: Oferta que zerou
- **WHEN** a última contagem é 0 e a variação de 7 dias é negativa
- **THEN** o selo é "Parou"

### Requirement: Favoritos por usuário
O sistema SHALL aceitar `POST /api/ofertas/favoritos` com `{ kind: "org"|"casa", id, on }`, MUST gravar o favorito por organização e usuário, e MUST permitir favoritar oferta da casa somente a quem tem o módulo Ofertas e apenas ofertas ativas.

#### Scenario: Tipo inválido
- **WHEN** `kind` não é `org` nem `casa`
- **THEN** a rota responde 400 no campo `kind`

#### Scenario: Casa sem módulo
- **WHEN** a organização não tem o módulo e tenta favoritar oferta da casa
- **THEN** a rota responde 404 "Oferta"

### Requirement: Lista da casa restrita ao módulo Ofertas
O sistema SHALL servir `GET /api/ofertas/casa`, `GET /api/ofertas/casa/[id]/historico` e `GET /api/ofertas/casa/relatorio?mes=AAAA-MM` apenas quando `Organization.offersEnabled` for verdadeiro ou o usuário for administrador sem "entrar como", e MUST responder 403 com a mensagem de módulo desligado nos demais casos; ofertas arquivadas só aparecem para o administrador.

#### Scenario: Módulo desligado
- **WHEN** um usuário de organização sem `offersEnabled` chama `GET /api/ofertas/casa`
- **THEN** a rota responde 403

#### Scenario: Mês inválido no relatório
- **WHEN** `mes` não segue `AAAA-MM` ou é posterior ao mês atual
- **THEN** a rota responde 400 no campo `mes`

### Requirement: Administração da lista da casa
O sistema SHALL permitir ao administrador da plataforma (acesso `admin`; outros recebem 404) listar todas as ofertas da casa inclusive arquivadas, criar (`POST /api/admin/ofertas`, 409 para página repetida), editar (`PUT /api/admin/ofertas/[id]`), contar agora (`POST /api/admin/ofertas/atualizar`) e, em `DELETE /api/admin/ofertas/[id]`, MUST apenas arquivar (`active: false`) preservando o histórico, registrando auditoria `ofertas.casa_adicionada`, `ofertas.casa_alterada` ou `ofertas.casa_arquivada`.

#### Scenario: Apagar da casa
- **WHEN** o administrador chama `DELETE /api/admin/ofertas/[id]`
- **THEN** a oferta fica com `active: false`, some para os clientes e a resposta é `{ ok: true, archived: true }`

#### Scenario: Usuário comum
- **WHEN** um usuário não administrador chama uma rota `/api/admin/ofertas`
- **THEN** a resposta é 404 "Não encontrado."

### Requirement: Configuração do módulo e token da casa
O sistema SHALL expor `GET` e `PUT /api/admin/ofertas/config` (acesso `admin`) com as ações `regras` (1 a 10 regras com identificador `[a-z0-9_]{2,30}` único), `regras_padrao`, `paises`, `token`, `testar_token` e `apagar_token`, MUST guardar o token cifrado e nunca devolvê-lo (apenas `token.has` e o último teste) e MUST responder 400 para ação desconhecida.

#### Scenario: Token incompleto
- **WHEN** `acao: "token"` traz valor fora do padrão de 40 a 600 caracteres permitidos
- **THEN** a rota responde 400 no campo `token`

#### Scenario: Testar sem token
- **WHEN** `acao: "testar_token"` é enviada sem token cadastrado
- **THEN** a rota responde 400 "Cadastre o token primeiro."

#### Scenario: Teste do token
- **WHEN** há token cadastrado e o administrador testa
- **THEN** é feita 1 chamada a `/ads_archive` e o resultado (ok, mensagem, data) é gravado em `lastTest`
