# Automações do direct e Contatos

## Purpose
Automações do Instagram que reagem a comentários com palavra-chave (resposta pública e DM por private reply) ou a mensagens no direct, com botões de link de clique contado, respostas rápidas, pedido de e-mail/telefone com consentimento explícito, envio para o CRM, modo ensaio, teto de envios por hora e um webhook assinado da Meta que alimenta uma fila processada por um motor no servidor. Inclui a base de Contatos gerada pelas automações (etiquetas, campos, opt-out, exportação CSV e exclusão a pedido pela LGPD) e o redirecionador público de links. Cobre `src/app/api/automacoes/**`, `src/app/api/contatos/**`, `src/app/api/r/[org]/[code]`, `src/app/api/instagram/webhook`, `src/lib/automations/**` e o modelo `Automation`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Chaves de ligar em camadas
O sistema SHALL considerar as automações ligadas somente quando `AUTOMACOES_ENABLED` for `true` no servidor E `Organization.automationsEnabled` for verdadeiro, e cada automação MUST ter ainda `active` e `dryRun` próprios; sem as chaves gerais é possível montar e simular, mas nada é recebido nem enviado.

#### Scenario: Visão geral com chave desligada
- **WHEN** um usuário chama `GET /api/automacoes` numa organização sem `automationsEnabled`
- **THEN** a resposta traz `switch.on: false` com a mensagem de que as automações estão desligadas para a conta, além de `hourlyCap`, contas do Instagram e automações

### Requirement: Criar automação desligada e em ensaio
O sistema SHALL aceitar `POST /api/automacoes` (acesso `org`) com uma conta do Instagram da organização e MUST criar a automação com `active: false` e `dryRun: true` por padrão; pedir `active: true` ou `dryRun: false` na criação MUST ser recusado com 403 para quem não é dono.

#### Scenario: Membro tenta criar ligada
- **WHEN** um membro envia `active: true` na criação
- **THEN** a rota responde 403 "Só o dono da conta liga uma automação."

#### Scenario: Conta de outra organização
- **WHEN** `account` não é uma conta do Instagram da organização
- **THEN** a rota responde 404 "Conta do Instagram"

### Requirement: Validação do conteúdo da automação
O sistema SHALL validar nome (2 a 80), gatilho `comment` ou `dm`, escopo `posts`, `all` ou `next`, até 20 palavras-chave de até 40 caracteres (ou `anyText`), modo de casamento `word`, `contains` ou `exact`, até 3 respostas públicas de 300 caracteres, DM de até 640 caracteres, até 3 botões (2 quando o pedido de contato está ligado), até 13 respostas rápidas e até 10 etiquetas de 30 caracteres, e MUST responder 400 com o campo correspondente quando algo violar essas regras.

#### Scenario: Sem palavra
- **WHEN** `anyText` é falso e não há palavra-chave
- **THEN** a rota responde 400 no campo `keywords`

#### Scenario: Escopo por posts sem post
- **WHEN** o gatilho é comentário com escopo `posts` e nenhum `mediaIds`
- **THEN** a rota responde 400 no campo `mediaIds`

#### Scenario: Botão com link inválido
- **WHEN** um botão `url` traz endereço que não é http(s) com domínio
- **THEN** a rota responde 400 em `dm.buttons.<i>.url`

#### Scenario: Comentário sem resposta nenhuma
- **WHEN** o gatilho é comentário sem DM e sem resposta pública
- **THEN** a rota responde 400 no campo `dm.text`

### Requirement: Ligar, desligar e sair do ensaio só pelo dono
O sistema SHALL permitir `PUT /api/automacoes/[id]` (acesso `org`) para editar, MUST exigir dono para alterar `active` ou `dryRun` (403 para membro), MUST exigir `confirm: true` para sair do ensaio (409 sem ele) e MUST auditar as mudanças (`automacao.ligada_de_verdade`, `automacao.ligada_ensaio`, `automacao.desligada`); `DELETE /api/automacoes/[id]` (acesso `owner`) apaga a automação e seus links, mantendo o histórico de execuções.

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a rota responde 409 no campo `confirm`

#### Scenario: Membro tenta ligar
- **WHEN** um membro envia `active: true` para uma automação desligada
- **THEN** a rota responde 403

### Requirement: Simulação sempre em ensaio
O sistema SHALL aceitar `POST /api/automacoes/simular` com `{ automation, text, username? }` e MUST processar o evento inventado sempre como simulação, sem chamar a Meta, funcionando mesmo com as chaves desligadas, e registrando a execução marcada como simulação.

#### Scenario: Texto vazio
- **WHEN** `text` e `payload` estão vazios
- **THEN** a rota responde 400 no campo `text`

