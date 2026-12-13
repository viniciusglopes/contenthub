# Autenticação e organizações

## Purpose
Descreve como as pessoas entram no ContentHub (e-mail e senha, sem cadastro aberto), como a sessão é mantida e conferida, como funcionam convites, equipe, organizações white label (marca, slug, `/login?c=`), a área Admin › Clientes, o "entrar como" do administrador, as chaves por cliente e o isolamento de dados por organização (`route()` em `src/lib/api.ts`, plugin de `src/lib/tenant.ts` e `src/proxy.ts`). Documentado em 03/12/2026 a partir do código de origin/main (dd1458e). Atualizado em 07/12/2026 a partir dos commits 0db4e9d (ES-0184).

## Requirements

### Requirement: Login por e-mail e senha
O sistema SHALL autenticar por `POST /api/auth/login` (rota `public`) com `email` e `password`, respondendo `503` quando `AUTH_SECRET` não estiver configurada (menos de 16 caracteres), e MUST devolver a mesma resposta `401` "E-mail ou senha incorretos." (campo `password`) para e-mail inexistente, senha errada, usuário desativado ou organização desativada (exceto para `platform_admin`). Para e-mail inexistente a senha MUST ser conferida contra um hash fictício, gastando o mesmo tempo. No sucesso grava `lastLoginAt`, registra auditoria `login` e emite o cookie de sessão.

#### Scenario: Senha correta
- **WHEN** um usuário ativo de organização ativa envia e-mail e senha corretos
- **THEN** a resposta é `200 { ok: true }` com o cookie `ch_session` e um registro `login` no AuditLog

#### Scenario: Cliente desativado
- **WHEN** um dono ou membro de organização com `active=false` tenta entrar com a senha certa
- **THEN** a resposta é `401` com a mesma mensagem de senha errada

### Requirement: Freio de tentativas de login
O sistema SHALL contar falhas em memória por duas chaves, `ip:<ip>` e `email:<email>`, e MUST recusar com `429` ("Muitas tentativas. Espere 10 minutos...") quando qualquer uma atingir 8 falhas dentro da janela de 10 minutos. Um login bem-sucedido limpa as duas chaves. O IP vem do primeiro valor de `x-forwarded-for` (ou "local").

#### Scenario: Troca de IP não libera
- **WHEN** a mesma conta acumula 8 falhas e o atacante muda de IP
- **THEN** a chave `email:` continua bloqueada e o login responde `429` até a janela vencer

### Requirement: Senhas
O sistema MUST guardar senhas com scrypt nativo (N=32768, r=8, p=1, 64 bytes, sal de 16 bytes) no formato `scrypt$N$r$p$<sal>$<hash>` e SHALL exigir no mínimo 10 e no máximo 200 caracteres, com letras e números. A verificação recusa formatos inválidos e N acima de 2^20 e compara em tempo constante.

#### Scenario: Senha fraca
- **WHEN** alguém define a senha "abcdefghij" (sem número)
- **THEN** a resposta é `400` com "Use letras e números na senha."

### Requirement: Cookie de sessão assinado e conferido no banco
O sistema SHALL usar o cookie `ch_session` (httpOnly, sameSite `lax`, `secure` em produção, path `/`, 30 dias) contendo `{uid, sv, imp?, exp}` em base64url assinado com HMAC-SHA256 de `AUTH_SECRET`. A cada pedido, `getSession` MUST conferir no banco: usuário existente e ativo, `sessionVersion` igual a `sv` e organização existente e ativa (o administrador ainda entra em organização desativada). A organização nunca vem do navegador. `POST /api/auth/logout` (público) apaga o cookie.

#### Scenario: Troca de senha derruba outras sessões
- **WHEN** o usuário troca a senha e `sessionVersion` sobe
- **THEN** cookies antigos com o `sv` anterior passam a resultar em sessão nula (`401`)

#### Scenario: Cookie adulterado
- **WHEN** o payload do cookie é alterado sem refazer a assinatura
- **THEN** a assinatura não confere e a sessão é nula

