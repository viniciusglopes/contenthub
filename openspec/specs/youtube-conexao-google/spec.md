# YouTube: canal conectado pelo Google

## Purpose
Liga um canal real do YouTube a um projeto por OAuth do Google, mostra os números do canal e envia vídeos, sempre como privados e só a pedido do dono. Rotas em `/api/youtube/conexao/**`, `/api/youtube/envios/**`, `/api/uploads/partes` e `/api/admin/integracoes/google`; lógica em `src/lib/google/` e `src/lib/media/partes.ts`; modelos `YtConnection`, `YtPending` e `YtUpload`. Criado em 07/12/2026 a partir do commit 0db4e9d (ES-0184).

## Requirements

### Requirement: Cliente OAuth da plataforma
Só o administrador SHALL ver e alterar o cliente OAuth do Google (Clientes › Integrações, `GET/PUT /api/admin/integracoes/google`, ações `salvar`, `testar` e `apagar`), colando o JSON do Google ou o par ID e segredo. O segredo MUST ser cifrado e nunca voltar. A URI de retorno vem de `APP_URL`. JSON de conta de serviço, de aplicativo de computador ou sem a URI de retorno MUST responder 400. Trocar para outro ID de cliente ou apagar com canais ligados MUST responder 409. Salvar e apagar registram auditoria.

#### Scenario: Apagar com canal ligado
- **WHEN** o administrador apaga o cliente e existe um canal ligado
- **THEN** a resposta é 409 pedindo para desconectar antes

### Requirement: Interruptor por cliente
Conectar canal e criar envio SHALL exigir `youtubeConnectEnabled` na organização, desligado por padrão e alterado só pelo administrador, com auditoria `cliente.youtube_google_ligado` ou `cliente.youtube_google_desligado`. Desligado, um canal já conectado MUST continuar mostrando números e podendo ser desconectado.

#### Scenario: Conta não liberada
- **WHEN** o dono de uma conta com o interruptor desligado tenta conectar
- **THEN** a resposta é 403 "A ligação com o YouTube ainda não está disponível nesta conta. Fale com o suporte do ContentHub."

### Requirement: Autorização protegida
`POST /api/youtube/conexao` SHALL exigir dono e `aceite: true` (política de privacidade e termos do YouTube) e devolver a URL do Google com PKCE e `state` assinado. A autorização MUST ser de uso único, valer 10 minutos e estar presa à organização, ao projeto, ao usuário, à sessão e ao navegador (cookie `ch_yt_oauth`). São pedidas as permissões de ver o canal, ver relatórios e enviar vídeos; sem a de ver o canal nada é ligado. A volta à tela MUST levar só um código de resultado, o projeto e a aba, nunca texto do Google.

#### Scenario: Retorno repetido
- **WHEN** o mesmo retorno do Google é aberto duas vezes
- **THEN** a segunda vez resulta em `estado` e nada é gravado

### Requirement: Confirmação do canal
Depois do Google, a pessoa SHALL confirmar "é este canal?" em até 15 minutos (`POST /api/youtube/conexao/confirmar`, dono) antes de a conexão ser gravada. Cada projeto MUST ter um só canal e o mesmo canal MUST NOT ficar em dois projetos da mesma organização. Recusar descarta a autorização e a revoga no Google se nenhuma conexão ativa usa esse canal.

#### Scenario: Canal já usado em outro projeto
- **WHEN** o canal confirmado já está ligado a outro projeto da organização
- **THEN** a resposta é 409 com o nome do projeto onde ele está ligado

### Requirement: Tokens e validade dos dados
Os tokens SHALL ficar cifrados e ser renovados no servidor. Se o Google disser que a autorização acabou, a conexão MUST virar `caida`, com tokens e números apagados na hora e o restante da conexão em 7 dias se ninguém reconectar. A rotina de hora em hora MUST reconferir autorizações verificadas há mais de 1 dia, derrubar as não confirmadas há 29 dias e limpar números com mais de 29 dias.

#### Scenario: Acesso removido no Google
- **WHEN** a pessoa remove o acesso na conta Google e a rotina confere a autorização
- **THEN** a conexão vira `caida` e a tela pede para reconectar

