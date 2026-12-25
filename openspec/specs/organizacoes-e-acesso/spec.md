# Organizações, acesso e white label

## Purpose
Descreve como as pessoas entram no ContentHub (login, sessão, logout, convites e nova senha), os papéis (administrador da plataforma, dono, membro), o "entrar como" do administrador, o isolamento de dados por organização, a marca white label, a equipe, a auditoria e a tela Admin › Clientes com as chaves de liga/desliga por organização.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Toda rota de API declara o nível de acesso
O sistema SHALL criar toda rota de `/api` por `route(acesso, handler)` (`src/lib/api.ts`), com um dos níveis `public`, `org`, `owner`, `admin`, `org+cron` ou `cron`, e SHALL decidir a organização do pedido sempre no servidor, a partir da sessão.

#### Scenario: Rota de organização sem sessão
- **WHEN** um pedido sem cookie de sessão válido chega a uma rota `org`, `owner` ou `admin`
- **THEN** a resposta é 401 com a mensagem "Sessão expirada ou não autenticada. Entre de novo."

#### Scenario: Rota de administrador pedida por quem não é administrador
- **WHEN** um usuário logado que não é `platform_admin` chama uma rota `admin`
- **THEN** a resposta é 404 "Não encontrado." (a rota não revela que existe)

#### Scenario: Rota de dono pedida por membro
- **WHEN** um usuário com papel `member` chama uma rota `owner`
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

#### Scenario: Rota só de rotina
- **WHEN** uma rota `cron` é chamada sem o cabeçalho `Authorization: Bearer` com o valor de `CRON_TOKEN`
- **THEN** a resposta é 401, mesmo que haja uma sessão de login válida

#### Scenario: Rota org+cron chamada pela rotina
- **WHEN** uma rota `org+cron` é chamada sem sessão mas com o token de rotina correto
- **THEN** o pedido é aceito e o contexto percorre todas as organizações ativas

#### Scenario: Id malformado
- **WHEN** um id de rota ou de corpo não tem 24 caracteres hexadecimais
- **THEN** a resposta é 404, igual a "não existe"

### Requirement: Isolamento obrigatório por organização nos modelos
O sistema MUST recusar qualquer consulta, alteração, exclusão ou agregação em modelo com o `tenantPlugin` (`src/lib/tenant.ts`) que não filtre `organization` por igualdade, e MUST impedir que um registro mude ou perca a organização por update.

#### Scenario: Consulta esquecendo a organização
- **WHEN** o código executa `find`, `updateOne`, `deleteMany` (ou outra operação da lista) sem `organization` no filtro, ou com operador como `$in`/`$ne`
- **THEN** a operação falha com `TenantScopeError` em vez de devolver dados de outros clientes

#### Scenario: Agregação sem $match de organização
- **WHEN** uma agregação não começa com `$match` contendo `organization` por igualdade
- **THEN** a operação falha com `TenantScopeError`

#### Scenario: Tentativa de mover registro de organização
- **WHEN** um update traz `organization` diferente da do filtro (em `$set`, `$setOnInsert` ou no corpo) ou tenta `$unset` dela
- **THEN** a operação falha com `TenantScopeError`

#### Scenario: Exceção explícita
- **WHEN** a consulta usa `.setOptions({ crossOrg: true })` (uso restrito às contagens do administrador e à migração)
- **THEN** o filtro de organização não é exigido

### Requirement: Login por e-mail e senha com freio de tentativas
O sistema SHALL autenticar em `POST /api/auth/login` com e-mail e senha (hash scrypt), SHALL responder a mesma mensagem genérica para e-mail inexistente, senha errada, usuário desativado ou cliente desativado, e SHALL bloquear após 8 falhas em 10 minutos por IP e também por e-mail.

#### Scenario: Servidor sem segredo de sessão
- **WHEN** `AUTH_SECRET` não está configurado com pelo menos 16 caracteres
- **THEN** o login responde 503 informando que o acesso ainda não foi configurado

#### Scenario: Credenciais erradas
- **WHEN** o e-mail não existe, a senha não confere, o usuário está inativo ou a organização está inativa (e o usuário não é administrador da plataforma)
- **THEN** a resposta é 401 "E-mail ou senha incorretos." e a falha é contada para o IP e para o e-mail

#### Scenario: Excesso de tentativas
- **WHEN** o IP ou o e-mail já acumulou 8 falhas na janela de 10 minutos
- **THEN** a resposta é 429 "Muitas tentativas. Espere 10 minutos e tente de novo."

