# Concorrentes

## Purpose
O módulo Concorrentes acompanha, por projeto, perfis públicos de concorrentes no Instagram (Business Discovery da Meta) e no YouTube (YouTube Data API), guarda uma foto diária de seguidores e inscritos, tenta a Biblioteca de Anúncios da Meta e mantém uma tabela manual de produtos. Tudo é só leitura nas plataformas externas. Código em src/lib/competitors/**, src/models/Competitor.ts e rotas src/app/api/concorrentes/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cadastro de concorrente por projeto
O sistema SHALL criar concorrente via POST /api/concorrentes com { project, name, instagram?, youtube?, facebookPage?, notes? }, validando o projeto da organização, exigindo nome com pelo menos 2 caracteres e pelo menos um entre Instagram, YouTube ou página do Facebook. O sistema MUST limitar a 30 concorrentes por projeto.

#### Scenario: Sem nenhuma fonte
- **WHEN** o concorrente é enviado sem Instagram, YouTube e página do Facebook
- **THEN** a rota responde 400 pedindo pelo menos um deles

#### Scenario: Limite atingido
- **WHEN** o projeto já tem 30 concorrentes
- **THEN** a rota responde 400 "Limite de 30 concorrentes por projeto."

### Requirement: Validação de @ e canal
O sistema MUST normalizar o @ do Instagram (aceita link ou @, converte para minúsculas) e recusar valores fora de letras, números, ponto e _ com até 30 caracteres. O canal do YouTube SHALL aceitar @ do canal, id UC... ou link, recusando referência não reconhecida.

#### Scenario: @ inválido
- **WHEN** o @ contém caracteres não permitidos
- **THEN** a rota responde 400 pedindo para conferir o @ do Instagram

### Requirement: Listagem com fontes disponíveis
GET /api/concorrentes?project SHALL devolver os concorrentes do projeto com a última leitura pública e o crescimento desde a primeira foto diária, além de sources indicando se há conta de anúncio ativa com Instagram escolhido (instagram), se há chave do YouTube (youtube e youtubeHouse) e os avisos de cobertura do Instagram e da Biblioteca.

#### Scenario: Sem token do Facebook
- **WHEN** a organização não tem conta de anúncio ativa com igUserId
- **THEN** sources.instagram é false e o aviso explica que é preciso conectar a conta de anúncio em Tráfego

### Requirement: Leitura do Instagram pelo token de anúncios
O sistema SHALL ler o perfil público do concorrente via Business Discovery usando o token de uma conta de anúncio ativa com Instagram escolhido, preferindo a do mesmo projeto e, na falta, qualquer uma da organização. Sem essa conta, MUST marcar o resultado como sem_token e guardar o aviso no concorrente.

#### Scenario: Perfil não profissional
- **WHEN** a Meta não encontra o @ como conta profissional
- **THEN** o erro guardado explica que perfil pessoal ou com restrição de idade não aparece e o status é "erro"

### Requirement: Leitura do YouTube com chave do cliente ou da casa
O sistema SHALL usar a chave do serviço youtube cadastrada pela organização e, na falta, a chave da casa (HouseCredential), ambas decifradas no uso. Sem nenhuma chave, MUST marcar sem_chave. Erros de cota, chave recusada ou API não ativada SHALL virar mensagens amigáveis.

#### Scenario: Cota esgotada
- **WHEN** o YouTube responde erro de cota
- **THEN** o concorrente guarda a mensagem de que a cota diária gratuita acabou

### Requirement: Atualização manual e por cron com foto diária
POST /api/concorrentes/atualizar SHALL aceitar sessão ({ competitor } ou { project }) ou cron sem corpo (todos os concorrentes de todas as organizações ativas, até 200 por organização). Cada leitura bem-sucedida MUST gravar por upsert a foto do dia (CompetitorDaily) com seguidores, posts, inscritos, vídeos e visualizações; a resposta soma as unidades de cota do YouTube gastas.

#### Scenario: Duas atualizações no mesmo dia
- **WHEN** o concorrente é atualizado duas vezes no mesmo dia
- **THEN** existe uma única foto diária para aquela data, com os valores mais recentes

### Requirement: Biblioteca de Anúncios e link público
POST /api/concorrentes/[id]/anuncios SHALL tentar a API da Biblioteca de Anúncios com o token de uma conta de anúncio ativa (do projeto ou da organização), guardar até 25 anúncios e o motivo de erro, e devolver também o link da Biblioteca pública filtrada no Brasil (por id de página numérico ou por termo).

#### Scenario: Sem conta de anúncio
- **WHEN** não há conta de anúncio ativa na organização
- **THEN** a resposta traz count 0, o erro pedindo para conectar a conta em Tráfego e o link público

#### Scenario: Permissão recusada
- **WHEN** a Meta recusa por permissão
- **THEN** o erro explica a exigência de confirmar identidade e liberar o acesso do app na API da Biblioteca

### Requirement: Editar e apagar concorrente
PUT /api/concorrentes/[id] SHALL atualizar os campos do concorrente da organização. DELETE MUST apagar o concorrente e seu histórico diário, mantendo os produtos ligados sem o vínculo.

#### Scenario: Apagar com produtos
- **WHEN** um concorrente com produtos é apagado
- **THEN** os produtos continuam na tabela com competitor nulo

### Requirement: Tabela manual de produtos
O sistema SHALL manter produtos de concorrentes por projeto (nome, plataforma, preço, promessa, link, observações) via /api/concorrentes/produtos e /api/concorrentes/produtos/[id], sem raspagem de plataformas. MUST exigir nome com 2+ caracteres, preço entre 0 e 1.000.000, link iniciando com http(s), concorrente do mesmo projeto e no máximo 300 produtos por projeto.

#### Scenario: Concorrente de outro projeto
- **WHEN** o produto aponta para um concorrente de outro projeto
- **THEN** a rota responde 400 "Esse concorrente é de outro projeto."

#### Scenario: Apagar produto inexistente
- **WHEN** o DELETE não encontra o produto na organização
- **THEN** a rota responde 404 "Produto"
