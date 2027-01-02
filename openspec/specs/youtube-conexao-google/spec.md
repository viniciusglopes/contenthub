# YouTube: conexão Google, números e envio privado

## Purpose
Ligação de um canal do YouTube a um projeto pelo Google OAuth (ES-0184): cliente OAuth único da plataforma cadastrado pelo administrador, autorização por projeto com confirmação "é este canal?", tokens cifrados, manutenção diária das autorizações, números do canal e envio retomável de vídeo, sempre privado, a pedido do dono. Inclui o escopo extra de gerenciar vídeo e o botão Reconectar. Código em src/lib/google/{client,connection,api,numbers,uploads,spec}.ts, src/models/YtConnection.ts, src/components/youtube/{ConnectionTab,UploadTab,ConnectGuide}.tsx e rotas src/app/api/youtube/conexao/**, src/app/api/youtube/envios/** e src/app/api/admin/integracoes/google/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cliente OAuth do Google só pelo administrador
O sistema SHALL permitir só ao administrador da plataforma salvar, testar e apagar o cliente OAuth (serviço google_oauth), aceitando o JSON do Google Cloud do tipo Aplicativo da Web ou o par ID + segredo, e MUST guardar o segredo cifrado sem devolvê-lo à tela. Salvar MUST exigir APP_URL e a URI de retorno (APP_URL + /api/youtube/conexao/callback) no cliente; trocar ou apagar o cliente MUST ser recusado enquanto houver canais ligados.

#### Scenario: JSON de conta de serviço
- **WHEN** o administrador cola o JSON de uma conta de serviço
- **THEN** o sistema responde 400 pedindo o ID do cliente OAuth do tipo Aplicativo da Web

#### Scenario: Apagar com canais ligados
- **WHEN** o administrador tenta apagar o cliente com canais conectados
- **THEN** o sistema responde 409 dizendo quantos canais estão ligados e pedindo para desconectar antes

#### Scenario: Teste do cadastro
- **WHEN** o administrador clica em Testar
- **THEN** o sistema troca um código falso com o Google e considera o cadastro certo se o Google responder invalid_grant, gravando o resultado do teste

### Requirement: Conexão liberada por conta e só pelo dono
Iniciar, confirmar e desconectar MUST exigir papel de dono, o interruptor `youtubeConnectEnabled` da organização ligado (desligado por padrão) e o cliente OAuth configurado; iniciar MUST exigir `aceite: true` da Política de Privacidade e dos Termos do YouTube e é registrado na auditoria.

#### Scenario: Sem aceite
- **WHEN** o dono pede POST /api/youtube/conexao sem `aceite: true`
- **THEN** o sistema responde 400 pedindo para aceitar a Política de Privacidade e os Termos do YouTube

#### Scenario: Conta sem o interruptor
- **WHEN** a organização não tem `youtubeConnectEnabled`
- **THEN** o sistema responde 403 "A ligação com o YouTube ainda não está disponível nesta conta..."

### Requirement: Ida e volta do Google protegidas e de uso único
A ida ao Google SHALL usar `state` assinado, PKCE (S256), acesso offline e um registro pendente de uso único preso a organização, projeto, usuário, sessão e a um nonce em cookie httpOnly válido por 10 minutos. A volta MUST levar para a tela só um código de resultado da lista RETURN_MESSAGES, nunca texto vindo de fora, e MUST revogar o token obtido quando não houver conexão que dependa dele e a ligação falhar.

#### Scenario: Volta repetida ou de outro navegador
- **WHEN** a volta do Google chega sem o cookie do nonce, com `state` inválido ou com um registro já usado
- **THEN** a tela recebe o código "estado" e nada é ligado

#### Scenario: Conta sem canal
- **WHEN** a conta Google autorizada não tem canal do YouTube
- **THEN** o token é descartado e a tela recebe o código "sem_canal"

#### Scenario: Sem token de renovação
- **WHEN** o Google não devolve refresh token
- **THEN** a tela recebe "sem_renovacao" e nada é ligado

### Requirement: Confirmação "é este canal?" e um canal por projeto
Depois da volta, o sistema SHALL esperar até 15 minutos a confirmação do dono antes de gravar a conexão, e MUST manter um canal por projeto e um projeto por canal dentro da organização. Recusar a confirmação SHALL revogar (se nada depender do token) e descartar a autorização.

#### Scenario: Canal já ligado a outro projeto
- **WHEN** o dono confirma um canal que já está ligado a outro projeto da organização
- **THEN** o sistema responde 409 pedindo para desconectar lá antes

#### Scenario: Confirmação vencida
- **WHEN** o dono confirma depois de 15 minutos
- **THEN** o sistema responde 404 "Autorização não encontrada. Ela vale 15 minutos..."

### Requirement: Tokens cifrados, renovação e conexão caída
Os tokens MUST ficar cifrados e o token de acesso SHALL ser renovado no servidor quando faltarem menos de 5 minutos para vencer. Quando o Google recusar a renovação com invalid_grant, a conexão SHALL virar "caida", perdendo tokens e números na hora, e o dono recebe a orientação de clicar em Reconectar.

#### Scenario: Autorização revogada no Google
- **WHEN** a renovação do token recebe invalid_grant
- **THEN** a conexão fica "caida" e a chamada responde 409 "A conexão com o YouTube caiu. O dono da conta precisa clicar em Reconectar..."

### Requirement: Manutenção diária das autorizações
A rotina horária SHALL confirmar no Google, uma vez por dia, cada conexão ativa; MUST marcar como caída a conexão sem confirmação há 29 dias, apagar de vez a conexão caída há mais de 7 dias e limpar números, nome, @ e foto guardados há mais de 29 dias. Autorizações pendentes vencidas SHALL ser descartadas.

#### Scenario: Conexão caída há 8 dias
- **WHEN** a rotina encontra uma conexão "caida" há mais de 7 dias
- **THEN** a conexão é apagada e envios abertos dela são cancelados

### Requirement: Escopos, escopo extra e Reconectar
O sistema SHALL pedir os escopos youtube.readonly, yt-analytics.readonly e youtube.upload e, só com YT_PEDIR_GERENCIAR=true, o escopo extra youtube.force-ssl. A tela MUST oferecer "Reconectar com Google" quando a conexão caiu, quando falta algum escopo básico ou quando o escopo extra foi pedido e ainda não foi dado. Sem o escopo de leitura a ligação MUST ser recusada com o código "permissao".

#### Scenario: Escopo extra faltando
- **WHEN** YT_PEDIR_GERENCIAR=true e a conexão ativa não tem escopo que permita alterar vídeo
- **THEN** a conexão informa `extraMissing: ["gerenciar"]` e a tela mostra Reconectar com Google

### Requirement: Números do canal com cache de 10 minutos
Atualizar números SHALL ler canal, últimos 25 envios e, com o escopo de relatórios, a YouTube Analytics API (28 dias e por vídeo); pedidos com menos de 10 minutos da última tentativa MUST devolver os números guardados, e a falha libera nova tentativa em 1 minuto. Falha só da Analytics SHALL gravar o aviso sem derrubar os demais números.

#### Scenario: Atualização repetida
- **WHEN** se pede POST /api/youtube/conexao/numeros 2 minutos depois da última atualização
- **THEN** o sistema devolve `cached: true` com os números guardados

### Requirement: Desconectar revoga e apaga
Desconectar SHALL revogar o token no Google e apagar token, canal e números; se o Google não confirmar, MUST responder 502 a menos que `so_aqui=1` seja pedido. MUST recusar enquanto um vídeo estiver com o último pedaço a caminho. Envios abertos viram "cancelado" e dos envios fica só o que a pessoa escreveu.

#### Scenario: Vídeo terminando de subir
- **WHEN** o dono desconecta com um envio "enviando" cujo último pedaço já saiu
- **THEN** o sistema responde 409 "Um vídeo está terminando de subir. Espere um minuto e desconecte."

### Requirement: Envio manual retomável e sempre privado
O envio ao canal MUST exigir papel de dono, cartão em Pronto, conexão ativa com o escopo de envio, título, descrição e tags dentro dos limites do YouTube (100 caracteres, 5.000 bytes, 500 caracteres, sem < e >), respostas explícitas de "feito para crianças" e "conteúdo sintético" e a confirmação do canal. O vídeo SHALL ir como upload retomável com privacyStatus "private" fixo e notifySubscribers=false, um envio ativo por cartão, um envio por vez na plataforma e retomada perguntando ao YouTube quanto chegou.

#### Scenario: Cartão fora de Pronto
- **WHEN** o dono pede envio de um cartão que não está em Pronto
- **THEN** o sistema responde 409 "Só vídeo marcado Pronto pode ser enviado. Complete o checklist primeiro."

#### Scenario: Sessão sumiu depois do último pedaço
- **WHEN** a sessão de upload retorna 404/410 depois do último pedaço e o vídeo não é achado no canal pelo título
- **THEN** o envio para em "conferir" pedindo para conferir no YouTube Studio antes de enviar de novo

#### Scenario: YouTube informa vídeo não privado
- **WHEN** o envio termina e o YouTube devolve privacidade diferente de "private"
- **THEN** o envio fica "enviado" com o aviso de ATENÇÃO para conferir no YouTube Studio

### Requirement: Continuar, cancelar e reenviar
O dono SHALL poder continuar um envio "falhou" (se o cartão segue em Pronto) e cancelar um envio aberto apenas antes do último pedaço. Enviar de novo um cartão com envio encerrado MUST exigir `again` com o id do envio anterior. Falhas de rede SHALL ser tentadas de novo até 8 vezes com espera crescente (até 15 minutos); envio "falhou" sem retomada em 7 dias é encerrado.

#### Scenario: Cancelar depois do último pedaço
- **WHEN** o dono cancela um envio cujo último pedaço já saiu
- **THEN** o sistema responde 409 "Este envio não dá mais para cancelar."
