# Instagram: contas e conexão

## Purpose
Descreve como uma organização conecta contas profissionais do Instagram a um projeto, seja colando um token (login do Instagram ou login unificado do Facebook/Portfólio Empresarial) seja pelo botão "Conectar com o Instagram" (OAuth), e como o token é guardado, testado, renovado e desconectado. Código principal: `src/lib/instagram/accounts.ts`, `src/lib/instagram/oauth.ts`, `src/lib/instagram/token.ts`, `src/models/SocialAccount.ts`, rotas `src/app/api/instagram/connect`, `oauth/start`, `oauth/callback`, `accounts/[id]/test` e `accounts/[id]/renew`, e a tela `src/components/instagram/InstagramAccounts.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Conexão por token colado restrita à organização
O sistema MUST validar que o projeto (e, quando informada, a conta) pertence à organização da sessão antes de conectar um token em `POST /api/instagram/connect`, e MUST recusar token com menos de 20 caracteres com erro 400 no campo `token`.

#### Scenario: Projeto de outra organização
- **WHEN** a pessoa envia um `project` que não pertence à organização da sessão
- **THEN** a conexão é recusada e nada é gravado

#### Scenario: Token curto demais
- **WHEN** o token colado, depois de tirar espaços e o prefixo "Bearer", tem menos de 20 caracteres
- **THEN** a rota responde 400 pedindo para colar o token inteiro, com o campo `token`

### Requirement: Somente contas profissionais
O sistema MUST recusar a conexão quando o Instagram informar um tipo de conta que não seja `BUSINESS`, `MEDIA_CREATOR` ou `CREATOR`; quando a Meta não informar o tipo, a conexão SHALL seguir.

#### Scenario: Conta pessoal
- **WHEN** o perfil devolvido pela Meta tem `accountType` pessoal
- **THEN** a conexão falha com o erro de conta não profissional

#### Scenario: Tipo não informado
- **WHEN** a Meta não devolve o tipo da conta
- **THEN** a conta é conectada normalmente

### Requirement: Token do login unificado com escolha de conta
Para token de login unificado (detectado como `facebook_login`), o sistema SHALL listar as contas do Instagram enxergadas pelo token e, havendo mais de uma sem `igUserId` escolhido, MUST responder 200 com a lista `choose` (sem token) em vez de conectar.

#### Scenario: Várias contas visíveis
- **WHEN** o token EAA enxerga duas ou mais contas do Instagram e o pedido não traz `igUserId`
- **THEN** a resposta é 200 com `choose` e nenhuma conta é gravada

#### Scenario: Nenhuma conta visível
- **WHEN** o token não enxerga nenhuma conta do Instagram
- **THEN** a rota responde 400 orientando a atribuir a Página e a conta ao usuário do sistema no Portfólio Empresarial

#### Scenario: Conta escolhida que o token não enxerga
- **WHEN** o `igUserId` enviado não está entre as contas do token
- **THEN** a rota responde 400 no campo `igUserId`

### Requirement: Token guardado cifrado e nunca devolvido
O sistema MUST guardar o token da conta cifrado em `credentials.accessToken` e MUST devolver à tela apenas a visão pública da conta (`publicAccount`), que não contém o valor do token.

#### Scenario: Resposta da conexão
- **WHEN** uma conta é conectada com sucesso
- **THEN** a resposta 201 traz usuário, tipo de conta, seguidores, validade do token e ação sugerida, mas não o token

### Requirement: Mesma conta no mesmo projeto não duplica
Ao conectar, o sistema SHALL atualizar a conta existente com o mesmo id do Instagram no mesmo projeto e organização em vez de criar outra.

#### Scenario: Reconectar a mesma conta
- **WHEN** a organização cola um token novo de uma conta já conectada naquele projeto
- **THEN** o documento existente é atualizado (token, validade, perfil) e fica ativo

### Requirement: Validade e troca do token do login do Instagram
Para token do login do Instagram, o sistema SHALL tentar trocá-lo por um de longa duração quando `IG_APP_SECRET` estiver definido; se a Meta recusar a troca, MUST guardar o token colado com validade presumida de 60 dias marcada como estimada.

#### Scenario: Troca recusada
- **WHEN** a troca por token longo é recusada pela Meta (token já é longo)
- **THEN** o token colado é guardado com `tokenExpiresAt` em 60 dias e `tokenExpiryEstimated` verdadeiro

#### Scenario: Erro de rede na troca
- **WHEN** a troca falha por rede ou instabilidade temporária
- **THEN** a conexão falha com erro e nada é gravado

### Requirement: Ação sugerida sobre o token
O sistema SHALL calcular a ação do token como `ok`, `renovar`, `aguardar_24h`, `vencido`, `sem_token` ou `nao_expira`, pedindo renovação quando faltarem 15 dias ou menos (ou a validade for estimada) e só depois de 24 horas de idade; token do login unificado sem validade MUST ser tratado como `nao_expira`.

#### Scenario: Perto de vencer
- **WHEN** um token do login do Instagram com mais de 24h de idade tem 10 dias de validade restante
- **THEN** a ação é `renovar`

#### Scenario: Login unificado sem validade
- **WHEN** a conta é `facebook_login` e não tem `tokenExpiresAt`
- **THEN** a ação é `nao_expira`

### Requirement: Renovação manual e teste da conta
`POST /api/instagram/accounts/[id]/renew` MUST recusar com 409 a renovação de token com menos de 24 horas e SHALL não fazer nada para contas de login unificado; `POST /api/instagram/accounts/[id]/test` SHALL reler o perfil na Meta e atualizar usuário, tipo, seguidores e foto. Ambas só operam em contas da organização da sessão.

#### Scenario: Renovar cedo demais
- **WHEN** a pessoa pede renovação de um token obtido há menos de 24 horas
- **THEN** a rota responde 409 explicando que a Meta só renova após 24 horas

#### Scenario: Conta de outro cliente
- **WHEN** o id informado não é de uma conta da organização
- **THEN** a rota responde 404

### Requirement: Login pelo Instagram (OAuth) atrás de chave
O botão "Conectar com o Instagram" SHALL funcionar só com `IG_OAUTH_ENABLED=true`, `IG_APP_ID`, `IG_APP_SECRET` e um endereço de retorno (`IG_OAUTH_REDIRECT_URI` ou `APP_URL`); o `state` MUST ser assinado com organização, usuário, projeto e um nonce guardado em cookie `httpOnly` válido por 10 minutos, e o retorno MUST recusar `state` vencido, de outro usuário, de outra organização ou de outro navegador.

#### Scenario: OAuth desligado
- **WHEN** `IG_OAUTH_ENABLED` não é `true`
- **THEN** o início responde 403 e o retorno redireciona para a tela do Instagram com `ig_erro`

#### Scenario: State de outro navegador
- **WHEN** o retorno chega sem o cookie com o mesmo nonce do `state`
- **THEN** a conexão é recusada e a tela mostra o pedido para clicar em Conectar de novo

#### Scenario: Pessoa cancela
- **WHEN** o Instagram volta com `error_reason=user_denied`
- **THEN** a tela recebe a mensagem de que nada foi conectado

#### Scenario: Escopos padrão
- **WHEN** `IG_OAUTH_SCOPES` não está definido
- **THEN** os escopos pedidos são `instagram_business_basic` e `instagram_business_manage_insights`, mais `instagram_business_content_publish` quando `IG_PUBLISH_ENABLED=true`

### Requirement: Desconectar apaga os comentários guardados
Ao apagar uma conta social (`DELETE /api/social-accounts/[id]`), o sistema MUST apagar junto os comentários de terceiros guardados dessa conta na organização.

#### Scenario: Conta desconectada
- **WHEN** o dono remove a conta do Instagram
- **THEN** os documentos `InstagramComment` dessa conta são excluídos
