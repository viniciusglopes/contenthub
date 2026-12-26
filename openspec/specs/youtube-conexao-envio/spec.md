# YouTube conectado: canal, números e envio de vídeo

## Purpose
Liga um canal do YouTube a um projeto pelo OAuth do Google, mostra os números do canal e envia vídeos
pelo upload retomável da Data API, sempre como privado (ou privado agendado, na publicação automática).
Código em `src/lib/google/` e rotas `api/youtube/conexao*` e `api/youtube/envios*`.
Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Liberação por conta e cliente OAuth da plataforma
O sistema MUST exigir `Organization.youtubeConnectEnabled` ligado (desligado por padrão, só o administrador da
plataforma liga em Admin › Clientes) e um único cliente OAuth do Google cadastrado pelo administrador
(segredo criptografado, nunca devolvido à tela) antes de qualquer ligação ou envio. A URI de retorno é
`APP_URL` + `/api/youtube/conexao/callback`.

#### Scenario: Conta sem liberação
- **WHEN** um usuário de uma organização sem `youtubeConnectEnabled` tenta ligar canal ou enviar vídeo
- **THEN** o sistema responde 403 com a mensagem de que a ligação com o YouTube ainda não está disponível nesta conta

#### Scenario: JSON do cliente sem a URI de retorno
- **WHEN** o administrador cola o JSON de um cliente OAuth que não lista a URI de retorno da plataforma
- **THEN** o sistema recusa com 400 e informa a URI que falta acrescentar no Google

### Requirement: Ligar canal com confirmação do dono
O sistema MUST permitir que só o dono (ou administrador) ligue um canal, usando `state` assinado de uso único
preso a conta, projeto, usuário, sessão e navegador (nonce em cookie) com PKCE, e MUST gravar a conexão só
depois que a pessoa confirmar que o canal devolvido pelo Google é o certo.

#### Scenario: Volta do Google aguardando confirmação
- **WHEN** o Google autoriza e devolve o código para o callback
- **THEN** o sistema lê o canal e mostra "Falta confirmar se este é o canal certo" sem gravar a conexão ainda

#### Scenario: Canal já ligado a outro projeto
- **WHEN** o dono confirma um canal que já está ligado a outro projeto da plataforma
- **THEN** o sistema recusa com 409 pedindo para desconectar lá antes

#### Scenario: Projeto já ligado a outro canal
- **WHEN** o projeto já tem um canal diferente ligado
- **THEN** o sistema recusa com 409 pedindo para desconectar o canal atual primeiro

### Requirement: Escopos pedidos e escopo extra de gerenciar vídeos
O sistema SHALL pedir os escopos `youtube.readonly`, `yt-analytics.readonly` e `youtube.upload` e, só quando
`YT_PEDIR_GERENCIAR=true`, também `youtube.force-ssl`. A tela MUST indicar escopos que faltam e, com a
conexão ativa e sem escopo básico faltando, oferecer "Reconectar com Google" quando o escopo extra foi pedido e
não foi dado (atualizado em 26/12/2026 a partir do commit e1e9704).

#### Scenario: Falta o escopo extra
- **WHEN** `YT_PEDIR_GERENCIAR=true` e a conexão ativa não tem `youtube`, `youtube.force-ssl` nem `youtubepartner`
- **THEN** `GET /api/youtube/conexao` devolve `extraMissing: ["gerenciar"]` e a aba Canal conectado mostra o aviso de que barrar vídeo já agendado precisa da permissão de gerenciar vídeos, com o botão "Reconectar com Google"

#### Scenario: Variável desligada
- **WHEN** `YT_PEDIR_GERENCIAR` não é `true`
- **THEN** `extraMissing` vem vazio e o escopo extra não é pedido ao Google

### Requirement: Token, queda e desconexão
O sistema MUST renovar o token de acesso pelo refresh token guardado, marcar a conexão como caída quando o
Google não renova (mensagem para o dono clicar em Reconectar) e, ao desconectar, revogar no Google; sem
confirmação da revogação só apaga localmente se o dono forçar. Não desconecta enquanto um vídeo termina de subir.

#### Scenario: Desconectar durante o último pedaço
- **WHEN** o dono pede para desconectar e há envio do canal em `enviando` com o último pedaço já saído
- **THEN** o sistema responde 409 pedindo para esperar um minuto

### Requirement: Números do canal
O sistema SHALL ler inscritos, views e vídeos do canal (Data API) e relatórios do período (Analytics API),
guardando em cache por 10 minutos, e MUST recusar quando o Google devolve outro canal que não o ligado.
A rotina do servidor confere autorizações e atualiza números de hora em hora.

#### Scenario: Atualizar números
- **WHEN** um usuário da organização chama `POST /api/youtube/conexao/numeros` com o projeto
- **THEN** o sistema atualiza os números do canal ativo ou responde 409 se a conexão caiu

### Requirement: Envio manual sempre privado
O sistema MUST aceitar envio manual (`POST /api/youtube/envios`, só dono) apenas de cartão em "Pronto", com
canal ativo e escopo de envio, título até 100 caracteres, descrição até 5.000 bytes, tags até 500 caracteres,
sem `<` ou `>`, respostas explícitas sobre feito para crianças e conteúdo sintético e confirmação do canal e do
envio como privado. O vídeo MUST ir com `privacyStatus: "private"` e `notifySubscribers=false`.

#### Scenario: Cartão fora de Pronto
- **WHEN** o dono tenta enviar um cartão que não está em "Pronto"
- **THEN** o sistema responde 409 pedindo para completar o checklist

#### Scenario: Envio duplicado
- **WHEN** já existe envio ativo do mesmo cartão em fila ou enviando
- **THEN** o sistema responde 409 "Este vídeo já está sendo enviado."

### Requirement: Executor retomável sem duplicar
O sistema SHALL processar um envio por vez na plataforma (laço a cada 15 s), em pedaços de 8 MB, gravar o
endereço da sessão criptografado antes do primeiro byte, perguntar ao YouTube onde parou a cada retomada,
tentar de novo erros de rede com espera crescente (até 8 tentativas) e, se a sessão sumir depois do último
pedaço, procurar o vídeo no canal pelo título; na dúvida, MUST parar em "conferir" em vez de reenviar.

#### Scenario: Sessão some depois do último pedaço
- **WHEN** a retomada recebe 404/410 e o último pedaço já tinha saído
- **THEN** o sistema procura nos 25 envios recentes do canal um vídeo com o mesmo título criado depois da sessão; achando um só, conclui; senão marca "conferir"

#### Scenario: YouTube informa que não ficou privado
- **WHEN** a resposta final traz `privacyStatus` diferente de `private`
- **THEN** o envio fica "enviado" com aviso de ATENÇÃO para conferir no YouTube Studio

### Requirement: Cancelar, continuar e expirar
O sistema MUST permitir cancelar só antes do último pedaço e continuar (`PUT /api/youtube/envios/[id]`,
`acao: cancelar|continuar|barrar`, só dono) só envio em "falhou" com o cartão ainda em "Pronto". Envio falho não
retomado em 7 dias é encerrado e o arquivo preso só pelo envio é liberado para a limpeza.

#### Scenario: Cancelar depois do último pedaço
- **WHEN** o dono pede cancelar um envio cujo último pedaço já saiu
- **THEN** o sistema responde 409 "Este envio não dá mais para cancelar."
