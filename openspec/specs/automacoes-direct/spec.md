# Automações do Direct (Instagram)

## Purpose
Responder automaticamente a comentários e mensagens do Instagram (resposta pública, DM com botões, pedido de e-mail/telefone com consentimento e envio ao CRM), recebendo eventos pelo webhook da Meta e executando-os num motor com travas e limites. Código em `src/app/api/instagram/webhook`, `src/app/api/automacoes/*`, `src/app/api/r/[org]/[code]` e `src/lib/automations/*`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Três chaves de liga/desliga, desligadas por padrão
O sistema SHALL só receber e enviar de verdade quando as três chaves estiverem ligadas: a env `AUTOMACOES_ENABLED=true` (servidor), `Organization.automationsEnabled` (ligada pelo administrador) e `Automation.active`; além disso `Automation.dryRun` (ensaio) MUST nascer ligado (`src/lib/automations/switches.ts`, `crud.ts`).

#### Scenario: Chave do servidor desligada
- **WHEN** `AUTOMACOES_ENABLED` não é `"true"`
- **THEN** o webhook conta os eventos como `switchedOff` e não grava nada, e `processDue` devolve `enabled: false` sem processar

#### Scenario: Organização sem automações ligadas
- **WHEN** `GET /api/automacoes` é chamado por uma organização com `automationsEnabled` diferente de `true`
- **THEN** a resposta traz `switch.on = false` e a mensagem de que é possível montar e simular, mas nada é recebido nem enviado

#### Scenario: Nova automação
- **WHEN** uma automação é criada via `POST /api/automacoes` sem `active`/`dryRun`
- **THEN** ela é salva com `active: false` e `dryRun: true`

