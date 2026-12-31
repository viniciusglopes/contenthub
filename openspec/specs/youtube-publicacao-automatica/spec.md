# Publicação automática do YouTube (ES-0369)

## Purpose
Permite que uma automação de servidor (o Billy) envie vídeos e Shorts de um projeto ao YouTube já AGENDADOS
(privado + `publishAt`), sem o checklist humano de cada vídeo, sob uma política ligada pelo dono. Uma prévia fica
disponível `previewHours` antes para ser mandada no Telegram pelo Billy, e a publicação pode ser barrada.
Código em `src/lib/google/auto.ts`, `src/lib/google/auto-guard.ts`, rotas `api/automacao/youtube/*`,
`api/youtube/automatico` e `scripts/yt-auto.mjs`.
Documentado em 26/12/2026 a partir dos commits e7ea395, d65d4ff e e1e9704.

## Requirements

### Requirement: Três chaves ligadas
O sistema MUST exigir, para criar ou continuar qualquer envio automático, as três chaves: `YT_AUTO_PUBLISH_ENABLED=true`
no servidor, `Organization.youtubeConnectEnabled` na conta (organização ativa) e `Project.ytAuto.enabled` no
projeto (projeto ativo).

#### Scenario: Servidor desligado
- **WHEN** a automação chama uma rota de `/api/automacao/youtube/` para um projeto e `YT_AUTO_PUBLISH_ENABLED` não é `true`
- **THEN** o sistema responde 403 com campo `servidor`

#### Scenario: Política desligada no projeto
- **WHEN** a política do projeto não está ligada
- **THEN** o sistema responde 403 com campo `politica` e orienta ligar em YouTube › Publicação automática (só o dono)

#### Scenario: Política desligada no meio do envio
- **WHEN** o executor vai abrir ou continuar a sessão de um envio automático ainda sem o último pedaço e a política, o projeto ou a chave do servidor foram desligados
- **THEN** o envio falha com a mensagem do motivo e nada é enviado ao YouTube

### Requirement: Política por projeto ligada só pelo dono com declaração
O sistema MUST permitir ligar a política só pelo dono (`PUT /api/youtube/automatico`, acesso owner) com
`declaracao: true`, gravando versão (incrementada), texto da declaração, nome e e-mail de quem ligou e quando, e
registrar auditoria `youtube.automatico_ligado`; desligar registra `youtube.automatico_desligado` e ajustes
`youtube.automatico_ajustado`. Mudar `previewHours` com a política ligada MUST gerar nova versão da declaração.
`GET /api/youtube/automatico?project=` (membro da organização) devolve política, estado da chave do servidor e da
conta, se o canal permite barrar depois do envio e os últimos 40 envios automáticos.

#### Scenario: Ligar sem marcar a declaração
- **WHEN** o dono envia `enabled: true` sem `declaracao: true`
- **THEN** o sistema responde 400 "Para ligar, marque a declaração." e não liga

#### Scenario: Membro tenta ligar
- **WHEN** um membro (não dono) chama `PUT /api/youtube/automatico`
- **THEN** a rota recusa por falta de permissão de dono

### Requirement: Validação dos horários e cadência
O sistema SHALL validar `time` e `shortsTime` em HH:MM de Brasília, `longWeekdays`/`shortWeekdays` com números de 0
(domingo) a 6, `shortsDays` com 1 a 7 números entre 1 e 14, `previewHours` inteiro de 1 a 72 e `previewTo` (chat do
Telegram) só com dígitos (5 a 16, sinal opcional). Os padrões são: longo na quinta às 14:00, Shorts na segunda e no
sábado às 14:00, `shortsDays` 1, 2 e 3, prévia 24 h antes (cadência padrão atualizada em 26/12/2026 a partir do
commit d65d4ff).

#### Scenario: Prévia fora do intervalo
- **WHEN** o dono salva `previewHours: 100`
- **THEN** o sistema responde 400 "Prévia: entre 1 e 72 horas antes." com campo `previewHours`

#### Scenario: Política sem configuração
- **WHEN** o projeto nunca salvou horários
- **THEN** a política normalizada usa quinta 14:00 para longos e segunda/sábado 14:00 para Shorts

### Requirement: Token próprio da automação
O sistema MUST aceitar nas rotas `/api/automacao/*` somente `Authorization: Bearer` igual a `CONTENTHUB_BOT_TOKEN`
(mínimo 32 caracteres, comparação em tempo constante), separado do `CRON_TOKEN`; login de usuário não entra nessas
rotas. O proxy deixa passar a requisição com o token e a rota confere de novo. A organização é decidida pelo
projeto pedido.

#### Scenario: Token ausente ou curto
- **WHEN** `CONTENTHUB_BOT_TOKEN` tem menos de 32 caracteres ou o cabeçalho não confere
- **THEN** a rota responde não autorizado

### Requirement: Recebimento do arquivo em pedaços
O sistema SHALL receber o vídeo da automação em `POST /api/automacao/youtube/partes?project=&envio=&de=&total=&name=`,
em pedaços de até 4 MB, na pasta da organização do projeto, só com as três chaves ligadas, devolvendo o próximo
byte ou o arquivo concluído.

#### Scenario: Pedaço grande demais
- **WHEN** o `content-length` passa de 4 MB
- **THEN** o sistema responde 413 "Pedaço inválido."

### Requirement: Criar cartão e envio agendado, idempotente por ref
O sistema MUST, em `POST /api/automacao/youtube/publicar`, validar `ref` (3 a 80 caracteres a-z, 0-9, ponto, hífen,
sublinhado), `kind` (`video` ou `short`), título/descrição/tags nas regras do YouTube, canal ativo com escopo de envio,
arquivo de vídeo da organização e ficha do canal existente; então criar o cartão em "Pronto" (checklist assinado
pela política, com versão e quem ligou) e o envio com `madeForKids: false`, `synthetic: true`, código de 6
caracteres, retrato da política e `previewAt = publishAt - previewHours`. A mesma `ref` MUST devolver o envio existente
com 200 (criado responde 201), e `ref` usada em outro projeto responde 409. Registra auditoria `youtube.envio_automatico`.