### Requirement: Primeira barreira no proxy
O `src/proxy.ts` SHALL deixar passar sem login só `/login`, `/privacidade`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/brand`, `/api/instagram/webhook`, `/api/crm/lead-ads/webhook` e os prefixos `/convite/`, `/api/auth/invite/`, `/api/r/`, `/api/captura/`, `/api/t/`, `/api/vendas/`; aceitar cookie de assinatura válida; e aceitar `Authorization: Bearer <CRON_TOKEN>` apenas nas rotas de `CRON_PATHS`. Fora disso MUST responder `401` JSON em `/api/*` e redirecionar páginas para `/login?next=<caminho>`. `/api/uploads`, `/api/estudio/cenas` e `/api/media/` ficam fora do matcher e são protegidos pela própria rota.

#### Scenario: Página sem login
- **WHEN** um visitante sem cookie abre `/?view=crm`
- **THEN** é redirecionado para `/login?next=%2F%3Fview%3Dcrm`

#### Scenario: Pós-login seguro
- **WHEN** a tela de login recebe `next` que não começa com `/` ou começa com `//`
- **THEN** após entrar a pessoa vai para `/`

### Requirement: Toda rota de API nasce de route() com nível de acesso
Toda rota de `/api` SHALL ser criada por `route(acesso, handler)` com um dos níveis `public`, `org`, `owner`, `admin`, `org+cron` ou `cron`. Sem sessão MUST responder `401`; `admin` para não administrador responde `404` ("Não encontrado."); `owner` para quem não é dono nem administrador responde `403`; `cron` aceita só o `CRON_TOKEN` (comparado em tempo constante, mínimo 16 caracteres); `org+cron` com token percorre todas as organizações ativas. Ids malformados viram `404`, e erros viram mensagem em português com o status certo (`CastError` → 404, duplicado → 409, falta de chave de cifra → 503, demais → 500 genérico).

#### Scenario: Membro em rota de dono
- **WHEN** um membro chama `GET /api/team`
- **THEN** a resposta é `403` "Só o dono da conta pode fazer isso."

#### Scenario: Não administrador em rota de admin
- **WHEN** um dono chama `GET /api/admin/organizations`
- **THEN** a resposta é `404`, sem revelar que a rota existe

### Requirement: Isolamento por organização nos modelos
Todo modelo de dado de cliente SHALL usar `tenantPlugin`, que adiciona o campo `organization` obrigatório, indexado e imutável, e MUST lançar `TenantScopeError` em `find`, `findOne`, `countDocuments`, `distinct`, `update*`, `delete*`, `replaceOne` e `findOneAnd*` cujo filtro não tenha igualdade em `organization` (operadores como `$in`/`$ne` não contam), em `aggregate` cujo primeiro estágio não seja `$match` com a organização, e em updates que mudem ou removam `organization`. A única saída é a opção `crossOrg: true`, usada pela migração e pelas contagens do administrador.

#### Scenario: Consulta esquecida
- **WHEN** um código chama `SocialAccount.find({})` sem organização
- **THEN** a consulta falha com "Consulta sem organização bloqueada: SocialAccount.find"

#### Scenario: Registro de outra organização
- **WHEN** um usuário pede um id que pertence a outro cliente
- **THEN** a resposta é `404`, igual a "não existe"

### Requirement: Convites de uso único
O sistema SHALL gerar convites dos tipos `owner`, `member` e `reset` com código aleatório de 32 bytes, guardando só o SHA-256 (`tokenHash`), válidos por 7 dias, e devolver o link `<APP_URL ou origem>/convite/<código>` apenas na resposta de criação. `POST /api/invites` (`owner`) cria para a organização da sessão: `member` por dono, `owner` só por administrador (senão `403`), `reset` para um usuário da organização (administrador de plataforma só visível ao administrador). E-mail já cadastrado MUST dar `409`. `DELETE /api/invites/[id]` cancela convite pendente da própria organização (`revokedAt`), senão `404`.

#### Scenario: Dono tenta convidar dono
- **WHEN** um dono envia `POST /api/invites` com `kind: "owner"`
- **THEN** a resposta é `403` "Só o administrador convida donos."

### Requirement: Aceite do convite
`GET /api/auth/invite/[token]` (público) SHALL devolver tipo, nome da organização, e-mail, nome, validade e marca do cliente quando o convite estiver pendente e a organização ativa; convite usado, vencido, cancelado, de organização inativa ou de usuário inativo (reset) MUST responder `410`. `POST` aceita com nome (mín. 2 caracteres), e-mail (o do convite, se houver) e senha válida, marca o convite como usado numa operação atômica antes de criar o usuário (papel `owner` ou `member`) ou de trocar a senha (reset, somando `sessionVersion`), desfaz a marcação se a criação falhar e já abre a sessão. Há freio por IP (`convite:<ip>`, 8 falhas em 10 min → `429`).

#### Scenario: Dois cliques ao mesmo tempo
- **WHEN** o mesmo link é aceito em paralelo duas vezes
- **THEN** só um pedido cria o usuário e o outro recebe `410`

### Requirement: Equipe da organização
`GET /api/team` (`owner`) SHALL listar os usuários da organização da sessão (sem hash de senha) e os convites pendentes. `PUT /api/team/[id]` (`owner`) ativa/desativa e muda o papel entre `owner` e `member`; a pessoa MUST NOT desativar a si mesma nem mudar o próprio papel, desativar soma `sessionVersion`, `platform_admin` é invisível (`404`) para não administrador, e a organização MUST manter ao menos um dono ativo (senão `400`). Cada alteração registra `usuario.alterado`.

#### Scenario: Rebaixar o último dono
- **WHEN** o administrador, vendo como o cliente, muda para `member` (ou desativa) o único dono ativo da organização
- **THEN** a resposta é `400` "A conta precisa de pelo menos um dono ativo."

### Requirement: Minha conta e /api/me
`GET /api/me` (`org`) SHALL devolver usuário, organização efetiva (id, nome, slug, ativo), marca e variáveis de cor, `isAdmin`, `canManage`, `impersonating`, `features` e as chaves de publicação e automações. `PUT /api/me` altera o nome (mín. 2 caracteres) e, se vier `newPassword`, MUST exigir `currentPassword` correta (senão `400`), validar a nova senha, somar `sessionVersion`, auditar `senha.trocada` e reemitir o cookie preservando o "entrar como".

#### Scenario: Senha atual errada
- **WHEN** o usuário envia `newPassword` com `currentPassword` incorreta
- **THEN** a resposta é `400` no campo `currentPassword`

### Requirement: Marca white label e login por slug
Cada organização SHALL ter `slug` único (gerado de nome sem acento, até 60 caracteres, com sufixo `-2`, `-3`... em colisão) e marca com `displayName` (até 40), `logo` (https até 2000 caracteres ou data URI PNG/JPEG/WEBP/SVG até 200.000 caracteres) e `color` `#rrggbb`; valores inválidos MUST dar `400`. Vazio vale "ContentHub" e a cor padrão `#eab308`. `GET/PUT /api/organization` (`owner`) leem e alteram a marca da própria organização (auditoria `marca.alterada`). `GET /api/auth/brand?slug=` (público) devolve só a marca de cliente ativo e, para slug desconhecido, a marca padrão; a tela `/login` só aplica marca quando há `?c=<slug>`.

#### Scenario: Slug desconhecido
- **WHEN** alguém chama `/api/auth/brand?slug=nao-existe`
- **THEN** recebe a marca padrão do ContentHub, sem revelar se o cliente existe

### Requirement: Admin › Clientes
O administrador da plataforma SHALL, por `GET /api/admin/organizations`, ver todas as organizações com usuários ativos, contas conectadas, projetos, última sincronização, convites pendentes, total de registros órfãos e a chave geral de publicação. `POST` cria o cliente (nome mín. 2, até 80) e já devolve o link de convite do dono; se o convite falhar, a organização MUST ser apagada. `GET /api/admin/organizations/[id]` traz usuários, convites e as 10 últimas auditorias `impersonacao.*`; `PUT` altera nome, marca e ativo (sem poder desativar a própria organização de origem; desativar não apaga dados). `POST/DELETE /api/admin/organizations/[id]/invites` criam (só com cliente ativo) e cancelam convites de qualquer tipo.

#### Scenario: Desativar a própria organização
- **WHEN** o administrador envia `active: false` para a organização de origem dele
- **THEN** a resposta é `400` "Essa é a sua própria organização: não dá para desativar."

### Requirement: Chaves por cliente ligadas só pelo administrador
As chaves `publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled` e `youtubeConnectEnabled` SHALL nascer desligadas e MUST ser alteradas só por `PUT /api/admin/organizations/[id]`, com auditoria específica de ligado/desligado para cada mudança. O detalhe mostra também a chave geral de cada uma (variáveis como `IG_COMMENT_REPLY_ENABLED`, `TRAFEGO_WRITE_ENABLED`, `AUTOMACOES_ENABLED`, `CRM_LEAD_ADS_ENABLED`, `TRACKING_ENABLED`, `CAPI_ENABLED`), pois a ação só vale com as duas ligadas.

#### Scenario: Ligar publicação
- **WHEN** o administrador envia `publishEnabled: true` para um cliente
- **THEN** o campo é salvo e o AuditLog recebe `cliente.publicacao_ligada`

### Requirement: Entrar como (impersonação)
`POST /api/admin/impersonate` (`admin`) SHALL reemitir o cookie com `imp=<organização>` e registrar `impersonacao.inicio` (ator, cliente, IP); a partir daí a organização efetiva da sessão é a do cliente, `impersonating=true` e `canManage=true`. O `imp` MUST valer só para usuário `platform_admin`. `DELETE` volta à organização de origem e registra `impersonacao.fim` quando havia impersonação.

#### Scenario: Cookie com imp de não administrador
- **WHEN** um cookie de dono traz `imp` de outra organização
- **THEN** o `imp` é ignorado e a sessão usa a organização do próprio usuário

### Requirement: Administrador inicial e auditoria
Na primeira tentativa de login de cada subida, o sistema SHALL criar o administrador a partir de `ADMIN_EMAIL`/`ADMIN_PASSWORD` (e `ADMIN_NAME`) na organização padrão de slug `vinculo-digital`, sem mexer na senha de usuário já existente a não ser com `ADMIN_RESET=1`; senha fraca nessa variável MUST dar `503`. Ações de acesso (login, convites, clientes, marca, senha, impersonação, chaves) SHALL ser gravadas em `AuditLog` com ação, ator, e-mail do ator, organização, alvo, IP e meta.

#### Scenario: Reset do administrador
- **WHEN** o servidor sobe com `ADMIN_RESET=1` e o e-mail já existe
- **THEN** a senha é redefinida, o papel vira `platform_admin`, `sessionVersion` sobe e grava-se `admin.reset_por_env`