#### Scenario: Simulação que casa
- **WHEN** o texto casa com a palavra da automação
- **THEN** a resposta traz `matched: true` e os passos com status `dry_run` ("Simulação: nada foi enviado.")

### Requirement: Webhook assinado da Meta
O sistema SHALL expor `/api/instagram/webhook` público: `GET` devolve o `hub.challenge` somente com `hub.mode=subscribe` e `hub.verify_token` igual a `IG_WEBHOOK_VERIFY_TOKEN` (mínimo 16 caracteres), senão 403; `POST` MUST responder 503 sem segredo configurado (`IG_WEBHOOK_SECRET` ou `IG_APP_SECRET`), 413 para corpo acima de 512 KB, 401 quando `X-Hub-Signature-256` não confere com o HMAC-SHA256 do corpo cru, e 400 para JSON inválido.

#### Scenario: Assinatura inválida
- **WHEN** o POST chega com assinatura que não confere
- **THEN** a rota responde 401 e soma `badSignature` no contador diário, sem ler o JSON

#### Scenario: Chave do servidor desligada
- **WHEN** a assinatura confere e `AUTOMACOES_ENABLED` não é `true`
- **THEN** a rota responde 200 com os eventos contados como `switchedOff` e nada é guardado

### Requirement: Fila idempotente por organização
Com a chave ligada, o webhook SHALL separar comentários, mensagens, botões e indicações, localizar as organizações ativas com `automationsEnabled` que têm a conta do Instagram conectada, e MUST gravar cada evento com a organização certa, de forma idempotente pela chave do evento, com atraso aleatório de 5 a 40 s para comentários e 1 a 3 s para mensagens.

#### Scenario: Evento repetido
- **WHEN** a Meta reenvia um evento com a mesma chave
- **THEN** ele é contado como `duplicate` e não é gravado de novo

#### Scenario: Conta desconhecida
- **WHEN** o `entry.id` não corresponde a nenhuma conta conectada ativa
- **THEN** os eventos são contados como `unknownAccount`

### Requirement: Motor com trava e novas tentativas
O sistema SHALL processar a fila por um laço no servidor a cada 5 s (somente com `AUTOMACOES_ENABLED`) e por `POST /api/automacoes/worker` (acesso `cron`, só `CRON_TOKEN`), pegando até 50 eventos vencidos por organização com trava atômica (destravando após 5 min), e MUST reagendar erros passageiros da Meta (rede, temporário, limite) em até 3 tentativas, marcando `failed` e registrando uma execução de erro após isso.

#### Scenario: Rotina sem token
- **WHEN** `POST /api/automacoes/worker` é chamado com sessão de usuário mas sem `CRON_TOKEN`
- **THEN** a resposta é 401

#### Scenario: Erro passageiro
- **WHEN** a Meta responde erro de rede ao enviar
- **THEN** o evento volta para `pending` com nova tentativa em cerca de 2 minutos

