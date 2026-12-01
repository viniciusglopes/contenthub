# Autenticação e organizações

## Purpose
Acesso por e-mail e senha com cookie de sessão assinado, organizações white label (clientes) com papéis administrador da plataforma, dono e membro, convites de uso único, "entrar como", marca por cliente, isolamento por organização em duas camadas, chaves de API criptografadas e registro de auditoria. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Login por e-mail e senha
O sistema SHALL autenticar em `POST /api/auth/login` (rota `public`) comparando a senha com hash scrypt (`src/lib/auth.ts`, formato `scrypt$N$r$p$sal$hash`) e, em caso de sucesso, gravar o cookie `ch_session` (httpOnly, sameSite lax, secure em produção, 30 dias) contendo apenas o id do usuário, a versão da sessão e a validade, assinado com HMAC-SHA256 por `AUTH_SECRET`. O sistema MUST responder 503 se `AUTH_SECRET` tiver menos de 16 caracteres, MUST dar a mesma resposta 401 "E-mail ou senha incorretos." para e-mail inexistente, senha errada, usuário desativado ou cliente desativado (exceto administrador), e MUST gastar o tempo de um hash fictício quando o e-mail não existe.

#### Scenario: Credenciais corretas
- **WHEN** um usuário ativo de organização ativa envia e-mail e senha corretos
- **THEN** o sistema atualiza `lastLoginAt`, registra `login` no `AuditLog`, devolve `{ ok: true }` e grava o cookie de sessão

#### Scenario: Usuário desativado
- **WHEN** a senha confere mas o usuário está com `active=false`
- **THEN** o sistema responde 401 com a mesma mensagem de senha incorreta

### Requirement: Freio de tentativas de login
O sistema SHALL limitar a 8 falhas em janela de 10 minutos, em memória, por chave de IP (`x-forwarded-for`) e por chave de e-mail, respondendo 429 quando qualquer uma das chaves estoura; o sucesso MUST limpar as duas chaves. A tela de convite (`/api/auth/invite/[token]`) SHALL usar o mesmo freio com a chave `convite:<ip>`.

#### Scenario: Insistência na mesma conta trocando de IP
- **WHEN** a mesma conta acumula 8 falhas na janela, ainda que de IPs diferentes
- **THEN** o próximo login para esse e-mail recebe 429 "Muitas tentativas"

### Requirement: Sessão conferida no banco a cada pedido
O sistema SHALL, em `getSession` (`src/lib/session.ts`), validar assinatura e validade do cookie e conferir no banco que o usuário existe, está ativo e que `sessionVersion` é igual à do cookie, e que a organização existe e está ativa (organização inativa só é aceita para administrador). Trocar a senha (em `PUT /api/me` ou por link de nova senha) ou desativar o usuário MUST somar 1 em `sessionVersion`, invalidando cookies antigos. O proxy (`src/proxy.ts`) SHALL barrar antes, sem banco, qualquer caminho sem cookie válido (401 em `/api/*`, redirecionamento para `/login?next=` nas páginas), exceto caminhos públicos e caminhos de rotina com `CRON_TOKEN`.

#### Scenario: Cookie de versão antiga
- **WHEN** o usuário trocou a senha e um navegador antigo usa o cookie anterior
- **THEN** a rota responde 401 "Sessão expirada ou não autenticada"

#### Scenario: Logout
- **WHEN** é chamado `POST /api/auth/logout`
- **THEN** o cookie `ch_session` é apagado (maxAge 0)

### Requirement: Administrador inicial por variável de ambiente
O sistema SHALL, na primeira tentativa de login de cada subida (`ensureAdmin` em `src/lib/orgs.ts`), criar o usuário `platform_admin` a partir de `ADMIN_EMAIL` e `ADMIN_PASSWORD` na organização padrão (slug `vinculo-digital`, criada se faltar), sem alterar a senha de um usuário já existente, salvo com `ADMIN_RESET=1`, que redefine senha, papel e ativo e incrementa `sessionVersion`. Senha de administrador fraca MUST gerar erro 503.

#### Scenario: Administrador já existe
- **WHEN** `ADMIN_EMAIL` corresponde a um usuário existente e `ADMIN_RESET` não é `1`
- **THEN** nada é alterado na conta

