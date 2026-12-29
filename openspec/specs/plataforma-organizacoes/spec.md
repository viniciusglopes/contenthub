# Plataforma, organizações e acesso

## Purpose
Cobre login e sessão, isolamento de dados por organização (white label), papéis, convites, equipe, marca por cliente e a administração de clientes pela plataforma. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Login por e-mail e senha
O sistema SHALL autenticar em `POST /api/auth/login` por e-mail e senha (hash scrypt), com a mesma resposta 401 para e-mail inexistente, senha errada, usuário desativado ou organização desativada (salvo administrador da plataforma). Não há cadastro aberto nem recuperação por e-mail.

#### Scenario: Credencial inválida
- **WHEN** o e-mail não existe ou a senha está errada
- **THEN** a resposta é 401 "E-mail ou senha incorretos."

#### Scenario: Excesso de tentativas
- **WHEN** há 8 falhas em 10 minutos para o mesmo IP ou o mesmo e-mail (contador em memória)
- **THEN** a resposta é 429

#### Scenario: Servidor sem segredo
- **WHEN** `AUTH_SECRET` está ausente ou tem menos de 16 caracteres
- **THEN** o login responde 503

### Requirement: Administrador inicial por ambiente
O sistema SHALL criar o administrador da plataforma na primeira tentativa de login a partir de `ADMIN_EMAIL` e `ADMIN_PASSWORD` (nome opcional em `ADMIN_NAME`), sem alterar a senha de usuário já existente, salvo com `ADMIN_RESET=1`.

#### Scenario: Primeira subida
- **WHEN** as duas variáveis existem e não há usuário com o e-mail
- **THEN** o usuário é criado como `platform_admin` na organização padrão e o fato vai para a auditoria

#### Scenario: Recuperação
- **WHEN** o usuário já existe e `ADMIN_RESET=1`
- **THEN** a senha é redefinida e as sessões antigas deixam de valer

### Requirement: Sessão assinada e conferida no banco
O sistema MUST usar o cookie `ch_session` (httpOnly, SameSite=Lax, Secure em produção, 30 dias, assinado com HMAC) e conferir no banco, a cada pedido, usuário ativo, versão da sessão e organização.

#### Scenario: Sessão revogada
- **WHEN** a senha foi trocada ou o usuário desativado depois da emissão do cookie
- **THEN** o pedido responde 401

#### Scenario: Cliente desativado
- **WHEN** a organização do usuário está inativa e ele não é administrador da plataforma
- **THEN** o pedido responde 401

#### Scenario: Troca da própria senha
- **WHEN** a pessoa envia `PUT /api/me` com senha atual correta e nova senha válida (10 a 200 caracteres, com letras e números)
- **THEN** as outras sessões são derrubadas e a atual recebe cookie novo

### Requirement: Proxy como primeira barreira
O sistema MUST barrar no `src/proxy.ts` pedidos sem cookie assinado válido: rotas `/api/` respondem 401 e páginas redirecionam para `/login` (com `next`), exceto a lista de caminhos públicos e os tokens de rotina.

#### Scenario: Caminho público
- **WHEN** o pedido é para `/login`, `/privacidade`, `/convite/`, `/api/auth/*` (login, logout, brand, invite), webhooks, `/api/r/`, `/api/captura/`, `/api/t/` ou `/api/vendas/`
- **THEN** o proxy deixa passar sem sessão

#### Scenario: Token de rotina
- **WHEN** um caminho de `CRON_PATHS` recebe `Authorization: Bearer` igual a `CRON_TOKEN` (mínimo 16 caracteres)
- **THEN** o proxy deixa passar

#### Scenario: Fora do proxy
- **WHEN** o pedido é `/api/uploads`, `/api/estudio/cenas` ou `/api/media/`
- **THEN** o proxy não é aplicado e a própria rota responde pelo acesso

### Requirement: Acesso declarado em cada rota
O sistema SHALL criar as rotas de API com `route(acesso, handler)`, com os níveis `public`, `org`, `owner`, `admin`, `org+cron`, `cron` e `bot` (token `CONTENTHUB_BOT_TOKEN`, mínimo 32 caracteres).

#### Scenario: Membro em rota de dono
- **WHEN** um membro chama uma rota `owner`
- **THEN** a resposta é 403

#### Scenario: Não administrador em rota de admin
- **WHEN** um usuário comum chama uma rota `admin`
- **THEN** a resposta é 404

#### Scenario: Rotina em rota org+cron
- **WHEN** não há sessão e o token de rotina confere
- **THEN** a rota roda para todas as organizações ativas

### Requirement: Isolamento por organização
O sistema MUST tirar a organização sempre da sessão no servidor e recusar, pelo plugin de modelo `tenantPlugin`, consultas, alterações e exclusões de modelos de cliente sem filtro de organização por igualdade, além de impedir mover um registro de organização.

