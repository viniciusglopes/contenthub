# Convites e equipe

## Purpose
Define como pessoas ganham acesso ao ContentHub (não há cadastro aberto): links de convite de uso único para dono e membro, links de nova senha, a tela `/convite/<código>` e a gestão da equipe pelo dono. Cobre `src/lib/invites.ts`, `src/models/Invite.ts`, as rotas `/api/invites`, `/api/team`, `/api/auth/invite/[token]` e `/api/admin/organizations/[id]/invites`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Sem cadastro aberto
O sistema SHALL criar usuários apenas pela aceitação de um convite (ou pelo administrador inicial via env); MUST NOT existir rota pública de cadastro livre.

#### Scenario: Pessoa sem convite
- **WHEN** alguém sem convite tenta obter acesso
- **THEN** não há caminho para criar conta

### Requirement: Link de convite de uso único
O sistema SHALL gerar convites dos tipos `owner`, `member` e `reset` com código aleatório de 32 bytes, válido por 7 dias, guardando no banco apenas o SHA-256 do código; o link `/convite/<código>` MUST aparecer só na resposta da criação, montado com `APP_URL` (ou a origem do pedido). Convite com e-mail preenchido MUST recusar e-mail inválido e e-mail de usuário já existente (409).

#### Scenario: Convite criado
- **WHEN** um dono gera convite de membro
- **THEN** recebe o link uma única vez e o banco guarda só o hash, com ação `convite.criado.member` na auditoria

### Requirement: Quem pode convidar
Em `POST /api/invites` (acesso de dono) o sistema SHALL permitir ao dono convidar membros e gerar link de nova senha para usuários da própria organização; convite de tipo `owner` MUST exigir administrador da plataforma, e link de nova senha para um administrador MUST ser negado (404) a quem não é administrador. O administrador SHALL também gerar convites para qualquer cliente ativo em Admin › Clientes sem "entrar como"; cliente inativo MUST ser recusado.

#### Scenario: Dono tenta convidar outro dono
- **WHEN** um dono pede convite de tipo `owner`
- **THEN** recebe 403 "Só o administrador convida donos."

#### Scenario: Convite para cliente inativo
- **WHEN** o administrador tenta convidar para um cliente desativado
- **THEN** recebe 400 "Ative o cliente antes de convidar alguém."

### Requirement: Estado e cancelamento do convite
O sistema SHALL calcular o estado do convite como `usado`, `cancelado`, `vencido` ou `pendente`, e permitir cancelar convites pendentes da própria organização (dono) ou de um cliente (administrador), o que MUST invalidar o link imediatamente e registrar `convite.cancelado`.

#### Scenario: Link cancelado
- **WHEN** alguém abre um link já cancelado, usado ou vencido
- **THEN** recebe 410 "Esse link não vale mais..."

### Requirement: Aceitar convite
A tela pública `/convite/<código>` SHALL mostrar organização, tipo, nome e e-mail do convite com a marca do cliente, e ao aceitar MUST validar a senha pela política, exigir nome (mínimo 2 caracteres) e e-mail válido e livre nos tipos `owner`/`member`, criar o usuário com o papel do convite na organização do convite e já abrir a sessão. O convite MUST ser marcado como usado numa operação atômica antes de criar o usuário; se a criação falhar, o convite volta a pendente. Convite de organização inativa MUST ser recusado como link inválido.

#### Scenario: Dois cliques ao mesmo tempo
- **WHEN** o mesmo link é enviado duas vezes simultaneamente
- **THEN** só um pedido cria o usuário; o outro recebe 410

#### Scenario: Convite aceito
- **WHEN** a pessoa define nome, e-mail e senha válidos
- **THEN** o usuário é criado, a ação `convite.aceito.<tipo>` é auditada e o cookie de sessão é emitido

### Requirement: Link de nova senha
O convite de tipo `reset` SHALL apontar para um usuário ativo da organização e, ao ser aceito, MUST trocar a senha desse usuário e incrementar `sessionVersion`, derrubando sessões antigas. O sistema MUST NOT enviar o link por e-mail; quem administra repassa o link.

#### Scenario: Usuário desativado
- **WHEN** o link de nova senha é aberto para um usuário desativado
- **THEN** o link é tratado como inválido (410)

### Requirement: Freio no link de convite
As rotas públicas `/api/auth/invite/[token]` SHALL aplicar freio por IP (8 falhas em 10 minutos, resposta 429), contando como falha a leitura de link inválido e a aceitação com link inválido (410).

#### Scenario: Adivinhação de códigos
- **WHEN** um IP tenta vários códigos inválidos em sequência
- **THEN** após 8 falhas em 10 minutos passa a receber 429

### Requirement: Equipe da organização
O dono SHALL ver em `GET /api/team` os usuários da organização da sessão e os convites pendentes, e alterar em `PUT /api/team/[id]` o estado ativo e o papel (`owner` ou `member`) de usuários da própria organização. Desativar MUST incrementar `sessionVersion`. O dono MUST NOT desativar a si mesmo nem mudar o próprio papel, MUST NOT alterar o papel de administrador e MUST NOT ver administrador da plataforma (404) se não for administrador. A organização MUST manter ao menos um dono (ou administrador) ativo.

#### Scenario: Último dono vira membro
- **WHEN** o único dono ativo seria rebaixado ou desativado
- **THEN** o sistema recusa com "A conta precisa de pelo menos um dono ativo."

#### Scenario: Usuário de outra organização
- **WHEN** o dono tenta alterar um usuário de outro cliente
- **THEN** recebe 404
