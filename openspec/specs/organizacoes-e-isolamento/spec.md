# Organizações e isolamento

## Purpose
Define o modelo white label do ContentHub: cada cliente é uma organização, os dados de cliente pertencem a uma organização e nunca aparecem para outra. Cobre o envelope `route()` de `src/lib/api.ts`, o plugin de isolamento de `src/lib/tenant.ts`, papéis, gestão de clientes pelo administrador (Admin › Clientes), "entrar como", marca por cliente, auditoria, tratamento de erros e a migração para white label. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Toda rota de API passa por route()
Toda rota de `/api` SHALL ser criada por `route(acesso, handler)`, que decide no servidor a organização efetiva a partir da sessão. Os níveis de acesso MUST ser: `public` (sem login), `org` (qualquer logado), `owner` (dono ou administrador), `admin` (só administrador da plataforma), `org+cron` (login ou `CRON_TOKEN`; no cron percorre todas as organizações ativas), `cron` (só `CRON_TOKEN`) e `bot` (só `CONTENTHUB_BOT_TOKEN`).

#### Scenario: Membro em rota de dono
- **WHEN** um membro chama uma rota `owner`
- **THEN** recebe 403 "Só o dono da conta pode fazer isso."

#### Scenario: Cliente em rota de administrador
- **WHEN** um dono ou membro chama uma rota `admin`
- **THEN** recebe 404 "Não encontrado." (a rota não se revela)

#### Scenario: Rotina percorre clientes ativos
- **WHEN** uma rota `org+cron` é chamada sem sessão e com `CRON_TOKEN` válido
- **THEN** o contexto traz todas as organizações ativas em `orgs`

### Requirement: Modelos recusam consulta sem organização
Todo modelo de dado de cliente SHALL usar o plugin de tenant, que adiciona o campo `organization` obrigatório, indexado e imutável, e MUST lançar `TenantScopeError` em consultas, alterações, exclusões e agregações cujo filtro (ou primeiro `$match`) não tenha `organization` por igualdade. Operadores como `$ne`, `$in` ou `$exists` MUST NOT contar como filtro de organização. A única exceção é a opção `crossOrg: true`, usada pela migração e pelas contagens do administrador.

#### Scenario: Consulta esquecendo a organização
- **WHEN** o código faz `find` num modelo de cliente sem `organization` no filtro
- **THEN** a consulta é bloqueada com `TenantScopeError`

#### Scenario: Tentativa de mover registro de organização
- **WHEN** um update tenta definir `organization` diferente da do filtro ou removê-la com `$unset`
- **THEN** a operação é bloqueada

### Requirement: Registro de outra organização responde como inexistente
O sistema SHALL responder 404 tanto para registro inexistente quanto para registro de outra organização, e MUST tratar id malformado (fora do formato ObjectId) também como 404.

#### Scenario: Ataque com id de outro cliente
- **WHEN** o dono do cliente A usa na rota, no link ou no corpo o id de um registro do cliente B
- **THEN** a resposta é 404 ou lista vazia, sem nenhum dado de B, e o banco de B não muda

### Requirement: Prova de isolamento por inventário de rotas
O repositório SHALL manter `tests/isolation.test.ts`, que lê do disco todas as rotas de `src/app/api` e MUST falhar se alguma rota não passou por `route()` ou não tem linha na tabela de casos. Para cada rota o teste confere: 401 sem login (exceto públicas), papel errado barrado, ataque com ids de outro cliente sem efeito e controle com ids próprios funcionando.

#### Scenario: Rota nova sem prova
- **WHEN** alguém cria uma rota em `src/app/api` sem incluí-la na tabela de casos
- **THEN** o teste de inventário falha

### Requirement: Papéis
O sistema SHALL ter três papéis de usuário: `platform_admin` (administrador da plataforma), `owner` (dono) e `member` (membro). Cada usuário pertence a uma organização; `canManage` MUST ser verdadeiro para administrador ou dono.

#### Scenario: Dono gere a própria organização
- **WHEN** um dono acessa equipe ou marca
- **THEN** o acesso é permitido apenas para a organização dele

### Requirement: Gestão de clientes pelo administrador
O administrador SHALL listar todas as organizações com usuários ativos, contas sociais conectadas, projetos ativos, última sincronização, convites pendentes e contagem de registros órfãos; criar um cliente (nome com pelo menos 2 caracteres, slug único gerado do nome) recebendo junto o link de convite do dono; e editar nome, marca, ativo/inativo e as chaves por cliente (`publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled`, `youtubeConnectEnabled`), todas desligadas por padrão. Desativar um cliente MUST NOT apagar dados, e o administrador MUST NOT poder desativar a própria organização de origem.