### Requirement: Teto de envios por hora por conta
O sistema SHALL limitar envios reais por conta e por hora a `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200; valor inválido ou menor que 1 volta para 60), conferindo antes de qualquer envio, e MUST devolver o evento para a fila na hora seguinte (com até 5 min aleatórios) sem gastar tentativa quando o teto for atingido.

#### Scenario: Teto atingido
- **WHEN** a conta já usou todas as vagas da hora e um comentário casa uma automação fora do ensaio
- **THEN** o evento é reagendado para a próxima hora e o número de tentativas não aumenta

#### Scenario: Ensaio não consome teto
- **WHEN** a automação está em `dryRun`
- **THEN** os passos são registrados como `dry_run` sem reservar vaga no teto

### Requirement: Regras de envio da Meta sempre aplicadas
O motor SHALL ignorar comentários da própria conta, MUST enviar private reply somente até 7 dias menos 1 hora após o comentário e uma por comentário, MUST enviar no máximo uma DM por pessoa por post, MUST enviar direct comum só dentro de 24 h da última mensagem recebida da pessoa, e MUST parar de enviar a quem pediu opt-out (palavras como "parar", "sair", "stop", "cancelar").

#### Scenario: Comentário antigo
- **WHEN** o comentário tem mais de 7 dias
- **THEN** o passo `private_reply` é `skipped` com o motivo

#### Scenario: Fora da janela de 24 h
- **WHEN** a DM seria enviada a um contato cuja última mensagem recebida tem mais de 24 h
- **THEN** o passo `dm` é `skipped` e nada sai

#### Scenario: Pessoa pede para parar
- **WHEN** a pessoa manda "parar" no direct
- **THEN** o contato recebe `optOutAt` e nenhuma mensagem automática é enviada a ele depois

### Requirement: Contato guardado só após consentimento
Quando o pedido de contato estiver ligado, o sistema SHALL perguntar o consentimento com o texto configurado (ou o padrão), MUST guardar e-mail ou telefone somente depois de um "sim" explícito, registrando data, texto e versão (hash do texto), e MUST desistir após três respostas inválidas; telefone aceito é brasileiro com DDD, normalizado para `+55`.

#### Scenario: Recusa
- **WHEN** a pessoa responde "não"
- **THEN** `consent.refusedAt` é gravado e nada é guardado

#### Scenario: Três respostas inválidas
- **WHEN** a pessoa envia três e-mails inválidos seguidos
- **THEN** o passo `lead` fica `skipped` com "Três respostas inválidas: desistiu."

### Requirement: Ligar o webhook na conta
O sistema SHALL aceitar `POST /api/automacoes/assinar` (acesso `owner`) para assinar o app nos campos `comments`, `messages`, `messaging_postbacks` e `messaging_referral` da conta, e MUST responder 403 sem fazer nada na Meta quando as chaves gerais estiverem desligadas, auditando `automacao.webhook_assinado` quando executar.

#### Scenario: Chaves desligadas
- **WHEN** o dono chama a rota com `AUTOMACOES_ENABLED` ou a chave da organização desligada
- **THEN** a rota responde 403 terminando em "Nada foi feito na Meta."

### Requirement: Link da DM com clique contado
O sistema SHALL gerar para cada botão de link um código aleatório de 64 bits (novo quando o link muda) e expor `GET /api/r/[org]/[code]` público que soma o clique no link e na automação e redireciona com 302, `Cache-Control: no-store`, `Referrer-Policy: no-referrer` e `X-Robots-Tag: noindex`; com `?k=` de um contato existente MUST registrar o clique na linha do tempo dele, sem dado pessoal na URL.

#### Scenario: Código inexistente
- **WHEN** o código não existe na organização ou não segue o formato `[\w-]{6,20}`
- **THEN** a rota responde 404 "Link não encontrado."

#### Scenario: Clique válido
- **WHEN** o código existe
- **THEN** `clicks` do link e `stats.clicks` da automação aumentam em 1 e a resposta redireciona para o link de destino

### Requirement: Execuções e posts recentes
O sistema SHALL responder `GET /api/automacoes/execucoes` com o log da organização, filtrável por `automation`, `account` e `status` (`done`, `dry_run`, `skipped`, `failed`, `partial`), limitado por `limite` (padrão 100, máximo 200), e `GET /api/automacoes/midias?account=` com até 40 posts sincronizados da conta.

#### Scenario: Limite acima do máximo
- **WHEN** `limite=1000` é enviado
- **THEN** no máximo 200 execuções são devolvidas

### Requirement: Contatos, edição e exportação
O sistema SHALL responder `GET /api/contatos` (acesso `org`) com até 500 contatos filtráveis por `account`, `project`, `tag`, busca `q` (usuário, e-mail ou nome, até 60 caracteres, escapada) e `lead=1`, e com `?formato=csv` MUST exportar CSV UTF-8 com BOM, `Cache-Control: no-store`, prefixando com apóstrofo células que começam com `=`, `+`, `-` ou `@`; `PUT /api/contatos/[id]` SHALL aceitar até 30 etiquetas, até 20 campos com nome `[a-z0-9_]{1,30}` e `optOut`.

#### Scenario: Célula com fórmula
- **WHEN** um contato tem usuário começando com `=`
- **THEN** a célula do CSV sai prefixada com `'`

#### Scenario: Campo com nome inválido
- **WHEN** o `PUT` envia campo com letras maiúsculas
- **THEN** a rota responde 400 no campo `fields`

### Requirement: Exclusão de contato a pedido (LGPD)
O sistema SHALL permitir `DELETE /api/contatos/[id]` somente ao dono (acesso `owner`) e MUST apagar o contato, suas travas de envio, linha do tempo, tarefas, visitante e eventos do site, MUST anonimizar execuções, vendas, Lead Ads e registros de CAPI ligados a ele, e MUST gravar um registro de consentimento `erased` e auditoria `contato.excluido`.

#### Scenario: Exclusão pelo dono
- **WHEN** o dono exclui um contato
- **THEN** as execuções ficam sem usuário e texto, as vendas ficam sem vínculo com `matchedBy: "apagado"` e o contato deixa de existir

#### Scenario: Membro tenta excluir
- **WHEN** um membro chama `DELETE /api/contatos/[id]`
- **THEN** a rota responde 403
