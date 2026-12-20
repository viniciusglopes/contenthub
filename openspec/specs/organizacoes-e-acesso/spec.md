# Organizações e acesso

## Purpose
Controla quem entra no ContentHub e o que cada pessoa enxerga: login com e-mail e senha, sessão por cookie assinado, convites de uso único (sem cadastro aberto), organizações (clientes) com papéis, "entrar como" do administrador, marca por cliente, isolamento de dados por organização, chaves por cliente que só o administrador liga, auditoria, criptografia dos segredos, credenciais de API do cliente e chaves da casa.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c). Atualizado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Login com e-mail e senha
O sistema SHALL autenticar por `POST /api/auth/login` com e-mail e senha conferidos por scrypt, devolvendo a mesma mensagem genérica ("E-mail ou senha incorretos.", 401) para e-mail inexistente, senha errada, usuário desativado ou cliente desativado, e gastando o mesmo tempo de uma senha errada quando o e-mail não existe.

#### Scenario: Credenciais corretas
- **WHEN** um usuário ativo de organização ativa envia e-mail e senha corretos
- **THEN** a resposta é `{ ok: true }` com o cookie `ch_session` gravado
- **AND** `lastLoginAt` é atualizado e a ação `login` é registrada na auditoria com o IP

#### Scenario: Cliente desativado
- **WHEN** um dono ou membro de uma organização com `active: false` tenta entrar com a senha certa
- **THEN** a resposta é 401 "E-mail ou senha incorretos."
- **AND** o administrador da plataforma (`platform_admin`) continua conseguindo entrar mesmo com a própria organização desativada

#### Scenario: Servidor sem AUTH_SECRET
- **WHEN** `AUTH_SECRET` não existe ou tem menos de 16 caracteres
- **THEN** o login responde 503 "Acesso ainda não configurado no servidor (falta AUTH_SECRET)."

### Requirement: Freio de tentativas
O sistema MUST limitar as tentativas de login a 8 falhas por janela de 10 minutos, contadas separadamente por IP e por e-mail (memória do processo), e o mesmo freio por IP vale para a tela de convite.

#### Scenario: Muitas tentativas
- **WHEN** um IP ou um e-mail acumula 8 falhas em 10 minutos
- **THEN** o próximo pedido responde 429 "Muitas tentativas. Espere 10 minutos e tente de novo." sem conferir a senha

#### Scenario: Acerto zera o contador
- **WHEN** o login dá certo
- **THEN** as falhas daquele IP e daquele e-mail são apagadas

### Requirement: Regras de senha
O sistema MUST exigir senha com pelo menos 10 e no máximo 200 caracteres, contendo letras e números, gravando apenas o hash no formato `scrypt$N$r$p$<sal>$<hash>` (N=32768, r=8, p=1, chave de 64 bytes, sal de 16 bytes).

#### Scenario: Senha fraca
- **WHEN** alguém define senha só com letras ou com menos de 10 caracteres
- **THEN** a resposta é 400 com a mensagem do que falta, no campo da senha

### Requirement: Sessão por cookie assinado
O sistema SHALL manter a sessão no cookie `ch_session` (httpOnly, sameSite lax, secure em produção, 30 dias) assinado com HMAC-SHA256 por `AUTH_SECRET`, contendo só id do usuário, versão da sessão, validade e, para o administrador, a organização que ele está vendo; papel e organização MUST ser relidos do banco a cada pedido.

#### Scenario: Cookie de usuário desativado ou senha trocada
- **WHEN** o usuário foi desativado ou a `sessionVersion` dele mudou depois da emissão do cookie
- **THEN** qualquer rota protegida responde 401 "Sessão expirada ou não autenticada. Entre de novo."