### Requirement: Números do canal
`POST /api/youtube/conexao/numeros` (`org`) SHALL atualizar inscritos, visualizações, até 25 vídeos recentes e, com a permissão de relatórios, o resumo de 28 dias e a retenção por vídeo. Menos de 10 minutos depois da última atualização MUST devolver os números guardados; após falha, libera nova tentativa em 1 minuto.

#### Scenario: Relatórios indisponíveis
- **WHEN** a YouTube Analytics API recusa a consulta
- **THEN** os números básicos são gravados com o aviso "O YouTube não liberou retenção e tempo assistido agora."

### Requirement: Desconectar
`DELETE /api/youtube/conexao?project=` (dono) SHALL revogar no Google, apagar a conexão, cancelar envios abertos e limpar os dados do YouTube guardados nos envios. Se o Google não confirmar, MUST responder 502, e `so_aqui=1` apaga só no ContentHub. Com o último pedaço de um vídeo em trânsito MUST responder 409.

#### Scenario: Google fora do ar
- **WHEN** o dono desconecta e o Google não responde
- **THEN** a resposta é 502 e a conexão continua até ele tentar de novo ou escolher apagar só daqui

### Requirement: Arquivo de vídeo em pedaços
`POST /api/uploads/partes` (dono) SHALL receber MP4 ou MOV de até 1 GB em pedaços de até 4 MB, informando onde continuar se um pedaço vier repetido ou fora de ordem. MUST respeitar a cota de mídia da conta (413), manter 5 GB livres no disco (507) e aceitar no máximo dois recebimentos abertos por conta (409); recebimento parado há mais de 24 h é descartado.

#### Scenario: Resposta perdida
- **WHEN** o navegador reenvia um pedaço já gravado
- **THEN** a resposta é `{ done: false, next }` com o byte onde continuar

### Requirement: Envio sempre privado
`POST /api/youtube/envios` (dono) SHALL aceitar só vídeo `pronto`, com canal ativo, permissão de envio, resposta sobre conteúdo para crianças e conteúdo sintético, e `confirm: true` com o canal certo. O vídeo MUST ser enviado com `privacyStatus: private` e sem avisar inscritos. Limites: título de 100 caracteres, descrição de 5.000 bytes, tags de 500 caracteres, sem `<` nem `>`. Se o YouTube informar outra privacidade, o envio MUST mostrar um alerta. Cada pedido registra a auditoria `youtube.envio_pedido`.

#### Scenario: Vídeo sem checklist completo
- **WHEN** o dono tenta enviar um vídeo que não está `pronto`
- **THEN** a resposta é 409 "Só vídeo marcado Pronto pode ser enviado. Complete o checklist primeiro."

### Requirement: Envio retomável sem duplicar
O sistema SHALL manter um envio ativo por vídeo e processar um envio por vez na plataforma, em pedaços de 8 MB, perguntando ao YouTube onde parou a cada retomada. O laço do servidor confere a fila a cada 15 s (desligado com `STUDIO_LOOP=0`) e MUST NOT criar envio sozinho. Falha de rede é repetida com espera crescente e, esgotadas as tentativas, vira `falhou`, que o dono pode continuar. Se o último pedaço saiu e a sessão sumiu, MUST procurar o vídeo no canal e, na dúvida, parar em `conferir`. Cancelar só MUST ser possível antes do último pedaço. Enviar de novo um vídeo já enviado ou parado exige confirmação com `again`.

#### Scenario: Dúvida se o vídeo chegou
- **WHEN** o último pedaço foi enviado, a sessão expirou e o vídeo não é identificado no canal
- **THEN** o envio fica em `conferir` e pede para olhar o YouTube Studio antes de enviar de novo

#### Scenario: Cancelar tarde demais
- **WHEN** o dono cancela depois que o último pedaço saiu
- **THEN** a resposta é 409 "Este envio não dá mais para cancelar."

### Requirement: Política de privacidade pública
A página `/privacidade` SHALL abrir sem login, explicar o uso dos dados do Google e do YouTube e ter link na tela de login.

#### Scenario: Visitante sem sessão
- **WHEN** alguém sem login abre `/privacidade`
- **THEN** a política é exibida, sem redirecionar para `/login`