### Requirement: Webhook do Instagram verificado e assinado
O sistema SHALL expor `GET/POST /api/instagram/webhook` como rota pública, devolvendo o `hub.challenge` só quando `hub.mode=subscribe` e o `hub.verify_token` coincidir com `IG_WEBHOOK_VERIFY_TOKEN` (mínimo 16 caracteres), e MUST conferir a assinatura `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com `IG_WEBHOOK_SECRET` ou `IG_APP_SECRET`) antes de ler o JSON (`src/lib/automations/webhook.ts`).

#### Scenario: Segredo não configurado
- **WHEN** chega um POST e nenhum segredo está configurado
- **THEN** a rota responde 503 "Webhook não configurado."

#### Scenario: Corpo grande ou assinatura errada
- **WHEN** o corpo passa de 512 KB
- **THEN** a rota responde 413
- **WHEN** a assinatura não confere
- **THEN** a rota responde 401, soma `badSignature` no contador diário (`WebhookDaily`) e não processa o corpo

#### Scenario: Verificação com token errado
- **WHEN** o GET chega com `hub.verify_token` diferente
- **THEN** a rota responde 403 "Token de verificação inválido."

### Requirement: Ingestão idempotente por organização
O sistema SHALL separar do corpo os eventos de `comments`, `messages`, `messaging_postbacks` e `messaging_referral` e gravar um `AutomationEvent` por organização que tenha a conta Instagram ativa conectada e esteja com `active` e `automationsEnabled`, de forma idempotente pela chave do evento, com atraso aleatório de 5 a 40 s para comentários e 1 a 3 s para mensagens (`ingest`, `parseWebhook`, `defaultDelay`).

#### Scenario: Evento repetido
- **WHEN** a Meta reenvia um evento com a mesma chave (id do comentário ou `mid`)
- **THEN** o índice único rejeita a gravação e o evento é contado como `duplicate`

#### Scenario: Conta desconhecida
- **WHEN** o `entry.id` não corresponde a nenhuma conta Instagram ativa
- **THEN** os eventos são contados como `unknownAccount` e nada é gravado

### Requirement: Motor com fila, trava e novas tentativas
O sistema SHALL processar os eventos vencidos por organização com trava atômica (`status: processing`, trava expirada após 5 minutos), num laço interno a cada 5 s iniciado em `src/instrumentation.ts` e também por `POST /api/automacoes/worker` (acesso `cron`, máx. 120 s), MUST reagendar erros passageiros da Meta em 2 minutos até 3 tentativas e registrar falha definitiva em `AutomationRun` (`src/lib/automations/engine.ts`).

#### Scenario: Erro passageiro da Meta
- **WHEN** o envio falha com erro de tipo `rede`, `temporario` ou `limite`
- **THEN** a trava "uma vez só" é liberada e o evento volta a `pending` com nova tentativa em cerca de 2 minutos

#### Scenario: Três falhas
- **WHEN** o evento falha pela terceira tentativa
- **THEN** ele fica `failed` e uma execução com passo `erro` aparece no log de execuções

### Requirement: Casamento por palavra e escopo do post
O sistema SHALL escolher a primeira automação ativa (ordem de criação) cujo gatilho case com o texto, sem acento, maiúscula ou pontuação, nos modos `word`, `contains` ou `exact` (ou `anyText`), e, para comentários, cujo escopo case com o post: `all`, `posts` (lista de `mediaIds`) ou `next` (primeiro post publicado depois de `nextAfter`, que fica preso a ele) (`match.ts`, `scopeMatches`).

#### Scenario: Comentário da própria conta
- **WHEN** o autor do comentário é a própria conta conectada (id ou username)
- **THEN** nada é disparado e o evento termina com a nota de comentário da própria conta

#### Scenario: Escopo próximo post
- **WHEN** uma automação `next` casa com um post publicado depois de `nextAfter`
- **THEN** o id desse post é gravado em `trigger.mediaIds` e posts seguintes não casam mais

### Requirement: Limites da Meta para resposta e DM
O sistema SHALL enviar private reply só até 7 dias menos 1 hora após o comentário, uma vez por comentário e uma DM por pessoa por post (chaves em `AutomationLedger`), e MUST enviar DM comum apenas dentro de 24 h da última mensagem recebida da pessoa, sem usar tag de mensagem (`withinPrivateReplyWindow`, `withinMessagingWindow`, `Exec.send`).

#### Scenario: Comentário antigo
- **WHEN** o comentário tem mais de 7 dias (menos 1 h de folga)
- **THEN** o passo `private_reply` fica `skipped` com o motivo

#### Scenario: Fora da janela de 24h
- **WHEN** uma DM precisa ser enviada e a última mensagem recebida da pessoa foi há mais de 24 h (ou nunca)
- **THEN** o passo `dm` fica `skipped` e nada é enviado

#### Scenario: Pessoa já recebeu DM do post
- **WHEN** a mesma pessoa comenta de novo no mesmo post
- **THEN** o passo `private_reply` fica `skipped` com "Essa pessoa já recebeu a DM deste post."

### Requirement: Teto de envios por hora por conta
O sistema SHALL limitar envios reais por conta e por hora, separados em respostas públicas e DMs, ao valor de `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200), e MUST reagendar o evento para a hora seguinte sem gastar tentativa quando o teto estiver esgotado (`hourlyCap`, `Exec.reserve`, `AutomationCounter`).

#### Scenario: Teto atingido
- **WHEN** o contador da hora já chegou ao teto
- **THEN** o evento volta a `pending` para a hora seguinte (com até 5 min aleatórios) e `attempts` não aumenta

#### Scenario: Ensaio não conta
- **WHEN** a automação está em `dryRun`
- **THEN** o passo é registrado como `dry_run` e o contador da hora não é incrementado

### Requirement: Pedido para parar (opt-out)
O sistema SHALL marcar `optOutAt` no contato quando a mensagem, normalizada, for exatamente uma das palavras de parada (`parar`, `pare`, `sair`, `stop`, `cancelar`, `descadastrar`, `nao quero mais mensagens`) e MUST não enviar mais nada automático a esse contato, exceto quando ele mandar de novo a palavra-chave de uma automação de DM (`isOptOut`, `onMessage`, `onComment`).

#### Scenario: Pessoa pede para parar
- **WHEN** a pessoa manda "PARAR" no direct
- **THEN** `optOutAt` é gravado, a pendência é limpa e uma confirmação é enviada (ou ensaiada, se não há automação ativa fora do ensaio)