#### Scenario: Consulta sem filtro
- **WHEN** o código consulta um modelo de cliente sem `organization` e sem a opção `crossOrg`
- **THEN** a operação falha com `TenantScopeError`

#### Scenario: Id de outra organização
- **WHEN** um id de outro cliente ou malformado é pedido
- **THEN** a resposta é 404, igual a registro inexistente

### Requirement: Papéis e equipe
O sistema SHALL ter os papéis `platform_admin`, `owner` e `member`; dono e administrador gerem a equipe (`/api/team`) e a marca.

#### Scenario: Alterar colega
- **WHEN** o dono envia `PUT /api/team/{id}` com `active` ou `role` (`owner` ou `member`) de alguém da própria organização
- **THEN** a mudança é gravada, auditada e, na desativação, as sessões da pessoa caem

#### Scenario: Proteções
- **WHEN** alguém tenta desativar a si mesmo, mudar o próprio papel ou deixar a conta sem dono ativo
- **THEN** a resposta é 400

#### Scenario: Administrador da plataforma
- **WHEN** um dono tenta alterar um `platform_admin`
- **THEN** a resposta é 404

### Requirement: Convites e link de nova senha
O sistema SHALL gerar convites `owner`, `member` ou `reset` de uso único, válidos por 7 dias, guardando só o hash SHA-256 do código e devolvendo o link apenas na resposta de criação (base `APP_URL`, ou a origem do pedido). Convite de dono pelo `/api/invites` é só do administrador.

#### Scenario: Aceite
- **WHEN** a pessoa envia nome, e-mail e senha em `POST /api/auth/invite/{token}`
- **THEN** o convite é marcado como usado de forma atômica, o usuário é criado (ou a senha trocada) e a sessão é aberta

#### Scenario: Link inválido
- **WHEN** o convite foi usado, cancelado, venceu, ou a organização ou o usuário estão inativos
- **THEN** a resposta é 410

#### Scenario: E-mail repetido
- **WHEN** o e-mail já pertence a um usuário
- **THEN** a resposta é 409

#### Scenario: Cancelamento
- **WHEN** o dono chama `DELETE /api/invites/{id}` para um convite pendente
- **THEN** o link deixa de valer

### Requirement: Marca por cliente
O sistema SHALL permitir a cada organização nome exibido (até 40 caracteres), cor `#rrggbb` e logo (URL https ou imagem embutida PNG, JPEG, WEBP ou SVG), com padrão "ContentHub".

#### Scenario: Tela de entrada com marca
- **WHEN** alguém abre `/login?c=<slug>` de um cliente ativo
- **THEN** `GET /api/auth/brand` devolve só nome exibido, logo e cor

#### Scenario: Slug desconhecido
- **WHEN** o slug não existe ou o cliente está inativo
- **THEN** a resposta é a marca padrão

### Requirement: Administração de clientes
O sistema SHALL dar ao administrador da plataforma, em `/api/admin/organizations`, a criação de clientes (já com o convite do dono), a listagem com números de uso, a edição de nome, marca e situação, e as chaves por cliente (`publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled`, `youtubeConnectEnabled`), desligadas por padrão.

#### Scenario: E-mail do dono recusado
- **WHEN** a criação do convite do dono falha
- **THEN** o cliente recém-criado é removido

#### Scenario: Desativar cliente
- **WHEN** o administrador grava `active: false`
- **THEN** o acesso é bloqueado sem apagar dados, e a própria organização do administrador é recusada com 400

### Requirement: Chaves da casa de integrações
O sistema MUST guardar cifradas (AES-256-GCM com `CONTENTHUB_ENC_KEY`) as chaves da casa salvas em `/api/admin/integracoes` (YouTube Data e Pexels) e nunca devolvê-las, só indicar se existem.

#### Scenario: Consulta do estado
- **WHEN** o administrador pede `GET /api/admin/integracoes`
- **THEN** recebe `hasKey`, `active` e o último teste, sem o valor da chave

### Requirement: Entrar como cliente
O sistema SHALL permitir ao administrador da plataforma ver os dados de um cliente por `POST /api/admin/impersonate` e sair por `DELETE`, gravando a organização no cookie assinado.

#### Scenario: Início e fim
- **WHEN** o administrador entra ou sai de um cliente
- **THEN** o fato é auditado (`impersonacao.inicio` e `impersonacao.fim`) com autor e IP

### Requirement: Auditoria de acesso
O sistema SHALL registrar em `AuditLog` ações como login, convites, alteração de usuário, senha, marca, clientes, chaves e impersonação, com autor, organização, alvo e IP.

#### Scenario: Consulta no detalhe do cliente
- **WHEN** o administrador abre `GET /api/admin/organizations/{id}`
- **THEN** recebe usuários, convites pendentes e os 10 últimos registros de impersonação