#### Scenario: Login aceito
- **WHEN** as credenciais conferem
- **THEN** as falhas são zeradas, `lastLoginAt` é gravado, a ação `login` vai para o AuditLog e o cookie `ch_session` é emitido

### Requirement: Sessão assinada e conferida no banco a cada pedido
O sistema SHALL usar um cookie `ch_session` httpOnly, sameSite lax, válido por 30 dias, assinado com HMAC (`AUTH_SECRET`), contendo só o id do usuário, a versão da sessão e, opcionalmente, a organização do "entrar como"; papel e organização MUST ser lidos do banco em cada pedido (`src/lib/session.ts`).

#### Scenario: Senha trocada ou usuário desativado
- **WHEN** a `sessionVersion` do usuário no banco difere da gravada no cookie
- **THEN** a sessão é recusada (cookies antigos param de valer)

#### Scenario: Cliente desativado
- **WHEN** a organização do usuário está inativa e o usuário não é `platform_admin`
- **THEN** a sessão é recusada

#### Scenario: Proxy como primeira barreira
- **WHEN** um pedido chega a uma página ou rota fora das listas públicas do `src/proxy.ts` sem cookie com assinatura e validade corretas
- **THEN** rotas `/api/` recebem 401 e páginas são redirecionadas para `/login?next=<caminho>`, exceto as rotas de rotina listadas em `CRON_PATHS` com o token de rotina

#### Scenario: Logout
- **WHEN** alguém chama `POST /api/auth/logout`
- **THEN** o cookie de sessão é apagado (rota pública)

### Requirement: Papéis e permissão de gerir
O sistema SHALL ter os papéis `platform_admin`, `owner` e `member` (`src/models/User.ts`), e SHALL considerar que pode gerir equipe, marca e aprovações (`canManage`) quem é administrador da plataforma ou dono.

#### Scenario: Membro
- **WHEN** um membro usa o sistema
- **THEN** ele acessa as rotas `org`, mas não as rotas `owner` (equipe, convites, marca)

#### Scenario: Administrador inicial pelas variáveis de ambiente
- **WHEN** acontece a primeira tentativa de login de cada subida e `ADMIN_EMAIL` e `ADMIN_PASSWORD` estão definidas
- **THEN** o administrador da plataforma é criado na organização padrão se não existir; se já existir, a senha só é redefinida com `ADMIN_RESET=1`; senha fraca em `ADMIN_PASSWORD` gera erro 503

### Requirement: Convites de uso único
O sistema SHALL gerar convites (`owner`, `member` ou `reset` de senha) com código aleatório de 256 bits, válidos por 7 dias, guardando no banco só o hash SHA-256, e SHALL mostrar o link apenas na resposta da criação (`src/lib/invites.ts`, `POST /api/invites`).

#### Scenario: Dono convida membro
- **WHEN** um dono chama `POST /api/invites` com `kind=member`
- **THEN** o convite é criado para a organização da sessão e a resposta traz o link `<APP_URL ou origem>/convite/<código>`

#### Scenario: Dono tenta convidar outro dono
- **WHEN** quem não é administrador pede `kind=owner`
- **THEN** a resposta é 403 "Só o administrador convida donos."

#### Scenario: E-mail já cadastrado
- **WHEN** o convite (que não seja de nova senha) traz um e-mail que já tem usuário
- **THEN** a resposta é 409 "Já existe um usuário com esse e-mail."

#### Scenario: Link de nova senha para administrador
- **WHEN** um dono que não é administrador pede `kind=reset` para um usuário `platform_admin`
- **THEN** a resposta é 404 "Usuário"

#### Scenario: Cancelar convite
- **WHEN** um dono chama `DELETE /api/invites/[id]` para um convite pendente da própria organização
- **THEN** o convite recebe `revokedAt`, o link para de valer e a ação `convite.cancelado` vai para o AuditLog

### Requirement: Aceite do convite atômico e com freio
O sistema SHALL aceitar o convite em `/api/auth/invite/[token]` só se estiver pendente e a organização ativa, MUST marcar o convite como usado numa operação atômica antes de criar o usuário, e SHALL frear por IP (8 falhas em 10 minutos).

#### Scenario: Convite usado, vencido, cancelado ou de cliente inativo
- **WHEN** alguém abre ou envia um convite que não está pendente, ou cuja organização está inativa
- **THEN** a resposta é 410 com "Esse link não vale mais..." e a falha é contada para o IP

