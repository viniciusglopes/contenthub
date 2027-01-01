# Credenciais e contas sociais

## Purpose
Define como o ContentHub guarda segredos de cliente e da plataforma: cifragem em repouso, chaves de API por organização, contas de redes sociais com credenciais cifradas e as chaves da casa geridas pelo administrador (Admin › Integrações). Cobre `src/lib/crypto.ts`, `src/models/ApiCredential.ts`, `src/models/SocialAccount.ts` e as rotas `/api/api-credentials`, `/api/social-accounts`, `/api/social-accounts/[id]`, `/api/admin/integracoes` e `/api/admin/integracoes/google`. Regras específicas do Hub de IA e do Instagram ficam nas specs desses módulos. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cifragem de segredos em repouso
O sistema SHALL cifrar segredos com AES-256-GCM (IV de 12 bytes, formato `enc:v1:<iv>:<tag>:<dados>`) usando a chave da variável `CONTENTHUB_ENC_KEY`, aceita como 64 caracteres hex, base64 de 32 bytes ou frase convertida por SHA-256. Sem a variável (ou com menos de 16 caracteres) o sistema MUST recusar guardar segredos, e a API responde 503. Valor legado em texto puro MUST ser devolvido como está na decifragem.

#### Scenario: Chave de cifragem ausente
- **WHEN** alguém tenta salvar uma credencial sem `CONTENTHUB_ENC_KEY` configurada
- **THEN** a rota responde 503 explicando que a chave não está configurada

### Requirement: Campos sensíveis nunca voltam para a tela
O sistema SHALL tratar como sensível todo campo cujo nome combine com token, secret, apikey, api_key, password, senha ou termine em key; esses campos MUST ser cifrados antes de gravar e MUST NOT ser devolvidos pela API, que informa apenas que estão preenchidos (`credentialsFilled`). Campos não sensíveis e não cifrados são devolvidos abertos.

#### Scenario: Listar credenciais
- **WHEN** o usuário lista as chaves de API
- **THEN** recebe serviço, rótulo, ativo, valores não sensíveis e a marcação de quais campos estão preenchidos, sem nenhum segredo

### Requirement: Uma chave de API por serviço por organização
`/api/api-credentials` SHALL manter um registro por serviço por organização (índice único `organization` + `service`), com nome de serviço de 2 a 40 caracteres `[a-z0-9_-]` e rótulo obrigatório. Salvar um serviço já existente MUST atualizar o registro, mantendo os campos enviados em branco com o valor já gravado. `DELETE ?service=` SHALL apagar a chave do serviço na organização da sessão.

#### Scenario: Atualizar só o rótulo
- **WHEN** o usuário reenvia o formulário com os campos de segredo em branco
- **THEN** os segredos gravados continuam os mesmos

#### Scenario: Serviço não escolhido
- **WHEN** o pedido chega sem serviço válido ou sem rótulo
- **THEN** o sistema responde 400 "Escolha o serviço antes de salvar."

### Requirement: Chave de IA restrita só muda pelo dono
Quando a chave de um serviço do catálogo de IA tem finalidades definidas, o sistema SHALL permitir alterá-la ou apagá-la por `/api/api-credentials` apenas a quem tem `canManage`; membro MUST receber 403.

#### Scenario: Membro apaga chave de IA
- **WHEN** um membro tenta apagar uma chave de IA com finalidade definida
- **THEN** recebe 403 "Só o dono da conta altera chaves de IA."

### Requirement: Contas sociais ligadas a projeto
`/api/social-accounts` SHALL cadastrar, listar (opcionalmente por `?project=`), ler, editar e apagar contas de `instagram`, `tiktok`, `youtube`, `facebook` e `twitter` da organização da sessão; toda conta MUST apontar para um projeto conferido como da mesma organização. As credenciais MUST ser cifradas pela mesma regra de campos sensíveis; na edição, campo em branco mantém o valor gravado e só chaves de credencial alfabéticas são aceitas.

#### Scenario: Conta sem projeto
- **WHEN** o cadastro chega sem projeto válido
- **THEN** o sistema responde 400 "Escolha o projeto dessa conta."

### Requirement: Desconectar conta apaga comentários guardados
Ao apagar uma conta social, o sistema SHALL remover junto os comentários de terceiros guardados dessa conta e informar quantos foram apagados.

#### Scenario: Conta apagada
- **WHEN** o usuário apaga uma conta do Instagram
- **THEN** a resposta traz `deleted: true` e a quantidade de comentários removidos

### Requirement: Chaves da casa só pelo administrador
O administrador SHALL gerir em `/api/admin/integracoes` as chaves da plataforma da YouTube Data API (validar formato, salvar cifrada, testar e apagar) e do Pexels (salvar cifrada e apagar), e em `/api/admin/integracoes/google` o cliente OAuth do Google (salvar, testar, apagar). As respostas MUST informar só se há chave, se está ativa e o último teste, nunca o valor. Salvar e apagar MUST ser auditados.

#### Scenario: Chave do YouTube incompleta
- **WHEN** o administrador cola uma chave fora do formato esperado
- **THEN** o sistema responde 400 no campo `apiKey`

#### Scenario: Cliente tenta ver chaves da casa
- **WHEN** um dono chama `/api/admin/integracoes`
- **THEN** recebe 404
