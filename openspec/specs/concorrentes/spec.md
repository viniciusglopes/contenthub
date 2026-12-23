# Concorrentes

## Purpose
Acompanha concorrentes por projeto: perfil público do Instagram via Business Discovery (token do Facebook da conta de anúncio), canal do YouTube via Data API v3, tentativa de anúncios pela API da Biblioteca com link para a busca pública, e uma tabela manual de produtos. Tudo é só leitura e usa cotas gratuitas; há rotina opcional de atualização.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c). Atualizado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Cadastrar concorrente
O sistema SHALL permitir em `POST /api/concorrentes` criar um concorrente com `{ project, name, instagram?, youtube?, facebookPage?, notes? }` num projeto da organização da sessão, exigindo nome com 2 a 80 caracteres e pelo menos uma fonte (Instagram, YouTube ou Página do Facebook).

#### Scenario: Cadastro válido
- **WHEN** o usuário envia projeto válido, nome e ao menos uma fonte
- **THEN** o concorrente é criado e a resposta é 201

#### Scenario: Sem nenhuma fonte
- **WHEN** não há Instagram, YouTube nem Página
- **THEN** a resposta é 400 pedindo pelo menos uma fonte

#### Scenario: Sem projeto
- **WHEN** `project` falta ou não é válido
- **THEN** a resposta é 400 no campo `project`

### Requirement: Limite de concorrentes por projeto
O sistema MUST recusar a criação quando o projeto já tem 30 concorrentes.

#### Scenario: Trigésimo primeiro
- **WHEN** o projeto já tem 30 concorrentes
- **THEN** a resposta é 400 "Limite de 30 concorrentes por projeto."

### Requirement: Validação das fontes
O sistema MUST normalizar o @ do Instagram (aceita link `instagram.com/`, remove `@`, minúsculas) e aceitar só letras, números, ponto e `_` até 30 caracteres; MUST aceitar o YouTube como @ do canal (3 a 30 caracteres), id `UC` + 22 caracteres ou link do canal.

#### Scenario: Instagram inválido
- **WHEN** o @ tem caracteres fora do permitido
- **THEN** a resposta é 400 no campo `instagram`

#### Scenario: YouTube inválido
- **WHEN** o canal não é @, id `UC...` nem link reconhecido
- **THEN** a resposta é 400 no campo `youtube`

### Requirement: Listar concorrentes com crescimento
O sistema SHALL responder em `GET /api/concorrentes?project=` os concorrentes do projeto com a última leitura do Instagram e do YouTube, resumo do Instagram (médias de curtidas e comentários, engajamento sobre seguidores, posts por semana, mix de formatos e 3 melhores posts), crescimento de seguidores e inscritos desde a primeira foto diária, e o estado das fontes disponíveis.

#### Scenario: Fontes disponíveis
- **WHEN** a organização tem conta de anúncio ativa com Instagram escolhido e uma chave do YouTube
- **THEN** `sources.instagram` e `sources.youtube` são verdadeiros e `sources.youtubeHouse` indica se a chave é da casa

#### Scenario: Projeto de outra organização
- **WHEN** o projeto não pertence à organização da sessão
- **THEN** a resposta é de não encontrado

### Requirement: Editar e apagar concorrente
O sistema SHALL permitir em `PUT /api/concorrentes/{id}` editar os campos e em `DELETE /api/concorrentes/{id}` apagar o concorrente e o histórico diário dele, mantendo os produtos ligados sem o vínculo.

#### Scenario: Troca de @
- **WHEN** o @ do Instagram ou o canal do YouTube muda
- **THEN** a última leitura correspondente (`ig` ou `yt`) é limpa

#### Scenario: Apagar com produtos ligados
- **WHEN** o concorrente apagado tinha produtos
- **THEN** os produtos continuam com `competitor` nulo

### Requirement: Instagram pelo Business Discovery
O sistema MUST ler o Instagram de concorrentes pelo Business Discovery no host `graph.facebook.com`, usando o token de uma conta de anúncio ativa com Instagram escolhido (preferindo a do mesmo projeto), trazendo nome, seguidores, total de posts e os 12 posts mais recentes.

#### Scenario: Sem conta de anúncio com Instagram
- **WHEN** não há conta de anúncio ativa com `igUserId`
- **THEN** o resultado do Instagram é `sem_token` e a leitura guarda o aviso de que é preciso token do login do Facebook com `instagram_basic`, `instagram_manage_insights` e `pages_read_engagement`

#### Scenario: Perfil não profissional
- **WHEN** a Meta responde erro de parâmetro ou código 110
- **THEN** o resultado é `erro` com a mensagem de que só contas profissionais (Empresa ou Criador) aparecem

### Requirement: YouTube pela Data API v3
O sistema SHALL ler o canal pela YouTube Data API v3 com a chave da organização (Configurações › APIs, serviço `youtube`) ou, na falta, a chave da casa, trazendo inscritos (nulo se ocultos), total de vídeos, visualizações e os 10 últimos envios, gastando até 3 unidades de cota por atualização.

#### Scenario: Sem chave
- **WHEN** nem a organização nem a casa têm chave do YouTube ativa
- **THEN** o resultado é `sem_chave` com instrução de cadastrar a chave