#### Scenario: Dois cliques ao mesmo tempo
- **WHEN** duas aceitações do mesmo convite chegam juntas
- **THEN** só uma consegue marcar `usedAt`; a outra recebe 410

#### Scenario: Aceite de convite de pessoa
- **WHEN** o convite `owner` ou `member` é aceito com nome (mínimo 2 caracteres), e-mail válido e senha boa (mínimo 10 caracteres, máximo 200, com letras e números)
- **THEN** o usuário é criado com o papel do convite na organização do convite e já sai logado

#### Scenario: Aceite de nova senha
- **WHEN** um convite `reset` é aceito
- **THEN** a senha do usuário é trocada, a `sessionVersion` sobe (derruba outras sessões) e ele sai logado

#### Scenario: Falha ao criar o usuário
- **WHEN** a criação do usuário falha depois do convite marcado
- **THEN** o convite volta a ficar sem `usedAt`

### Requirement: Minha conta
O sistema SHALL permitir em `PUT /api/me` trocar o nome (mínimo 2 caracteres) e a senha, e MUST exigir a senha atual somente quando houver senha nova.

#### Scenario: Troca de senha
- **WHEN** o usuário envia `newPassword` com a `currentPassword` correta
- **THEN** a senha é trocada, a `sessionVersion` sobe, a ação `senha.trocada` vai para o AuditLog e um novo cookie é emitido (mantendo o "entrar como" se houver)

#### Scenario: Senha atual errada
- **WHEN** a senha atual não confere
- **THEN** a resposta é 400 "A senha atual não confere."

#### Scenario: Quem sou eu
- **WHEN** um usuário logado chama `GET /api/me`
- **THEN** recebe usuário, organização efetiva, marca, `isAdmin`, `canManage`, `impersonating` e o estado das chaves de publicação e automações

### Requirement: Entrar como (impersonação)
O sistema SHALL permitir somente ao administrador da plataforma ver os dados de outra organização por `POST /api/admin/impersonate`, gravando a organização no cookie assinado, e SHALL registrar início e fim no AuditLog com ator, cliente e IP.

#### Scenario: Início
- **WHEN** o administrador envia `{ organization }` de um cliente existente
- **THEN** o cookie passa a carregar `imp`, a organização efetiva da sessão vira a do cliente e a ação `impersonacao.inicio` é registrada

#### Scenario: Cookie com imp de quem não é administrador
- **WHEN** a sessão traz `imp` mas o usuário não é `platform_admin`
- **THEN** o `imp` é ignorado e vale a organização do próprio usuário

#### Scenario: Fim
- **WHEN** o administrador chama `DELETE /api/admin/impersonate`
- **THEN** o cookie volta sem `imp` e, se estava vendo outro cliente, `impersonacao.fim` é registrada

### Requirement: Equipe da organização
O sistema SHALL listar em `GET /api/team` os usuários e convites pendentes da organização da sessão, e SHALL permitir ao dono ativar, desativar e mudar papel (`owner`/`member`) em `PUT /api/team/[id]`, e MUST manter sempre pelo menos um dono ativo.

#### Scenario: Desativar a si mesmo
- **WHEN** o dono tenta desativar o próprio acesso ou mudar o próprio papel
- **THEN** a resposta é 400

#### Scenario: Último dono
- **WHEN** a alteração deixaria a organização sem outro `owner` ou `platform_admin` ativo
- **THEN** a resposta é 400 "A conta precisa de pelo menos um dono ativo."

#### Scenario: Desativar alguém
- **WHEN** um usuário é desativado
- **THEN** a `sessionVersion` dele sobe (as sessões caem) e `usuario.alterado` vai para o AuditLog

#### Scenario: Administrador na equipe
- **WHEN** um dono que não é administrador tenta alterar um `platform_admin`
- **THEN** a resposta é 404; o papel de `platform_admin` nunca é trocado por esta rota

### Requirement: Marca white label
O sistema SHALL guardar por organização nome exibido (até 40 caracteres), logo (https até 2000 caracteres ou imagem PNG/JPEG/WEBP/SVG embutida até ~150 KB) e cor `#rrggbb`, e SHALL usar "ContentHub" e a cor `#eab308` quando vazios (`src/lib/brand.ts`).

