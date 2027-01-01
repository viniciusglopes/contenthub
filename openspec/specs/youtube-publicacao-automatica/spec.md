# YouTube: publicação automática

## Purpose
Publicação automática de vídeos e Shorts no YouTube por projeto (ES-0369): uma automação externa, autenticada por token de servidor, manda o arquivo e os dados; o ContentHub cria o cartão e envia o vídeo agendado (privado com horário de publicação), prepara a prévia e os avisos de problema para a automação mandar no Telegram e permite barrar a publicação. A política do projeto, ligada só pelo dono com declaração, substitui o checklist humano de cada vídeo. Código em src/lib/google/{auto,auto-guard}.ts, src/components/youtube/AutoTab.tsx, rotas src/app/api/youtube/automatico, src/app/api/youtube/envios/[id] e src/app/api/automacao/youtube/**, script scripts/yt-auto.mjs e docs/youtube-publicacao-automatica.md. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Três chaves para a automação valer
A automação MUST exigir as três chaves ligadas: a variável YT_AUTO_PUBLISH_ENABLED=true no servidor, o interruptor `youtubeConnectEnabled` da organização e a política do projeto (`ytAuto.enabled`). O projeto e a organização precisam estar ativos e a organização SHALL ser tirada do projeto pedido.

#### Scenario: Servidor desligado
- **WHEN** a automação chama uma rota com YT_AUTO_PUBLISH_ENABLED diferente de "true"
- **THEN** o sistema responde 403 "Publicação automática desligada no servidor (YT_AUTO_PUBLISH_ENABLED)."

#### Scenario: Política do projeto desligada
- **WHEN** o projeto não tem a publicação automática ligada
- **THEN** o sistema responde 403 pedindo para ligar em YouTube › Publicação automática (só o dono)

### Requirement: Rotas da automação só com token de servidor
As rotas em /api/automacao/youtube/** MUST aceitar apenas o cabeçalho Authorization com o valor de CONTENTHUB_BOT_TOKEN; login de pessoa não entra. O ContentHub NÃO SHALL falar com o Telegram: a automação busca os avisos e confirma o envio.

#### Scenario: Chamada com sessão de usuário
- **WHEN** alguém logado chama POST /api/automacao/youtube/publicar sem o token de servidor
- **THEN** o pedido é recusado

### Requirement: Política por projeto ligada só pelo dono com declaração
O sistema SHALL mostrar a política e os envios automáticos do projeto a membros, e MUST permitir alterá-la só ao dono. Ligar MUST exigir `declaracao: true` e a conta liberada, gravando versão nova, texto da declaração, nome e e-mail de quem ligou e quando; mudar as horas da prévia com a política ligada SHALL gerar nova versão. Toda alteração é auditada (ligado, desligado ou ajustado).

#### Scenario: Ligar sem declaração
- **WHEN** o dono envia `enabled: true` sem `declaracao: true`
- **THEN** o sistema responde 400 "Para ligar, marque a declaração."

#### Scenario: Prévia muda com a política ligada
- **WHEN** o dono muda `previewHours` de 24 para 12 com a política ligada
- **THEN** a versão da política sobe e a declaração passa a citar 12 h

### Requirement: Cadência padrão e validação dos horários
A política SHALL ter padrões de horário 14:00 para vídeos e Shorts (Brasília), vídeo longo na quinta (dia 4), Shorts em segunda e sábado (1 e 6), Shorts 1, 2 e 3 dias depois do longo e prévia 24 h antes. MUST recusar horário fora de HH:MM, dias da semana fora de 0 a 6, dias dos Shorts fora de 1 a 14 (até 7), prévia fora de 1 a 72 horas e chat do Telegram que não seja número.

#### Scenario: Prévia inválida
- **WHEN** o dono envia `previewHours: 100`
- **THEN** o sistema responde 400 "Prévia: entre 1 e 72 horas antes."

### Requirement: Cálculo do horário de publicação
O horário SHALL vir, nesta ordem, de `publishAt` (ISO com fuso), de `date` (+ `time`) em Brasília, de Short com `after` (ref do longo) + `n` (dia da política) ou, sem nada, da fila: o próximo dia da semana da política, nos próximos 120 dias, sem outro envio automático do mesmo tipo no projeto. O horário MUST ficar depois de agora + horas da prévia + 1 hora de folga e no máximo 180 dias à frente.

#### Scenario: Horário cedo demais
- **WHEN** a automação pede publicação 10 horas à frente com prévia de 24 h
- **THEN** o sistema responde 400 "Horário cedo demais: precisa ser depois de ..."

#### Scenario: Fila
- **WHEN** a automação manda um vídeo longo sem data
- **THEN** o horário é a próxima quinta livre às 14:00 que cabe depois da prévia

### Requirement: Envio automático idempotente e agendado
POST /api/automacao/youtube/publicar SHALL criar um cartão já em Pronto (checklist atribuído à versão da política) e um envio agendado com privacyStatus "private" + publishAt, conteúdo sintético declarado e não feito para crianças, um código curto de 6 caracteres para barrar e o retrato da política. A mesma `ref` MUST devolver o envio existente (200) em vez de criar outro; `ref` usada em outro projeto responde 409. MUST exigir canal ligado com escopo de envio, arquivo de vídeo da organização e ficha de canal no projeto. A criação é auditada.

#### Scenario: Mesma ref de novo
- **WHEN** a automação repete o pedido com uma `ref` já usada no mesmo projeto
- **THEN** o sistema responde 200 com o envio existente e `created: false`

#### Scenario: Projeto sem ficha de canal
- **WHEN** o projeto não tem nenhum YtChannel
- **THEN** o sistema responde 409 pedindo para criar a ficha do canal antes da automação

### Requirement: Arquivo em pedaços pela automação
POST /api/automacao/youtube/partes SHALL receber o vídeo em pedaços de até 4 MB na pasta da organização do projeto e MUST recusar pedaço maior com 413; só funciona com as três chaves ligadas.

#### Scenario: Pedaço grande demais
- **WHEN** o content-length passa de 4 MB
- **THEN** o sistema responde 413 "Pedaço inválido."

### Requirement: Guardas antes e durante o envio automático
Antes do último pedaço, a cada volta, o executor MUST parar sem publicar nada se o envio foi barrado, se alguma chave foi desligada, se não há horário, se já passou a hora da prévia ou se falta menos de 1 hora para publicar. Se o YouTube não devolver o horário de publicação, o envio fica com aviso de ATENÇÃO.

#### Scenario: Envio não terminou antes da prévia
- **WHEN** o envio ainda não começou ou não terminou e chega a hora da prévia
- **THEN** o envio falha com a mensagem de que, para dar tempo de barrar, nada foi publicado

### Requirement: Avisos de prévia e de problema
GET /api/automacao/youtube/avisos SHALL devolver as prévias (envio "enviado", não barrado, com a hora da prévia já chegada e publicação no futuro) e os problemas (falhou, conferir, cancelado sem bloqueio, enviado com aviso, bloqueio manual ou conferir), com o chat da política e texto plano sem markdown. POST com `tipo` "previa" ou "problema" MUST marcar como mandado para não repetir.

#### Scenario: Marcar prévia enviada
- **WHEN** a automação confirma `{ id, tipo: "previa" }`
- **THEN** o envio ganha `previewSentAt` e não volta na lista de prévias

### Requirement: Barrar publicação agendada
Barrar SHALL ser possível pelo código (rota da automação, código de 6 letras/números) ou pelo id (dono no ContentHub). Antes do último pedaço MUST cancelar sem nada ir ao YouTube; depois do envio, com escopo que permita alterar vídeo, SHALL tirar o agendamento e conferir lendo de volta ("barrado" ou "conferir"); sem esse escopo, marca "manual" pedindo para tirar no YouTube Studio. Depois do horário de publicação MUST responder 409. Toda ação é auditada.

#### Scenario: Barrar sem escopo extra
- **WHEN** um envio já enviado é barrado e a conexão não tem escopo de gerenciar vídeo
- **THEN** o bloqueio fica "manual" e a mensagem pede para deixar Privado no YouTube Studio

#### Scenario: Barrar depois do horário
- **WHEN** se tenta barrar um envio "enviado" cujo horário de publicação já passou
- **THEN** o sistema responde 409 "Já passou do horário: o vídeo pode estar público. Tire do ar no YouTube Studio."

### Requirement: Script da automação
O script scripts/yt-auto.mjs SHALL oferecer os comandos publicar (envia em pedaços e cria o envio), avisos (só mostra; com --enviar manda no Telegram e marca) e barrar <código>, lendo CONTENTHUB_URL, CONTENTHUB_BOT_TOKEN e, para --enviar, TELEGRAM_BOT_TOKEN, e MUST encerrar se o token do ContentHub faltar ou for curto.

#### Scenario: Avisos sem --enviar
- **WHEN** se roda `node scripts/yt-auto.mjs avisos`
- **THEN** o script só mostra prévias e problemas pendentes, sem mandar nada
