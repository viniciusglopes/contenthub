# Credenciais e integrações

## Purpose
Descreve como o ContentHub guarda e expõe segredos: chaves de API de cada cliente (`/api/api-credentials`), contas de redes sociais com credenciais (`/api/social-accounts`), as chaves da casa de dados públicos geridas pelo administrador (`/api/admin/integracoes`, YouTube e Pexels) e a cifragem em repouso (`src/lib/crypto.ts`). Documentado em 03/12/2026 a partir do código de origin/main (dd1458e). Atualizado em 07/12/2026 a partir dos commits 864af75 (ES-0183) e 0db4e9d (ES-0184). O cliente OAuth do Google (`/api/admin/integracoes/google`) está na spec `youtube-conexao-google`.

## Requirements

### Requirement: Cifragem de segredos em repouso
O sistema SHALL cifrar segredos com AES-256-GCM (IV de 12 bytes) no formato `enc:v1:<iv>:<tag>:<dados>` em base64url, com chave de `CONTENTHUB_ENC_KEY` aceita como 64 hex, base64 de 32 bytes ou frase convertida por SHA-256. Sem a variável (ou com menos de 16 caracteres) o sistema MUST recusar guardar segredos, e a API responde `503`. Valores legados sem o prefixo são devolvidos como estão na decifragem, e `encryptIfNeeded` não cifra duas vezes.

#### Scenario: Chave de cifra ausente
- **WHEN** um cliente salva uma credencial com `CONTENTHUB_ENC_KEY` não configurada
- **THEN** a resposta é `503` com a mensagem de configuração faltando

#### Scenario: Valor já cifrado
- **WHEN** um campo já começa com `enc:v1:`
- **THEN** ele é gravado sem nova cifragem

### Requirement: Campos sensíveis nunca voltam para a tela
O sistema SHALL tratar como sensível todo campo cujo nome case com `token|secret|apikey|api_key|password|senha|key$` (sem diferenciar maiúsculas). Ao gravar, MUST cifrar só esses campos e descartar valores vazios; ao responder, MUST devolver em `credentials` apenas os campos não sensíveis e não cifrados, e em `credentialsFilled` um `true` para cada campo preenchido.

#### Scenario: Leitura de credencial
- **WHEN** a tela lê uma credencial com `apiKey` e `region`
- **THEN** `credentials` traz só `region` e `credentialsFilled` traz `apiKey: true` e `region: true`

### Requirement: Chaves de API por cliente
`GET /api/api-credentials` (`org`) SHALL listar as credenciais da organização da sessão ordenadas por serviço, com `_id`, `service`, `label`, `active`, `credentials` e `credentialsFilled`. O modelo `ApiCredential` MUST ter um registro por serviço por organização (índice único `organization`+`service`) e é isolado pelo plugin de organização.

#### Scenario: Outro cliente
- **WHEN** um usuário lista as chaves
- **THEN** só aparecem as credenciais da organização efetiva da sessão

### Requirement: Salvar chave de API
`POST /api/api-credentials` (`org`) SHALL exigir `service` no padrão `^[a-z0-9_-]{2,40}$` e `label` (senão `400` "Escolha o serviço antes de salvar."). Se já existir registro do serviço na organização, MUST atualizar o rótulo, sobrescrever só os campos enviados preenchidos (campo em branco mantém o gravado) e o `active` se vier, respondendo `200`; senão cria com `active` padrão `true` e responde `201`.

#### Scenario: Campo em branco mantém o segredo
- **WHEN** o cliente reenvia o formulário com o `apiKey` vazio e o rótulo novo
- **THEN** o rótulo muda e o `apiKey` cifrado continua o mesmo

### Requirement: Apagar chave de API
`DELETE /api/api-credentials?service=<serviço>` (`org`) SHALL apagar a credencial do serviço na organização da sessão e responder `{ ok: true }`; serviço ausente ou fora do padrão MUST responder `400` "Serviço não informado.".

#### Scenario: Sem serviço
- **WHEN** a chamada não traz `service`
- **THEN** a resposta é `400`