#### Scenario: Comentário de quem parou
- **WHEN** um contato com `optOutAt` comenta uma palavra-chave
- **THEN** a execução é salva com passo `optout` `skipped` e nenhuma resposta sai

#### Scenario: Volta a receber
- **WHEN** um contato com `optOutAt` manda a palavra-chave de uma automação de DM
- **THEN** `optOutAt` volta a `null` e a automação responde normalmente

### Requirement: Coleta de e-mail/telefone só com consentimento
O sistema SHALL, com `ask.enabled`, pedir primeiro o consentimento com texto próprio ou padrão e respostas rápidas "Sim, autorizo"/"Não", e MUST guardar e-mail ou telefone apenas depois do "sim", registrando data, texto e versão (`v-` + hash do texto) em `Contact.consent` (`askConsent`, `consentYes`, `handlePending`).

#### Scenario: Recusa
- **WHEN** a pessoa responde "Não"
- **THEN** `consent.refusedAt` é gravado, a pendência é limpa e nada é guardado

#### Scenario: Valor inválido
- **WHEN** após o "sim" a pessoa manda e-mail ou telefone inválido
- **THEN** o sistema pede de novo até 2 vezes e, na terceira resposta inválida, desiste sem guardar

#### Scenario: Pendência vencida
- **WHEN** a resposta chega mais de 24 h depois do pedido
- **THEN** a pendência é descartada antes de tratar a mensagem

### Requirement: Edição, ensaio e permissões
O sistema SHALL validar e normalizar a automação (limites de `LIMITS` em `match.ts`: até 20 palavras, 3 respostas públicas em rodízio, 3 botões, 13 respostas rápidas, DM até 640 caracteres) e MUST permitir que só o dono (`session.canManage`) ligue, desligue ou tire do ensaio, exigindo `confirm: true` para sair do ensaio, com registro de auditoria (`PUT /api/automacoes/[id]`, `updateAutomation`); apagar é só do dono (`DELETE`) e remove os links rastreados, mantendo as execuções.

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a rota responde 409 pedindo confirmação

#### Scenario: Membro tenta ligar
- **WHEN** um usuário sem `canManage` tenta mudar `active`
- **THEN** a rota responde 403

### Requirement: Simulação, execuções, mídias e assinatura do webhook
O sistema SHALL oferecer `POST /api/automacoes/simular`, que roda a automação com um comentário/mensagem inventado sempre em modo simulação, sem chamar a Meta e mesmo com as chaves desligadas; `GET /api/automacoes/execucoes` (log filtrável por automação, conta e status, até 200); `GET /api/automacoes/midias` (até 40 posts sincronizados da conta); e MUST permitir `POST /api/automacoes/assinar` (assinatura dos campos do webhook na conta, escrita na Meta) apenas ao dono e com as chaves do servidor e da organização ligadas.

#### Scenario: Simular com chaves desligadas
- **WHEN** um usuário simula uma automação com `AUTOMACOES_ENABLED` desligada
- **THEN** a resposta mostra os passos como `dry_run` e o registro fica marcado `simulated`

#### Scenario: Assinar com chave desligada
- **WHEN** o dono chama `/api/automacoes/assinar` e a organização não tem `automationsEnabled`
- **THEN** a rota responde 403 e nada é feito na Meta

### Requirement: Link rastreado da DM
O sistema SHALL trocar cada botão de link da DM por `/api/r/<org>/<código>` (código aleatório de 64 bits, novo a cada troca de URL, base `APP_URL`) e a rota pública `GET /api/r/[org]/[code]` MUST somar o clique no link e na automação e redirecionar com 302, `no-store`, `no-referrer` e `noindex`; o parâmetro opcional `k` (chave opaca do contato) registra o clique na linha do tempo do lead (`src/lib/automations/links.ts`).

#### Scenario: Código válido
- **WHEN** alguém abre um link rastreado existente
- **THEN** `clicks` e `stats.clicks` aumentam e a resposta é um 302 para a URL http(s) cadastrada

#### Scenario: Código inexistente
- **WHEN** o código não existe na organização ou tem formato inválido
- **THEN** a rota responde 404 "Link não encontrado."