#### Scenario: Proxy sem cookie válido
- **WHEN** alguém sem cookie válido pede uma página que não é pública
- **THEN** é redirecionado para `/login?next=<caminho>`; em `/api/*` recebe 401 em JSON
- **AND** ficam liberados sem cookie `/login`, `/privacidade`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/brand`, `/convite/*`, `/api/auth/invite/*` e os webhooks e coletores públicos listados no proxy

#### Scenario: Logout
- **WHEN** a pessoa chama `POST /api/auth/logout`
- **THEN** o cookie `ch_session` é apagado (maxAge 0)

### Requirement: Token de rotina (cron)
O sistema SHALL aceitar `Authorization: Bearer <CRON_TOKEN>` (comparação em tempo constante, token com 16+ caracteres) apenas nas rotas de acesso `org+cron` ou `cron`, e, sem cookie de sessão, o proxy MUST deixar passar só as listadas em `CRON_PATHS` (ver `operacao-e-rotinas`); no cron a rota percorre todas as organizações ativas.

#### Scenario: Token errado
- **WHEN** uma rotina chama `/api/instagram/sync` com token errado e sem cookie
- **THEN** a resposta é 401

#### Scenario: Rota só de cron
- **WHEN** um usuário logado chama uma rota marcada `cron` sem o token
- **THEN** a resposta é 401, pois login não entra nessas rotas

### Requirement: Administrador inicial pelas variáveis de ambiente
O sistema SHALL criar, na primeira tentativa de login de cada subida, o administrador da plataforma a partir de `ADMIN_EMAIL` e `ADMIN_PASSWORD` (na organização padrão de slug `vinculo-digital`) se ele ainda não existir, sem alterar a senha de um administrador existente, a não ser com `ADMIN_RESET=1`.

#### Scenario: Senha da variável fraca
- **WHEN** `ADMIN_PASSWORD` não atende às regras de senha
- **THEN** o login responde 503 "ADMIN_PASSWORD fraca: ..."

#### Scenario: Redefinição pela variável
- **WHEN** `ADMIN_RESET=1` e o usuário de `ADMIN_EMAIL` já existe
- **THEN** a senha é trocada, o papel volta a `platform_admin`, o usuário é reativado, a `sessionVersion` sobe 1 e a auditoria registra `admin.reset_por_env`

### Requirement: Papéis
O sistema SHALL ter três papéis: `platform_admin` (administrador da plataforma), `owner` (dono) e `member` (membro); rotas `owner` aceitam dono ou administrador e rotas `admin` só o administrador.

#### Scenario: Membro em rota de dono
- **WHEN** um membro chama uma rota de acesso `owner` (ex.: `GET /api/team`)
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

#### Scenario: Cliente em rota de administrador
- **WHEN** um dono ou membro chama uma rota de acesso `admin`
- **THEN** a resposta é 404 "Não encontrado." (não revela que a rota existe)

### Requirement: Convites de uso único
O sistema SHALL gerar convites dos tipos `owner`, `member` e `reset` (nova senha) com código aleatório de 32 bytes, guardando só o SHA-256 do código, válidos por 7 dias e de uso único; o link `<APP_URL>/convite/<código>` MUST aparecer apenas na resposta da criação.

#### Scenario: Dono convida membro
- **WHEN** o dono chama `POST /api/invites` com `kind: "member"`
- **THEN** a resposta 201 traz o convite e o link, para a organização da sessão, e a auditoria registra `convite.criado.member`

#### Scenario: Dono tenta convidar dono
- **WHEN** quem não é administrador pede `kind: "owner"`
- **THEN** a resposta é 403 "Só o administrador convida donos."

#### Scenario: E-mail já cadastrado
- **WHEN** o convite de dono ou membro informa um e-mail que já tem usuário
- **THEN** a resposta é 409 "Já existe um usuário com esse e-mail."

#### Scenario: Link de nova senha
- **WHEN** o dono pede `kind: "reset"` com `user` de alguém da própria organização
- **THEN** é gerado um link que, aceito, troca a senha desse usuário e sobe a `sessionVersion` (derruba as sessões antigas)
- **AND** usuário de outra organização ou administrador da plataforma (pedido por quem não é administrador) responde 404

### Requirement: Aceitar convite
O sistema MUST aceitar o convite em `POST /api/auth/invite/<código>` marcando-o como usado numa operação atômica antes de criar o usuário, de modo que dois cliques simultâneos não criem dois usuários, e já deixar a pessoa logada.

#### Scenario: Convite vencido, usado ou cancelado
- **WHEN** alguém abre ou aceita um convite já usado, vencido, cancelado, de organização inativa, ou de nova senha para usuário inativo
- **THEN** a resposta é 410 "Esse link não vale mais ..." e conta uma falha no freio por IP

#### Scenario: Aceite de membro
- **WHEN** a pessoa envia nome (2+ caracteres), e-mail (o do convite, se houver) e senha válida
- **THEN** o usuário é criado com papel `owner` ou `member` conforme o convite, na organização do convite
- **AND** o cookie de sessão é gravado e a auditoria registra `convite.aceito.<tipo>`

#### Scenario: Falha ao criar o usuário
- **WHEN** a criação do usuário falha depois de o convite ser marcado (ex.: e-mail duplicado)
- **THEN** o convite volta a pendente e a resposta é 409

### Requirement: Cancelar e listar convites
O sistema SHALL permitir ao dono listar a equipe com os convites pendentes (`GET /api/team`) e cancelar convite pendente da própria organização (`DELETE /api/invites/<id>`), e ao administrador fazer o mesmo para qualquer cliente em `/api/admin/organizations/<id>/invites`.

#### Scenario: Cancelamento
- **WHEN** o dono cancela um convite pendente
- **THEN** `revokedAt` é preenchido, o link para de valer na hora e a auditoria registra `convite.cancelado`

#### Scenario: Convite de outra organização
- **WHEN** o dono tenta cancelar um convite de outro cliente
- **THEN** a resposta é 404 "Convite não encontrado."

#### Scenario: Admin convida para cliente inativo
- **WHEN** o administrador gera convite para uma organização desativada
- **THEN** a resposta é 400 "Ative o cliente antes de convidar alguém."

### Requirement: Gestão da equipe
O sistema SHALL permitir ao dono ativar, desativar e trocar o papel (`owner`/`member`) de usuários da própria organização em `PUT /api/team/<id>`, MUST impedir que a organização fique sem dono ativo e MUST derrubar as sessões de quem é desativado.

#### Scenario: Desativar a si mesmo
- **WHEN** o dono tenta desativar o próprio acesso ou mudar o próprio papel
- **THEN** a resposta é 400 com a explicação

#### Scenario: Último dono
- **WHEN** a mudança deixaria a organização sem nenhum dono (ou administrador) ativo
- **THEN** a resposta é 400 "A conta precisa de pelo menos um dono ativo."

#### Scenario: Desativação
- **WHEN** um membro é desativado
- **THEN** a `sessionVersion` dele sobe 1, o cookie dele deixa de valer e a auditoria registra `usuario.alterado`

### Requirement: Minha conta
O sistema SHALL devolver em `GET /api/me` o usuário, a organização efetiva, a marca, `isAdmin`, `canManage`, `impersonating` e o estado das chaves de publicação e automações, e permitir em `PUT /api/me` mudar o nome (2 a 120 caracteres) e a senha, pedindo a senha atual só quando a senha muda.

#### Scenario: Troca de senha
- **WHEN** o usuário envia a senha atual correta e uma nova senha válida
- **THEN** a senha é trocada, a `sessionVersion` sobe 1 (derruba as outras sessões), um cookie novo é gravado nesta sessão e a auditoria registra `senha.trocada`

#### Scenario: Senha atual errada
- **WHEN** a senha atual não confere
- **THEN** a resposta é 400 "A senha atual não confere." no campo `currentPassword`

### Requirement: Organizações (Admin > Clientes)
O sistema SHALL permitir ao administrador listar todas as organizações com usuários ativos, contas conectadas, projetos ativos, última sincronização, convites pendentes e registros órfãos, e criar um cliente (nome de 2 a 80 caracteres, slug único gerado do nome) recebendo no mesmo passo o link de convite do dono.

#### Scenario: Criar cliente
- **WHEN** o administrador chama `POST /api/admin/organizations` com nome válido
- **THEN** a organização é criada, a auditoria registra `cliente.criado` e a resposta 201 traz o link de convite de dono

#### Scenario: E-mail do dono recusado
- **WHEN** a criação do convite do dono falha (ex.: e-mail inválido ou já usado)
- **THEN** a organização recém-criada é apagada e o erro é devolvido

#### Scenario: Desativar cliente
- **WHEN** o administrador envia `active: false` em `PUT /api/admin/organizations/<id>`
- **THEN** nada é apagado, mas ninguém do cliente consegue entrar ou usar a sessão; a auditoria registra `cliente.desativado`
- **AND** desativar a própria organização do administrador responde 400

### Requirement: Chaves por cliente ligadas pelo administrador
O sistema MUST manter desligadas por padrão, e só alteráveis pelo administrador em `PUT /api/admin/organizations/<id>`, as chaves por cliente `publishEnabled`, `commentReplyEnabled`, `adsWriteEnabled`, `automationsEnabled`, `leadAdsEnabled`, `trackingEnabled`, `capiEnabled`, `offersEnabled` e `youtubeConnectEnabled`, registrando na auditoria cada mudança (ligada/desligada).

#### Scenario: Ligar uma chave
- **WHEN** o administrador muda `automationsEnabled` de falso para verdadeiro
- **THEN** o valor é gravado e a auditoria registra `cliente.automacoes_ligadas`

#### Scenario: Ver o estado com a chave geral
- **WHEN** o administrador abre `GET /api/admin/organizations/<id>`
- **THEN** cada chave do cliente vem junto do estado da chave geral correspondente (ex.: `IG_COMMENT_REPLY_ENABLED`, `TRAFEGO_WRITE_ENABLED`, `AUTOMACOES_ENABLED`, `CRM_LEAD_ADS_ENABLED`, `TRACKING_ENABLED`, `CAPI_ENABLED`), além dos usuários, convites pendentes e dos 10 últimos registros de "entrar como"

### Requirement: Entrar como cliente
O sistema SHALL permitir ao administrador ver os dados de outra organização por `POST /api/admin/impersonate` (gravando a organização no cookie assinado) e voltar por `DELETE /api/admin/impersonate`, registrando `impersonacao.inicio` e `impersonacao.fim` com IP; a organização vista MUST ser aceita do cookie apenas quando o usuário é `platform_admin`.

#### Scenario: Início
- **WHEN** o administrador entra como um cliente existente
- **THEN** as rotas passam a usar essa organização como a efetiva e `GET /api/me` devolve `impersonating: true`

#### Scenario: Administrador sem entrar como
- **WHEN** o administrador usa rotas de dados sem ter entrado como ninguém
- **THEN** vê só a própria organização

### Requirement: Marca por cliente
O sistema SHALL guardar por organização nome exibido (até 40 caracteres), logo (https até 2000 caracteres ou imagem PNG, JPG, WEBP ou SVG embutida, até 200.000 caracteres) e cor `#rrggbb`, usando "ContentHub" e a cor `#eab308` quando vazios, e calcular as variáveis de cor legíveis no tema escuro.

#### Scenario: Tela de entrada com marca
- **WHEN** alguém abre `/login?c=<slug>`, que consulta `GET /api/auth/brand?slug=<slug>`
- **THEN** recebe a marca de um cliente ATIVO com esse slug; slug desconhecido ou de cliente inativo recebe a marca padrão

#### Scenario: Dono altera a marca
- **WHEN** o dono chama `PUT /api/organization` com cor fora do formato ou logo inválido
- **THEN** a resposta é 400 no campo `color` ou `logo`; com dados válidos, a marca é salva e a auditoria registra `marca.alterada`

### Requirement: Isolamento por organização
O sistema MUST decidir a organização de todo pedido no servidor, pela sessão, via `route()` em `src/lib/api.ts`, e os modelos de dado de cliente MUST recusar (TenantScopeError) consulta, alteração, exclusão ou aggregate sem filtro de igualdade por `organization`, além de impedir mover registro de organização.

#### Scenario: Id de outro cliente
- **WHEN** o dono de um cliente usa ids de outro cliente na rota, na query ou no corpo
- **THEN** a resposta é 404 (igual a "não existe"), sem dado do outro cliente e sem alteração no banco dele

#### Scenario: Id malformado
- **WHEN** um id não tem 24 caracteres hexadecimais
- **THEN** a resposta é 404

#### Scenario: Rota nova sem prova
- **WHEN** surge uma rota em `src/app/api` que não nasce de `route()` ou não tem caso em `tests/isolation.test.ts`
- **THEN** o teste de inventário falha

### Requirement: Auditoria de acesso
O sistema SHALL registrar em `AuditLog` (ação, autor, e-mail do autor, organização, alvo, IP, meta, data) o login, convites criados, aceitos e cancelados, criação e alteração de cliente, chaves por cliente, troca de senha, marca, mudanças de usuário, "entrar como" e mudanças nas chaves da casa.

#### Scenario: Ação registrada
- **WHEN** o administrador liga a publicação de um cliente
- **THEN** é gravado um registro `cliente.publicacao_ligada` com o autor, a organização e o IP

### Requirement: Criptografia dos segredos
O sistema MUST gravar tokens e chaves em AES-256-GCM no formato `enc:v1:<iv>:<tag>:<dados>` com a chave de `CONTENTHUB_ENC_KEY` (64 hex, base64 de 32 bytes ou frase convertida por SHA-256), criptografando os campos cujo nome indica segredo (token, secret, apikey, api_key, password, senha ou terminado em key) e nunca devolvendo esses campos à tela, só o indicador de preenchido.

#### Scenario: Sem chave configurada
- **WHEN** `CONTENTHUB_ENC_KEY` falta ou tem menos de 16 caracteres e alguém tenta gravar um segredo
- **THEN** a resposta é 503 explicando que sem ela o sistema não guarda segredos

#### Scenario: Valor legado
- **WHEN** um segredo antigo está gravado em texto puro
- **THEN** a leitura o devolve como está

### Requirement: Credenciais de API do cliente
O sistema SHALL manter em `/api/api-credentials` uma credencial por serviço por organização (serviço com 2 a 40 caracteres `[a-z0-9_-]`), com os segredos criptografados; campo em branco ao salvar MUST manter o valor já gravado.

#### Scenario: Salvar sem serviço
- **WHEN** o pedido não traz serviço válido ou rótulo
- **THEN** a resposta é 400 "Escolha o serviço antes de salvar."

#### Scenario: Chave de IA do Hub protegida
- **WHEN** um membro tenta alterar ou apagar uma chave de IA que tem finalidades definidas no Hub de IA
- **THEN** a resposta é 403 "Só o dono da conta altera chaves de IA."

### Requirement: Chaves da casa (integrações do administrador)
O sistema SHALL permitir só ao administrador, em `/api/admin/integracoes`, salvar, testar e apagar a chave da casa do YouTube Data API e salvar e apagar a do Pexels, e em `/api/admin/integracoes/google` salvar, testar e apagar o cliente OAuth do Google; as chaves MUST ser gravadas criptografadas e nunca devolvidas, só `hasKey`, `active` e o último teste.

#### Scenario: Chave do YouTube incompleta
- **WHEN** a chave enviada não tem de 30 a 60 caracteres `[A-Za-z0-9_-]`
- **THEN** a resposta é 400 no campo `apiKey`

#### Scenario: Testar sem chave
- **WHEN** o administrador pede `testar_youtube` sem chave cadastrada
- **THEN** a resposta é 400 "Cadastre a chave primeiro."

#### Scenario: Ação desconhecida
- **WHEN** `acao` não é uma das previstas
- **THEN** a resposta é 400 "Ação desconhecida."
