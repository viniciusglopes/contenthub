# Autenticação e sessão

## Purpose
Define como as pessoas entram no ContentHub (e-mail e senha), como a sessão é guardada e conferida, como o proxy barra pedidos sem login e como rotinas automáticas se autenticam por token de servidor. Cobre `src/lib/auth.ts`, `src/lib/session.ts`, `src/proxy.ts`, as rotas `/api/auth/login`, `/api/auth/logout`, `/api/me` e a página `/login`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Login por e-mail e senha
O sistema SHALL autenticar pessoas por e-mail e senha em `POST /api/auth/login`, respondendo com a mesma mensagem genérica ("E-mail ou senha incorretos.", status 401) para e-mail inexistente, senha errada, usuário desativado ou organização desativada (exceto administrador da plataforma). Quando o e-mail não existe, o sistema MUST conferir a senha contra um hash fictício para gastar o mesmo tempo de uma senha errada. Sem `AUTH_SECRET` com pelo menos 16 caracteres, o login MUST responder 503.

#### Scenario: Credenciais corretas
- **WHEN** um usuário ativo de organização ativa envia e-mail e senha corretos
- **THEN** o sistema grava `lastLoginAt`, registra a ação `login` na auditoria e devolve o cookie de sessão

#### Scenario: Organização desativada
- **WHEN** um dono ou membro de uma organização desativada envia a senha correta
- **THEN** o sistema responde 401 com "E-mail ou senha incorretos."

#### Scenario: Servidor sem AUTH_SECRET
- **WHEN** `AUTH_SECRET` está ausente ou tem menos de 16 caracteres
- **THEN** o login responde 503 dizendo que o acesso ainda não foi configurado

### Requirement: Freio de tentativas
O sistema SHALL limitar em memória as falhas de login a 8 por janela de 10 minutos, contadas separadamente por IP e por e-mail, respondendo 429 quando qualquer das duas chaves estourar. Um login bem-sucedido MUST limpar os contadores das duas chaves.

#### Scenario: Insistência na mesma conta trocando de IP
- **WHEN** a mesma conta acumula 8 falhas em 10 minutos, mesmo vindas de IPs diferentes
- **THEN** a próxima tentativa para esse e-mail responde 429 "Muitas tentativas. Espere 10 minutos e tente de novo."

### Requirement: Armazenamento e política de senha
O sistema SHALL guardar senhas com scrypt (formato `scrypt$N$r$p$sal$hash`, parâmetros gravados junto) e MUST exigir senha com pelo menos 10 e no máximo 200 caracteres, contendo letras e números.

#### Scenario: Senha fraca
- **WHEN** alguém define uma senha só com letras
- **THEN** o sistema recusa com "Use letras e números na senha."

#### Scenario: Hash em formato inválido
- **WHEN** o hash gravado não segue o formato scrypt esperado
- **THEN** a verificação de senha retorna falso sem lançar erro

### Requirement: Cookie de sessão assinado
O sistema SHALL emitir o cookie `ch_session` (httpOnly, sameSite lax, secure em produção, validade de 30 dias) contendo apenas id do usuário, versão da sessão, validade e, para administrador, a organização do "entrar como", assinado com HMAC-SHA256 usando `AUTH_SECRET`. Token com assinatura inválida, vencido, com partes extras ou ids fora do formato ObjectId MUST ser rejeitado.

#### Scenario: Cookie adulterado
- **WHEN** o conteúdo do cookie é alterado sem refazer a assinatura
- **THEN** o token é considerado inválido e o pedido fica sem sessão

### Requirement: Sessão conferida no banco a cada pedido
O sistema SHALL, a cada pedido autenticado, recarregar do banco o usuário e a organização, e MUST recusar a sessão quando o usuário não existe, está inativo, tem `sessionVersion` diferente da gravada no cookie, ou quando a organização não existe ou está inativa (salvo para administrador da plataforma). Papel e organização nunca vêm do navegador.

#### Scenario: Troca de senha derruba sessões antigas
- **WHEN** a versão de sessão do usuário é incrementada (troca de senha, link de nova senha aceito ou desativação)
- **THEN** cookies emitidos antes passam a receber 401

### Requirement: Proxy como primeira barreira
O proxy SHALL deixar passar sem login apenas os caminhos públicos (`/login`, `/privacidade`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/brand`, webhooks da Meta e os prefixos `/convite/`, `/api/auth/invite/`, `/api/r/`, `/api/captura/`, `/api/t/`, `/api/vendas/`); os demais MUST ter cookie de sessão com assinatura válida, `CRON_TOKEN` em caminho de rotina listado, ou `CONTENTHUB_BOT_TOKEN` em `/api/automacao/`. Sem isso, rotas `/api/` recebem 401 e páginas são redirecionadas para `/login?next=<caminho>`.

#### Scenario: Página sem login
- **WHEN** alguém sem cookie abre uma página interna
- **THEN** é redirecionado para `/login` com o caminho original em `next`

#### Scenario: API sem login
- **WHEN** alguém sem cookie chama uma rota `/api/` não pública
- **THEN** recebe 401 "Sessão expirada ou não autenticada. Entre de novo."

### Requirement: Tokens de rotina e de automação
O sistema SHALL aceitar `Authorization: Bearer` com `CRON_TOKEN` (mínimo 16 caracteres) nas rotas de rotina e com `CONTENTHUB_BOT_TOKEN` (mínimo 32 caracteres) nas rotas de automação, comparando em tempo constante; token configurado abaixo do mínimo MUST ser tratado como ausente.

#### Scenario: Token de rotina curto demais
- **WHEN** `CRON_TOKEN` tem menos de 16 caracteres
- **THEN** nenhuma chamada de rotina é aceita por token

### Requirement: Logout
O sistema SHALL encerrar a sessão em `POST /api/auth/logout` apagando o cookie `ch_session`.

#### Scenario: Sair
- **WHEN** a pessoa clica em sair
- **THEN** o cookie é zerado e os próximos pedidos ficam sem sessão

### Requirement: Minha conta
O sistema SHALL permitir, em `PUT /api/me`, que o usuário logado altere o próprio nome (mínimo 2 caracteres) e a senha; para trocar a senha MUST exigir a senha atual correta, incrementar `sessionVersion`, registrar `senha.trocada` e reemitir o cookie da sessão corrente (mantendo o "entrar como", se houver). `GET /api/me` SHALL devolver usuário, organização efetiva, marca, papel, `isAdmin`, `canManage`, `impersonating` e o estado das chaves de funcionalidades.

#### Scenario: Senha atual errada
- **WHEN** o usuário pede nova senha informando a senha atual errada
- **THEN** o sistema responde 400 no campo `currentPassword` e nada muda

### Requirement: Recuperação de senha sem e-mail
A tela de login SHALL oferecer "Esqueci a senha" apenas como orientação para pedir um link de nova senha a quem administra a conta; o sistema MUST NOT enviar e-mail de recuperação.

#### Scenario: Esqueci a senha
- **WHEN** a pessoa clica em "Esqueci a senha"
- **THEN** a tela explica que o administrador gera um link de nova senha (7 dias, uso único)