#### Scenario: Repetir a mesma ref
- **WHEN** a automação chama publicar de novo com a mesma `ref` no mesmo projeto
- **THEN** o sistema responde 200 com `created: false` e o mesmo envio, sem criar outro

#### Scenario: Projeto sem ficha do canal
- **WHEN** o projeto não tem ficha em YouTube › Canal
- **THEN** o sistema responde 409 pedindo criar a ficha uma vez antes da automação

### Requirement: Cálculo do horário de publicação e fila
O sistema SHALL escolher o horário nesta ordem: `publishAt` ISO com fuso; `date` (+ `time`) em Brasília; Short com
`after` (ref do longo) e `n` (dia `shortsDays[n-1]` depois do longo); sem nada, a FILA: o próximo dia da semana do
tipo (longo ou Short) que ainda não tem envio automático ativo do mesmo tipo no projeto e cabe depois da prévia, em
até 120 dias. Envio barrado ou cancelado libera o dia. O horário MUST ser pelo menos `previewHours` + 1 h depois do
pedido e no máximo 180 dias à frente.

#### Scenario: Horário cedo demais
- **WHEN** a automação pede publicação para daqui a 10 horas com prévia de 24 h
- **THEN** o sistema responde 400 informando o horário mínimo aceito

#### Scenario: Fila de Shorts
- **WHEN** um Short é enviado sem data e a próxima segunda já tem Short automático ativo
- **THEN** o sistema agenda para o próximo dia de Short livre (por exemplo o sábado) no `shortsTime`

#### Scenario: publishAt sem fuso
- **WHEN** `publishAt` não termina em `Z` ou `±HH:MM`
- **THEN** o sistema responde 400 pedindo data, hora e fuso

### Requirement: Vídeo relacionado do Short
O sistema SHALL guardar o vídeo relacionado do Short a partir de `relatedVideoId` (id de 11 caracteres) ou do longo
indicado em `after`, e MUST levá-lo apenas na prévia, porque a Data API não tem esse campo.

#### Scenario: Short de vídeo antigo
- **WHEN** a automação envia `kind: "short"` com `relatedVideoId` válido e sem data
- **THEN** o Short entra na fila de Shorts e a prévia traz o link do vídeo relacionado para marcar no app ou no Studio

### Requirement: Envio ao YouTube agendado e com folga
O sistema MUST enviar o envio automático com `privacyStatus: "private"`, `publishAt`, `selfDeclaredMadeForKids: false`,
`containsSyntheticMedia: true` e `notifySubscribers=false`, e MUST NOT abrir ou continuar a sessão se o envio está
barrado, se já chegou a hora da prévia ou se falta menos de 1 hora para o `publishAt`. Se o YouTube não devolve o
`publishAt` na resposta final, o envio fica com aviso para conferir no Studio.

#### Scenario: Arquivo não subiu até a hora da prévia
- **WHEN** o executor tenta continuar um envio automático depois de `previewAt`
- **THEN** o envio falha com a mensagem de que nada foi publicado e pede agendar de novo

### Requirement: Prévias e avisos buscados pela automação
O sistema SHALL listar em `GET /api/automacao/youtube/avisos` as prévias (envio "enviado", não barrado, prévia ainda
não marcada, `previewAt` já chegou e `publishAt` no futuro) e os problemas (falhou, conferir, cancelado sem barrar,
enviado com erro, barrado como manual/conferir), até 50 de cada, com `chatId` da política e `text` em texto plano
pronto. `POST` com `{ id, tipo: previa|problema }` marca como mandado para não repetir. O ContentHub MUST NOT falar com
o Telegram: quem envia é o script `scripts/yt-auto.mjs avisos --enviar`.

#### Scenario: Marcar prévia mandada
- **WHEN** a automação chama `POST /api/automacao/youtube/avisos` com `tipo: "previa"`
- **THEN** o envio ganha `previewSentAt` e não aparece mais nas prévias

#### Scenario: Tipo inválido
- **WHEN** `tipo` não é `previa` nem `problema`
- **THEN** o sistema responde 400

### Requirement: Barrar publicação
O sistema MUST barrar um envio automático pelo código (`POST /api/automacao/youtube/barrar` com `{ code, por }`,
código de 6 caracteres) ou pela tela (`PUT /api/youtube/envios/[id]` com `acao: "barrar"`, só dono). Antes do último
pedaço cancela e nada vai ao YouTube; depois de enviado, tira o agendamento via `videos.update` quando o canal tem
escopo de gerenciar (confere lendo de volta: `barrado` ou `conferir`); sem esse escopo marca `manual` para tirar no
YouTube Studio. Registra auditoria `youtube.automatico_barrado`.

#### Scenario: Barrar depois do horário
- **WHEN** o envio já está "enviado" e o `publishAt` já passou
- **THEN** o sistema responde 409 avisando que o vídeo pode estar público e deve ser tirado no YouTube Studio

#### Scenario: Canal sem escopo de gerenciar
- **WHEN** o envio já subiu e a conexão não tem `youtube`, `youtube.force-ssl` nem `youtubepartner`
- **THEN** o envio fica com `block: "manual"`, nota para tirar o agendamento no Studio e volta a aparecer nos problemas

#### Scenario: Código repetido
- **WHEN** o código encontra dois envios automáticos
- **THEN** o sistema responde 409 pedindo barrar pelo ContentHub