### Requirement: Papéis e níveis de acesso das rotas
O sistema SHALL ter os papéis `platform_admin`, `owner` e `member` (`src/models/User.ts`) e toda rota de `/api` SHALL nascer de `route(acesso, handler)` (`src/lib/api.ts`) com um dos acessos `public`, `org`, `owner`, `admin`, `org+cron` ou `cron`. Rota `admin` acessada por não administrador MUST responder 404; rota `owner` acessada por membro MUST responder 403 "Só o dono da conta pode fazer isso."; `cron` aceita só `Authorization: Bearer <CRON_TOKEN>`; `org+cron` aceita sessão ou token de rotina, que percorre todas as organizações ativas.

#### Scenario: Membro em rota de dono
- **WHEN** um membro chama `GET /api/team`
- **THEN** o sistema responde 403

#### Scenario: Rotina com token
- **WHEN** uma rota `org+cron` recebe o `CRON_TOKEN` correto sem cookie
- **THEN** `ctx.orgs` contém todas as organizações com `active=true`

### Requirement: Isolamento por organização em duas camadas
O sistema SHALL decidir a organização efetiva sempre no servidor (do usuário, ou da organização do "entrar como" gravada no cookie assinado, válida só para administrador) e os modelos de dado de cliente SHALL usar `tenantPlugin` (`src/lib/tenant.ts`), que adiciona `organization` obrigatório e imutável e MUST recusar com `TenantScopeError` qualquer find/update/delete/count/distinct ou aggregate sem igualdade de `organization` no filtro (operadores como `$in`/`$ne` não contam), além de recusar update que mude ou remova a organização. A única saída é `setOptions({ crossOrg: true })`. Ids malformados MUST virar 404. `tests/isolation.test.ts` SHALL falhar se houver rota fora de `route()` ou sem prova na tabela de isolamento.

#### Scenario: Ids de outro cliente
- **WHEN** o dono da organização A usa ids de registros da organização B
- **THEN** o sistema não lê, não lista, não edita e não apaga nada da B (404)

#### Scenario: Consulta esquecida sem organização
- **WHEN** o código executa `find({})` num modelo com o plugin
- **THEN** a consulta é bloqueada com `TenantScopeError`

### Requirement: Gestão de clientes pelo administrador
O sistema SHALL permitir ao administrador listar organizações com usuários, contas conectadas, projetos, última sincronização, convites pendentes e contagem de registros órfãos (`GET /api/admin/organizations`); criar cliente com slug único derivado do nome já devolvendo o link de convite do dono (`POST`), desfazendo a criação se o convite falhar; e ver/alterar nome, marca, ativo e as chaves por cliente `publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled` (`GET|PUT /api/admin/organizations/[id]`). Desativar MUST apenas bloquear o acesso, sem apagar dados, e o administrador MUST NOT desativar a própria organização de origem.

#### Scenario: Criar cliente com e-mail de dono já usado
- **WHEN** o administrador cria um cliente informando `ownerEmail` de um usuário existente
- **THEN** o sistema responde 409 e a organização recém-criada é apagada

#### Scenario: Ligar publicação de um cliente
- **WHEN** o administrador muda `publishEnabled` para true
- **THEN** a organização é salva e o `AuditLog` recebe `cliente.publicacao_ligada`

### Requirement: Convites e links de nova senha
O sistema SHALL gerar convites de tipo `owner`, `member` ou `reset` com código aleatório de 32 bytes, válidos por 7 dias, guardando apenas o SHA-256 do código (`src/lib/invites.ts`) e devolvendo o link `APP_URL` + `/convite/<código>` só na resposta de criação. Dono gera `member` e `reset` da própria organização (`POST /api/invites`); só administrador gera `owner`, inclusive por `POST /api/admin/organizations/[id]/invites` (cliente precisa estar ativo). O aceite (`POST /api/auth/invite/[token]`) MUST marcar o convite como usado de forma atômica antes de criar o usuário (uso único), exigir senha com 10+ caracteres, letras e números, criar o usuário com o papel do convite (ou trocar a senha no `reset`) e abrir a sessão. Convite usado, vencido, cancelado, ou de organização inativa MUST responder 410. Dono e administrador SHALL poder cancelar convites pendentes (`DELETE /api/invites/[id]`, `DELETE /api/admin/organizations/[id]/invites?invite=`).

#### Scenario: Dois cliques simultâneos no mesmo convite
- **WHEN** duas requisições aceitam o mesmo código ao mesmo tempo
- **THEN** apenas uma cria o usuário e a outra recebe 410