#### Scenario: Criação com e-mail de dono recusado
- **WHEN** o administrador cria um cliente e o convite do dono falha (ex.: e-mail já usado)
- **THEN** a organização recém-criada é apagada e o erro é devolvido

#### Scenario: Cliente desativado
- **WHEN** o administrador desativa um cliente
- **THEN** donos e membros dele deixam de entrar, os dados continuam gravados e o administrador ainda consegue vê-lo

### Requirement: Entrar como (impersonação)
O administrador SHALL poder "entrar como" um cliente via `POST /api/admin/impersonate`, que grava a organização no cookie assinado e registra `impersonacao.inicio` (quem, qual cliente, IP); `DELETE` MUST voltar à organização de origem e registrar `impersonacao.fim` quando havia impersonação. O "entrar como" MUST valer apenas para usuário `platform_admin`; para outros papéis o campo é ignorado.

#### Scenario: Administrador vendo um cliente
- **WHEN** o administrador entra como o cliente X
- **THEN** a organização efetiva das rotas passa a ser X e `GET /api/me` indica `impersonating: true`

#### Scenario: Administrador sem entrar como
- **WHEN** o administrador usa rotas de dados sem "entrar como"
- **THEN** vê só os dados da própria organização

### Requirement: Marca por organização
O sistema SHALL guardar por organização nome exibido (até 40 caracteres), logo (endereço https de até 2000 caracteres ou imagem PNG, JPEG, WEBP ou SVG embutida de até ~150 KB) e cor `#rrggbb`; vazio MUST cair no padrão ("ContentHub" e cor `#eab308`). O dono edita em `/api/organization`, o administrador em Admin › Clientes. `GET /api/auth/brand?slug=` SHALL ser público e devolver só a marca de cliente ativo, devolvendo a marca padrão para slug desconhecido. As variáveis de cor da interface MUST clarear a cor para leitura no tema escuro e escolher texto preto ou branco sobre o botão conforme a luminância.

#### Scenario: Logo inválido
- **WHEN** o dono envia um logo `http://` ou imagem acima do limite
- **THEN** o sistema responde 400 no campo `logo`

#### Scenario: Tela de entrada com marca
- **WHEN** alguém abre `/login?c=<slug>` de um cliente ativo
- **THEN** a tela mostra nome, logo e cor desse cliente

### Requirement: Auditoria de acesso
O sistema SHALL gravar em `AuditLog` (ação, autor, e-mail do autor, organização, alvo, IP, meta) os eventos de acesso: login, troca de senha, criação e redefinição do administrador por env, convites criados, aceitos e cancelados, impersonação, criação e alteração de clientes, mudança de cada chave por cliente, alteração de usuário da equipe, marca alterada e chaves da casa salvas ou apagadas. O detalhe do cliente SHALL mostrar os 10 últimos "entrar como".

#### Scenario: Chave por cliente ligada
- **WHEN** o administrador liga `trackingEnabled` de um cliente
- **THEN** é gravada a ação `cliente.rastreamento_ligado` com autor e IP

### Requirement: Erros em português com status correto
O sistema SHALL converter qualquer erro de rota em JSON `{ error, field }` com mensagem em português: `FriendlyError` mantém status; `CastError` vira 404; `ValidationError` vira 400 com o campo; chave duplicada vira 409; `CryptoConfigError` vira 503; o resto vira 500 genérico. Erros 500 MUST ser registrados no log só com nome e mensagem.

#### Scenario: Registro duplicado
- **WHEN** uma gravação viola um índice único
- **THEN** a resposta é 409 "Já existe um registro igual a esse."

### Requirement: Administrador inicial e migração white label
O sistema SHALL criar o administrador inicial a partir de `ADMIN_EMAIL` e `ADMIN_PASSWORD` na primeira tentativa de login de cada subida, na organização padrão "Vínculo Digital", sem alterar a senha de usuário já existente a menos que `ADMIN_RESET=1`. `ADMIN_PASSWORD` fraca MUST gerar 503. A migração (`scripts/migrate-white-label.ts`) SHALL ser idempotente: cria a organização padrão, atribui a ela registros sem organização, troca índices únicos globais por índices por organização e, sem `apply`, apenas conta sem escrever.

#### Scenario: Ensaio da migração
- **WHEN** a migração roda sem `apply`
- **THEN** devolve o relatório de quantos registros seriam movidos e quais índices cairiam, sem gravar nada
