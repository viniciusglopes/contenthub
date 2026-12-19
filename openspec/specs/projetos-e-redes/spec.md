# Projetos e redes sociais

## Purpose
Organiza o trabalho de cada cliente em projetos (marcas ou perfis) e liga a eles as contas de redes sociais com as credenciais criptografadas. Tudo fica dentro da organização da sessão.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Listar projetos
O sistema SHALL listar em `GET /api/projects` apenas os projetos ativos da organização da sessão, ordenados por nome.

#### Scenario: Projeto desativado
- **WHEN** um projeto tem `active: false`
- **THEN** ele não aparece na lista

### Requirement: Criar projeto
O sistema SHALL criar projeto em `POST /api/projects` para qualquer usuário logado, com nome de 2 a 80 caracteres, descrição até 300, ícone até 8 caracteres (padrão "📱"), cor `#rrggbb` opcional e plataformas filtradas entre `instagram`, `tiktok`, `youtube`, `facebook` e `twitter`.

#### Scenario: Nome curto
- **WHEN** o nome tem menos de 2 caracteres
- **THEN** a resposta é 400 "Dê um nome ao projeto." no campo `name`

#### Scenario: Plataforma desconhecida
- **WHEN** a lista de plataformas traz um valor fora das cinco aceitas
- **THEN** esse valor é descartado e o projeto é criado com as demais

### Requirement: Slug único dentro do cliente
O sistema MUST gerar o slug do projeto a partir do nome e mantê-lo único só dentro da organização, acrescentando `-2`, `-3` e assim por diante quando já existir.

#### Scenario: Nome repetido
- **WHEN** o cliente cria um segundo projeto com o mesmo nome
- **THEN** o novo projeto recebe o slug com sufixo `-2`

#### Scenario: Mesmo nome em outro cliente
- **WHEN** outra organização tem um projeto com o mesmo slug
- **THEN** a criação não é afetada

### Requirement: Ler e editar projeto
O sistema SHALL ler (`GET /api/projects/<id>`) e editar (`PUT /api/projects/<id>`) projeto só da organização da sessão, aplicando os mesmos limites da criação; cor fora do formato MUST ser ignorada.

#### Scenario: Projeto de outro cliente
- **WHEN** alguém usa o id de um projeto de outra organização
- **THEN** a resposta é 404 "Projeto não encontrado."

### Requirement: Desativar projeto sem apagar
O sistema SHALL tirar um projeto de cena com `{ active: false }` no `PUT`, sem apagar nada; não há rota de exclusão de projeto.

#### Scenario: Desativação
- **WHEN** o usuário envia `active: false`
- **THEN** o projeto continua no banco e deixa de aparecer na lista de projetos

### Requirement: Listar contas sociais
O sistema SHALL listar em `GET /api/social-accounts` as contas da organização da sessão, ordenadas por plataforma, podendo filtrar por `?project=<id>`, com o projeto trazido apenas se for da mesma organização.

#### Scenario: Filtro com id malformado
- **WHEN** `project` não é um id válido
- **THEN** a lista volta vazia

### Requirement: Credenciais nunca voltam para a tela
O sistema MUST gravar criptografados os campos sensíveis das credenciais da conta (ex.: `accessToken`, `refreshToken`, `appSecret`, `apiKey`, `clientSecret`) e devolver na API só os campos não sensíveis em `credentials` e o mapa `credentialsFilled` indicando o que está preenchido.

#### Scenario: Leitura de conta conectada
- **WHEN** a tela pede uma conta do Instagram com token salvo
- **THEN** a resposta traz `credentialsFilled.accessToken: true` e não traz o token
- **AND** inclui dados de validade do token (`tokenExpiresAt`, `tokenDaysLeft`) e da última sincronização

### Requirement: Cadastrar conta social
O sistema SHALL criar conta em `POST /api/social-accounts` exigindo um projeto da própria organização, com plataforma entre `instagram`, `tiktok`, `youtube`, `facebook` e `twitter` e nome da conta obrigatório.

#### Scenario: Sem projeto
- **WHEN** o pedido não traz projeto válido
- **THEN** a resposta é 400 "Escolha o projeto dessa conta." no campo `project`

#### Scenario: Projeto de outro cliente
- **WHEN** o projeto informado é de outra organização
- **THEN** a resposta é 404 e nada é criado

#### Scenario: Plataforma inválida
- **WHEN** a plataforma não é uma das cinco aceitas ou falta o nome da conta
- **THEN** a validação do modelo responde 400 apontando o campo

### Requirement: Editar conta social
O sistema SHALL editar em `PUT /api/social-accounts/<id>` plataforma, nome, id da conta, ativo e projeto (que precisa ser da mesma organização); campo de credencial em branco MUST manter o valor gravado.

#### Scenario: Token em branco
- **WHEN** o usuário salva a conta sem preencher o token
- **THEN** o token já gravado continua valendo

#### Scenario: Conta de outro cliente
- **WHEN** o id da conta é de outra organização
- **THEN** a resposta é 404 "Conta não encontrado." e nada muda

### Requirement: Remover conta social apaga comentários guardados
O sistema SHALL apagar a conta em `DELETE /api/social-accounts/<id>` e, junto, os comentários de terceiros guardados dessa conta na organização, informando quantos saíram.

#### Scenario: Remoção
- **WHEN** o usuário remove uma conta da própria organização
- **THEN** a resposta é `{ deleted: true, commentsDeleted: <n> }`

#### Scenario: Conta inexistente
- **WHEN** o id não corresponde a nenhuma conta da organização
- **THEN** a resposta é 404
