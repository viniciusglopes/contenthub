# Publicação automática do YouTube (ES-0369)

Pedido do Vinicius, Telegram 40668-40671 (25/12/2026): "eu preciso que seja tudo automático". O Billy gera o vídeo,
o ContentHub envia AGENDADO e a prévia vai ao Telegram antes. Sem resposta, publica.

## Chaves (todas precisam estar ligadas)

1. Servidor: env `YT_AUTO_PUBLISH_ENABLED=true`.
2. Conta: `Organization.youtubeConnectEnabled` (Admin › Clientes, já existia).
3. Projeto: `Project.ytAuto.enabled`, ligada SÓ pelo dono na aba YouTube › Publicação automática, com a declaração
   marcada. A política ligada substitui o checklist humano de cada vídeo: versão, quem ligou, quando e o texto ficam
   no projeto, em cada envio (`YtUpload.policy`) e na auditoria (`youtube.automatico_ligado`, `youtube.envio_automatico`).

Token da automação: env `CONTENTHUB_BOT_TOKEN` (32+ caracteres), separado do `CRON_TOKEN`. Só abre `/api/automacao/*`.

Barrar depois do envio usa `videos.update`, que exige `youtube.force-ssl` (o `youtube.upload` não basta). Com
`YT_PEDIR_GERENCIAR=true` o "Conectar com Google" pede esse escopo extra; o canal precisa ser reconectado. Sem ele,
barrar um vídeo já enviado vira aviso para tirar o agendamento no YouTube Studio.

## Cadência e fila

Padrão (Vinicius, tg 40712, Midnight Zone em jan/2027): longos segunda e quinta 14h BRT, 2 Shorts por semana
intercalados (quarta e sábado 14h). Tudo configurável por projeto (`time`, `shortsTime`, `longWeekdays`,
`shortWeekdays`, dias 0 = domingo). Envio sem `date`/`publishAt` entra na FILA: o próximo dia da semana do tipo dele
que ainda não tem envio automático ativo no projeto e cabe depois da prévia. Barrado/cancelado libera o dia.

Short de vídeo antigo: `kind: "short"` + `relatedVideoId: "<id do YouTube>"` (ex.: Np4rca5QgVo, vídeo 1 do MZ).
Short do vídeo novo: `after: "<ref do longo>"` (fila de Short) ou `after` + `n` (dias `shortsDays` depois do longo).
A Data API não tem campo de "vídeo relacionado" do Short: ele vai na prévia para marcar no app/Studio.

## O que vai ao YouTube

`videos.insert` com `status: { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true }`
e `notifySubscribers=false`. Doc oficial (lida 25/12/2026): publishAt só com privado e vídeo nunca publicado; horário
no passado publica NA HORA. Por isso:

- horário aceito: pelo menos `previewHours` + 1 h depois do pedido; no máximo 180 dias;
- o envio só começa/continua se a política seguir ligada, nada barrado e ainda não chegou a hora da prévia
  (se o arquivo não subiu até a hora da prévia, o envio falha e nada publica);
- se o YouTube não devolve o `publishAt` na resposta final, o envio fica com aviso para conferir no Studio.

## Rotas da automação (Bearer CONTENTHUB_BOT_TOKEN)

| Rota | Para quê |
| --- | --- |
| `POST /api/automacao/youtube/partes?project=&envio=<32 hex>&de=&total=&name=` | arquivo em pedaços de até 4 MB |
| `POST /api/automacao/youtube/publicar` | `{ project, ref, kind: video\|short, asset, title, description, tags, date (+time) \| publishAt \| after (+n) \| nada = fila, relatedVideoId? }` cria cartão (Pronto, sem checklist humano) e envio agendado; mesma `ref` devolve o mesmo (200) |
| `GET /api/automacao/youtube/avisos` | prévias que já chegaram na hora (`publishAt - previewHours`) e problemas, com `chatId` e `text` prontos |
| `POST /api/automacao/youtube/avisos` | `{ id, tipo: previa\|problema }` marca como mandado |
| `POST /api/automacao/youtube/barrar` | `{ code, por }` (o "barrar <código>" do Telegram) |

Rotas da tela: `GET/PUT /api/youtube/automatico` (política; PUT só dono) e `PUT /api/youtube/envios/[id] {acao:"barrar"}`.

## O ContentHub não fala com o Telegram

Não existe canal de Telegram no ContentHub. Quem manda é o Billy: `scripts/yt-auto.mjs avisos --enviar` (cron a cada
10 min) busca as prévias, manda no chat de cada política pela API do bot e só então marca como mandado. A resposta
"barrar <código>" chega no Billy, que roda `scripts/yt-auto.mjs barrar <código>`.

Script (Node 22, sem dependências): veja o topo de `scripts/yt-auto.mjs`.