#### Scenario: Tela de entrada com marca do cliente
- **WHEN** alguém abre `/login?c=<slug>` e a tela chama `GET /api/auth/brand?slug=`
- **THEN** recebe nome exibido, logo e cor apenas se o slug for de cliente ATIVO; slug desconhecido devolve a marca padrão (não revela quem é cliente)

#### Scenario: Dono altera a marca
- **WHEN** um dono envia `PUT /api/organization` com cor ou logo inválidos
- **THEN** a resposta é 400 no campo correspondente; com dados válidos grava e registra `marca.alterada`

#### Scenario: Cor de texto legível
- **WHEN** a cor do cliente é escura
- **THEN** as variáveis de tema clareiam a cor de texto até ficar legível e o texto sobre o botão vira preto ou branco conforme a luminância

### Requirement: Admin › Clientes
O sistema SHALL permitir só ao administrador listar organizações (com usuários ativos, contas conectadas, projetos ativos, última sincronização, convites pendentes e contagem de registros sem organização), criar cliente já com o link de convite do dono, editar nome, marca e ativo, e gerar ou cancelar convites de um cliente (`/api/admin/organizations`).

#### Scenario: Criar cliente
- **WHEN** o administrador envia `POST /api/admin/organizations` com nome (mínimo 2 caracteres)
- **THEN** a organização é criada com slug único, `cliente.criado` é registrado e a resposta traz o link do convite de dono

#### Scenario: E-mail do dono recusado na criação
- **WHEN** o convite do dono falha (ex.: e-mail inválido ou já cadastrado)
- **THEN** a organização recém-criada é removida e o erro é devolvido (o cliente não fica pela metade)

#### Scenario: Desativar cliente
- **WHEN** o administrador grava `active: false`
- **THEN** nada é apagado, só o acesso dos usuários do cliente é bloqueado; a ação `cliente.desativado` é registrada

#### Scenario: Desativar a própria organização
- **WHEN** o administrador tenta desativar a organização de origem dele
- **THEN** a resposta é 400

#### Scenario: Convite para cliente inativo
- **WHEN** o administrador gera convite em `POST /api/admin/organizations/[id]/invites` para um cliente inativo
- **THEN** a resposta é 400 "Ative o cliente antes de convidar alguém."

### Requirement: Chaves de recurso por organização
O sistema SHALL manter desligadas por padrão as chaves por organização `publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled` e `youtubeConnectEnabled`, e SHALL permitir alterá-las somente pelo administrador em `PUT /api/admin/organizations/[id]`, registrando cada mudança no AuditLog.

#### Scenario: Ligar a publicação de um cliente
- **WHEN** o administrador muda `publishEnabled` de um cliente
- **THEN** a mudança é gravada e `cliente.publicacao_ligada` ou `cliente.publicacao_desligada` é registrada

#### Scenario: Chave geral junto
- **WHEN** o administrador abre o detalhe de um cliente
- **THEN** cada chave aparece ao lado do estado da chave geral correspondente por variável de ambiente (ex.: `IG_PUBLISH_ENABLED`, `IG_COMMENT_REPLY_ENABLED`, `TRAFEGO_WRITE_ENABLED`, `AUTOMACOES_ENABLED`, `CRM_LEAD_ADS_ENABLED`, `TRACKING_ENABLED`, `CAPI_ENABLED`)

### Requirement: Chaves da casa só para o administrador
O sistema SHALL permitir só ao administrador cadastrar, testar e apagar as chaves da casa do YouTube Data API e do Pexels (`/api/admin/integracoes`), guardando-as criptografadas e MUST nunca devolver a chave, só se existe e o resultado do último teste.

#### Scenario: Chave do YouTube incompleta
- **WHEN** a chave enviada não tem de 30 a 60 caracteres alfanuméricos, `_` ou `-`
- **THEN** a resposta é 400 pedindo para copiar de novo

#### Scenario: Consulta do estado
- **WHEN** o administrador chama `GET /api/admin/integracoes`
- **THEN** recebe apenas `hasKey`, `active` e o último teste de cada serviço

### Requirement: Auditoria do que mexe em acesso
O sistema SHALL gravar no `AuditLog` ação, ator, e-mail do ator, organização, alvo, IP e dados extras para login, convites criados/aceitos/cancelados, impersonação, mudanças de cliente, marca, senha, equipe e chaves.

#### Scenario: Últimos "entrar como" de um cliente
- **WHEN** o administrador abre `GET /api/admin/organizations/[id]`
- **THEN** recebe as 10 últimas ações `impersonacao.*` daquele cliente com e-mail do ator e data