#### Scenario: Cota esgotada
- **WHEN** o YouTube responde erro de cota
- **THEN** a leitura falha com 429 dizendo que a cota diária gratuita acabou

#### Scenario: Chave recusada
- **WHEN** o YouTube responde 403 ou 400 sobre a chave
- **THEN** a leitura falha com 400 no campo `key`

#### Scenario: Canal inexistente
- **WHEN** o canal não é encontrado
- **THEN** a leitura falha com 404 no campo `youtube`

#### Scenario: Mesmo cliente da API usado pelo Radar
- **WHEN** o Radar de Virais varre um tema no YouTube
- **THEN** usa a mesma chave (da organização ou da casa) e o mesmo cliente da Data API em `src/lib/competitors/youtube.ts` (`searchTrending`), gastando cerca de 102 unidades de cota por varredura (acrescentado em 21/12/2026 a partir do commit db1f39e)

### Requirement: Foto diária do concorrente
O sistema SHALL gravar uma foto por concorrente por dia com seguidores e posts do Instagram e inscritos, vídeos e visualizações do YouTube, sobrescrevendo a do mesmo dia.

#### Scenario: Duas atualizações no mesmo dia
- **WHEN** o concorrente é atualizado duas vezes no mesmo dia
- **THEN** existe uma única linha diária com os números mais recentes

### Requirement: Rota de atualização por sessão ou rotina
O sistema SHALL expor `POST /api/concorrentes/atualizar` (acesso `org+cron`, `maxDuration` 300 s): com sessão atualiza `{ competitor }` ou os de `{ project }` (ou todos da organização); com `CRON_TOKEN` e sem sessão o código da rota atualiza os concorrentes de todas as organizações ativas, até 200 por organização, devolvendo o total de unidades do YouTube gastas, mas hoje a chamada externa com `CRON_TOKEN` e sem cookie é barrada pelo proxy, porque a rota não está em `CRON_PATHS` (`src/lib/auth.ts`).

#### Scenario: Chamada externa da rotina barrada no proxy
- **WHEN** uma rotina externa chama `POST /api/concorrentes/atualizar` com `Authorization: Bearer` e `CRON_TOKEN` válido, sem cookie de sessão
- **THEN** o proxy responde 401 "Sessão expirada ou não autenticada. Entre de novo." e a rota não é executada

#### Scenario: Lógica da rotina dentro da rota
- **WHEN** o pedido chega à rota com `Authorization: Bearer` e o token de cron válido, sem sessão
- **THEN** a resposta traz `organizations`, `competitors`, `ytUnits` e `results` por concorrente

#### Scenario: Projeto inválido com sessão
- **WHEN** `project` enviado não é um id válido
- **THEN** nenhuma atualização é feita para essa organização

### Requirement: Anúncios pela Biblioteca
O sistema SHALL, em `POST /api/concorrentes/{id}/anuncios`, tentar a API `ads_archive` (anúncios ativos, país `BR`, até 25) com o token de uma conta de anúncio ativa, buscando pelo id da Página quando numérico ou por termo, e SHALL devolver sempre o link da busca pública da Biblioteca filtrada no Brasil, avisando que anúncio comercial que não alcançou a União Europeia não vem pela API.

#### Scenario: Sem conta de anúncio
- **WHEN** a organização não tem conta de anúncio ativa
- **THEN** `adLibrary` volta com contagem 0, a nota de cobertura e erro pedindo para conectar uma conta em Tráfego

#### Scenario: Permissão negada
- **WHEN** a Meta recusa por permissão
- **THEN** o erro explica que a pessoa dona do token precisa confirmar identidade e liberar o acesso em `facebook.com/ads/library/api`

#### Scenario: Link público
- **WHEN** a Página é um id numérico de 5 a 25 dígitos
- **THEN** `adLibraryUrl` usa `view_all_page_id`; caso contrário usa busca por palavra-chave

### Requirement: Produtos dos concorrentes
O sistema SHALL manter uma tabela manual de produtos por projeto em `GET/POST /api/concorrentes/produtos` e `PUT/DELETE /api/concorrentes/produtos/{id}`, com nome (2 a 120 caracteres), plataforma, preço (0 a 1.000.000, aceita vírgula decimal), promessa, link `http(s)://`, observações e vínculo opcional a um concorrente do mesmo projeto.

#### Scenario: Concorrente de outro projeto
- **WHEN** o produto é ligado a um concorrente de outro projeto
- **THEN** a resposta é 400 no campo `competitor`

#### Scenario: Preço ou link inválido
- **WHEN** o preço não é número na faixa ou o link não começa com `http(s)://`
- **THEN** a resposta é 400 no campo `price` ou `link`

#### Scenario: Limite de produtos
- **WHEN** o projeto já tem 300 produtos
- **THEN** a resposta é 400 "Limite de 300 produtos por projeto."

### Requirement: Isolamento por organização
O sistema MUST buscar concorrentes, produtos e contas de anúncio sempre filtrando pela organização da sessão.

#### Scenario: Id de outra organização
- **WHEN** o usuário edita, apaga ou atualiza um concorrente ou produto de outra organização
- **THEN** a resposta é de não encontrado