#### Scenario: Dono tenta convidar outro dono
- **WHEN** um dono (não administrador) envia `kind=owner` em `POST /api/invites`
- **THEN** o sistema responde 403 "Só o administrador convida donos."

### Requirement: Equipe e minha conta
O sistema SHALL listar ao dono os usuários e convites pendentes da organização da sessão (`GET /api/team`) e permitir ativar/desativar e trocar papel entre `owner` e `member` (`PUT /api/team/[id]`), MUST impedir que alguém desative ou mude o próprio papel e MUST impedir que a organização fique sem dono ativo. Usuário `platform_admin` MUST aparecer como 404 para quem não é administrador. Em `GET /api/me` o sistema SHALL devolver usuário, organização, marca, papéis e chaves ligadas; em `PUT /api/me`, trocar nome e senha, exigindo a senha atual só quando a senha muda e reemitindo o cookie com a nova versão.

#### Scenario: Rebaixar o último dono
- **WHEN** o único dono ativo é mudado para `member` por outro usuário com permissão
- **THEN** o sistema responde 400 "A conta precisa de pelo menos um dono ativo."

### Requirement: Entrar como (impersonação)
O sistema SHALL permitir ao administrador, por `POST /api/admin/impersonate` com `{ organization }`, regravar o cookie com `imp=<organização>` para ver os dados daquele cliente, e por `DELETE` voltar à própria organização; início e fim MUST ser registrados no `AuditLog` (`impersonacao.inicio`, `impersonacao.fim`) com ator, cliente e IP, e `GET /api/admin/organizations/[id]` SHALL mostrar os 10 últimos registros. `imp` em cookie de não administrador MUST ser ignorado.

#### Scenario: Administrador vendo como cliente
- **WHEN** o administrador entra como a organização X
- **THEN** `GET /api/me` devolve `impersonating: true` e as rotas de dados operam na organização X

### Requirement: Marca por cliente
O sistema SHALL guardar por organização nome exibido (até 40 caracteres), logo (`https://` de até 2000 caracteres ou data URI PNG/JPEG/WEBP/SVG de até 200 mil caracteres) e cor `#rrggbb` (`src/lib/brand.ts`), com padrão "ContentHub" e `#eab308`, e calcular as variáveis CSS `--brand-*` clareando a cor até ficar legível no tema escuro. O dono altera a marca em `GET|PUT /api/organization` (registrando `marca.alterada`); `GET /api/auth/brand?slug=` (público, tela `/login?c=<slug>`) MUST devolver só a marca de cliente ativo e a marca padrão para slug desconhecido.

#### Scenario: Slug inexistente na tela de entrada
- **WHEN** alguém consulta `GET /api/auth/brand?slug=nao-existe`
- **THEN** o sistema devolve a marca padrão, sem revelar se o cliente existe

#### Scenario: Cor inválida
- **WHEN** o dono envia `color` fora do formato `#rrggbb`
- **THEN** o sistema responde 400 com `field: "color"`

### Requirement: Credenciais de API criptografadas
O sistema SHALL manter uma credencial por serviço por organização (`ApiCredential`, índice único `organization+service`) em `GET|POST|DELETE /api/api-credentials`, criptografando com AES-256-GCM (`src/lib/crypto.ts`, chave `CONTENTHUB_ENC_KEY`, formato `enc:v1:`) todo campo cujo nome indique segredo (token, secret, apikey, password, senha, terminados em key). A API MUST NOT devolver segredos: só `credentialsFilled` e os valores não sensíveis; campo enviado em branco MUST manter o valor gravado. Sem `CONTENTHUB_ENC_KEY` válida o sistema MUST recusar gravar segredos.

#### Scenario: Ler chaves salvas
- **WHEN** a tela lista as credenciais
- **THEN** campos sensíveis aparecem apenas como preenchidos (`true`), sem o valor

### Requirement: Auditoria de acesso
O sistema SHALL registrar em `AuditLog` (`src/models/AuditLog.ts`, via `audit()` em `src/lib/orgs.ts`) ação, ator, e-mail do ator, organização, alvo, IP e meta para login, troca de senha, criação/aceite/cancelamento de convite, criação/alteração/ativação de cliente, ligar/desligar chaves por cliente, alteração de marca e de usuário, e impersonação.

#### Scenario: Convite aceito
- **WHEN** um convite de membro é aceito
- **THEN** é gravado `convite.aceito.member` com o novo usuário como ator
