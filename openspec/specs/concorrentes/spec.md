# Concorrentes

## Purpose
Acompanhamento de concorrentes por projeto: leitura pública de Instagram (Business Discovery) e YouTube, histórico diário de seguidores/inscritos, tentativa na Biblioteca de Anúncios da Meta e tabela manual de produtos. Código em `src/app/api/concorrentes/*`, `src/lib/competitors/*` e `src/models/Competitor.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Cadastro de concorrente
O sistema SHALL criar concorrentes em `POST /api/concorrentes` (acesso `org`) com `project` da organização, nome de 2 a 80 caracteres e pelo menos um entre `instagram`, `youtube` ou `facebookPage`, limitado a 30 concorrentes por projeto.

#### Scenario: Sem nenhuma fonte
- **WHEN** o corpo não traz Instagram, YouTube nem página do Facebook
- **THEN** responde 400 no campo `instagram`

#### Scenario: Limite por projeto
- **WHEN** o projeto já tem 30 concorrentes
- **THEN** responde 400 "Limite de 30 concorrentes por projeto."

### Requirement: Validação das referências
O sistema MUST normalizar o Instagram (`cleanIgHandle`: remove URL e `@`, minúsculas, `^[a-z0-9._]{1,30}$`) e aceitar YouTube apenas como `@handle`, id `UC...` ou link reconhecido por `parseYoutubeRef`.

#### Scenario: @ inválido
- **WHEN** o Instagram contém caracteres fora de letras, números, ponto e `_`
- **THEN** responde 400 no campo `instagram`

#### Scenario: Troca de referência
- **WHEN** `PUT /api/concorrentes/[id]` muda o Instagram ou o YouTube
- **THEN** a leitura guardada daquela fonte (`ig` ou `yt`) é zerada

### Requirement: Listagem com crescimento
O sistema SHALL listar em `GET /api/concorrentes?project=<id>` os concorrentes com última leitura, resumo do Instagram (médias de curtidas/comentários, engajamento sobre seguidores, posts por semana, mix, top 3), crescimento de seguidores/inscritos entre o primeiro e o último `CompetitorDaily`, link da Biblioteca pública e o estado das fontes (`sources`).

#### Scenario: Fontes disponíveis
- **WHEN** a organização tem conta de anúncio ativa com `igUserId` e chave do YouTube
- **THEN** `sources.instagram` e `sources.youtube` vêm verdadeiros, e `youtubeHouse` indica se a chave é a da casa

### Requirement: Atualização somente leitura
O sistema SHALL atualizar em `POST /api/concorrentes/atualizar` (acesso `org+cron`, `maxDuration` 300) Instagram e YouTube públicos de um concorrente (`{ competitor }`), de um projeto (`{ project }`) ou, pelo cron sem corpo, de todos os concorrentes das organizações ativas (até 200 por organização), gravando um `CompetitorDaily` por dia (único por concorrente+data) e somando as unidades de cota do YouTube (`ytUnits`).

#### Scenario: Instagram sem token do Facebook
- **WHEN** não há conta de anúncio ativa com Instagram ligado
- **THEN** o resultado do Instagram é `sem_token` e a leitura guarda a explicação `IG_DISCOVERY_NOTE`

#### Scenario: Perfil não profissional
- **WHEN** a Meta responde código 110 ou erro de parâmetro no Business Discovery
- **THEN** grava o erro dizendo que o @ não foi achado como conta profissional e o resultado é `erro`

#### Scenario: YouTube sem chave ou sem cota
- **WHEN** não há chave própria nem da casa, ou a cota diária acabou
- **THEN** o resultado é `sem_chave` ou `erro` com a mensagem de cota (429)

### Requirement: Chave do YouTube
O sistema SHALL usar a chave do serviço `youtube` da própria organização e, na falta dela, a credencial da casa ativa (`HouseCredential`), indicando `house: true` nesse caso (`youtubeKey` em `src/lib/competitors/youtube.ts`).

#### Scenario: Sem chave própria
- **WHEN** a organização não cadastrou chave e há chave da casa ativa
- **THEN** a leitura usa a chave da casa e grava `yt.house = true`

### Requirement: Biblioteca de Anúncios
O sistema SHALL tentar em `POST /api/concorrentes/[id]/anuncios` a API da Biblioteca de Anúncios com o token de uma conta de anúncio ativa (do projeto ou da organização), guardando até 25 anúncios, e SHALL sempre devolver também o link da busca pública filtrada no Brasil (`adLibraryUrl`).

#### Scenario: Sem conta de anúncio
- **WHEN** a organização não tem conta de anúncio ativa
- **THEN** guarda `adLibrary` com contagem 0 e erro pedindo para conectar uma conta em Tráfego

#### Scenario: Permissão recusada
- **WHEN** a Meta recusa por permissão
- **THEN** guarda o erro explicando a confirmação de identidade exigida pela API

#### Scenario: Link por id de página
- **WHEN** `facebookPage` é numérico (5 a 25 dígitos)
- **THEN** o link usa `search_type=page&view_all_page_id=<id>`; senão, busca por palavra-chave

### Requirement: Exclusão de concorrente
O sistema SHALL, em `DELETE /api/concorrentes/[id]`, apagar o concorrente e seu histórico diário, mantendo os produtos ligados sem o vínculo.

#### Scenario: Concorrente com produtos
- **WHEN** um concorrente com produtos é excluído
- **THEN** os produtos ficam com `competitor: null`

### Requirement: Tabela de produtos dos concorrentes
O sistema SHALL manter produtos à mão por projeto em `GET/POST /api/concorrentes/produtos` e `PUT/DELETE /api/concorrentes/produtos/[id]` (nome 2 a 120, plataforma, preço de 0 a 1.000.000 com vírgula decimal, promessa, link `http(s)://`, observações), até 300 por projeto, e MUST impedir vincular a concorrente de outro projeto.

#### Scenario: Concorrente de outro projeto
- **WHEN** o produto aponta para concorrente cujo projeto difere do produto
- **THEN** responde 400 no campo `competitor`

#### Scenario: Preço inválido
- **WHEN** o preço não é número válido no intervalo
- **THEN** responde 400 no campo `price`