### Requirement: Chave de IA do Hub só o dono altera
Em `POST` e `DELETE /api/api-credentials`, o sistema SHALL recusar com 403 "Só o dono da conta altera chaves de IA." quando um membro tenta alterar ou apagar uma chave de serviço de IA já configurada no Hub (com finalidades), para a regra de quem pode usar não ser contornada.

#### Scenario: Membro apaga chave restrita
- **WHEN** um membro chama `DELETE /api/api-credentials` para uma chave de IA configurada no Hub
- **THEN** a resposta é 403 e a chave continua gravada

### Requirement: Contas de redes sociais
`GET /api/social-accounts` (`org`) SHALL listar as contas da organização (filtro opcional `?project=`; id inválido não encontra nada) ordenadas por plataforma, sem segredos. `POST` MUST exigir `project` válido e pertencente à organização (`400` "Escolha o projeto dessa conta." ou `404` para projeto de outro cliente), aceita `platform` entre `instagram`, `tiktok`, `youtube`, `facebook` e `twitter`, cifra as credenciais e responde `201`.

#### Scenario: Projeto de outro cliente
- **WHEN** um usuário cria conta apontando para projeto de outra organização
- **THEN** a resposta é `404` "Projeto não encontrado."

### Requirement: Conta conectada sem expor token
A resposta de conta (`publicAccount`) SHALL incluir dados da conexão (username, tipo, seguidores, última sincronização e erro, validade do token, dias restantes, ação sugerida de renovação para Instagram, `tokenKind` `instagram_login` ou `facebook_login`, nome da Página) e `connected=true` só para Instagram com `accessToken` preenchido e username; o token MUST NOT aparecer em texto.

#### Scenario: Instagram conectado
- **WHEN** a conta do Instagram tem token e username
- **THEN** `connected` é `true` e `credentialsFilled.accessToken` é `true`, sem o valor do token

### Requirement: Editar e excluir conta social
`GET/PUT/DELETE /api/social-accounts/[id]` (`org`) SHALL operar só sobre contas da organização (`404` caso contrário). `PUT` altera `platform`, `accountName`, `accountId`, `active` e `project` (validado), e grava só credenciais enviadas preenchidas cujo nome tenha apenas letras, cifradas. `DELETE` MUST apagar a conta e também os comentários de terceiros guardados dela, respondendo `{ deleted: true, commentsDeleted }`.

#### Scenario: Desconectar conta
- **WHEN** o usuário exclui uma conta do Instagram
- **THEN** a conta e os comentários guardados dela são apagados

### Requirement: Chaves da casa de dados públicos
`GET /api/admin/integracoes` (`admin`) SHALL devolver para `youtube` `{ hasKey, active, lastTest }` e para `pexels` `{ hasKey, active }`, nunca a chave. `PUT` aceita `acao`: `youtube` (chave no padrão `^[A-Za-z0-9_-]{30,60}$`), `pexels` (`^[A-Za-z0-9]{30,80}$`), `testar_youtube`, `apagar_youtube` e `apagar_pexels`; chave fora do padrão MUST dar `400` no campo `apiKey` e ação desconhecida `400`. Salvar grava a chave cifrada em `HouseCredential` (único por serviço) com `active: true`; salvar e apagar registram auditoria `integracoes.*`.

#### Scenario: Testar YouTube sem chave
- **WHEN** o administrador pede `testar_youtube` sem chave cadastrada
- **THEN** a resposta é `400` "Cadastre a chave primeiro."

#### Scenario: Teste com chave
- **WHEN** o administrador testa uma chave cadastrada
- **THEN** o sistema decifra a chave, consulta o canal `@YouTube`, grava `lastTest` com data, sucesso e mensagem (unidades da cota gastas ou erro) e devolve o estado

### Requirement: Chave da casa usada quando o cliente não tem a própria
O modelo `HouseCredential` SHALL guardar chaves da plataforma (não isoladas por organização), usadas quando o cliente não tem a própria, e só o administrador da plataforma MUST poder alterá-las.

#### Scenario: Cliente comum
- **WHEN** um dono chama `PUT /api/admin/integracoes`
- **THEN** a resposta é `404`
