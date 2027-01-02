# Automações do direct do Instagram

## Purpose
Descreve as automações "comentou PALAVRA, recebe resposta pública e DM" e as automações do direct: o webhook público do Instagram, as três chaves de ligação, o modo ensaio, o motor que processa os eventos, as regras de envio da Meta (private reply, janela de 24h, teto por hora, pedido para parar), o pedido de e-mail/telefone com consentimento, os links com clique contado, a simulação e o log de execuções. Código principal: `src/lib/automations/**`, `src/models/Automation.ts`, rotas `src/app/api/instagram/webhook` e `src/app/api/automacoes/**`, e a tela `src/components/automacoes/AutomationsPanel.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Três chaves desligadas por padrão
Nada SHALL ser recebido nem enviado pelas automações sem as três chaves ligadas: `AUTOMACOES_ENABLED=true` no servidor, `automationsEnabled` da organização (ligada pelo administrador) e `active` da automação; cada automação MUST nascer em ensaio (`dryRun`), registrando o que enviaria sem chamar a Meta.

#### Scenario: Chave do servidor desligada
- **WHEN** `AUTOMACOES_ENABLED` não é `true`
- **THEN** o webhook responde 200 sem guardar eventos e o motor não roda

#### Scenario: Automação em ensaio
- **WHEN** uma automação ativa com `dryRun` casa com um comentário
- **THEN** os passos ficam registrados como `dry_run` e nada é enviado à Meta

### Requirement: Webhook público com assinatura conferida
`GET /api/instagram/webhook` MUST devolver o `hub.challenge` só quando `hub.mode=subscribe` e o `hub.verify_token` coincidir com `IG_WEBHOOK_VERIFY_TOKEN` (de 16+ caracteres), senão 403; `POST` MUST responder 503 sem segredo configurado (`IG_WEBHOOK_SECRET` ou `IG_APP_SECRET`), 413 para corpo acima de 512 KB e 401 quando a assinatura `X-Hub-Signature-256` do corpo cru não conferir, antes de ler o JSON.

#### Scenario: Assinatura inválida
- **WHEN** um POST chega com assinatura que não confere com o corpo cru
- **THEN** a resposta é 401, o contador diário de assinaturas ruins sobe e nada é guardado

#### Scenario: Verify token errado
- **WHEN** a Meta verifica com um token diferente do configurado
- **THEN** a resposta é 403

### Requirement: Eventos guardados por organização e idempotentes
O webhook SHALL separar comentários, mensagens, botões e indicações (`referral`) e MUST gravar cada evento apenas para organizações ativas com automações ligadas que tenham a conta do Instagram ativa, de forma idempotente pela chave do evento (id do comentário ou `mid`), com atraso de 5 a 40 s para comentários e 1 a 3 s para mensagens.

#### Scenario: Evento repetido
- **WHEN** a Meta reenvia o mesmo comentário
- **THEN** o segundo evento é contado como duplicado e não é gravado de novo

#### Scenario: Conta desconhecida
- **WHEN** o evento é de uma conta do Instagram que nenhuma organização conectou
- **THEN** ele é contado como conta desconhecida e nada é gravado

### Requirement: Motor com trava atômica e novas tentativas
O motor SHALL processar eventos vencidos por organização com chave ligada, pegando cada um com trava atômica, tanto pelo laço do servidor (a cada 5 s) quanto por `POST /api/automacoes/worker` com o token de rotina; erro passageiro da Meta MUST reagendar o evento, e o teto por hora MUST reagendar para a hora seguinte sem gastar tentativa.

#### Scenario: Teto por hora esgotado
- **WHEN** a conta já usou o teto de envios da hora
- **THEN** o evento volta para `pending` com `runAfter` na hora seguinte

#### Scenario: Falha definitiva
- **WHEN** o evento esgota as tentativas ou dá erro não passageiro
- **THEN** o evento fica `failed` e uma execução com o erro aparece no log

### Requirement: Casamento da palavra e escopo do post
Para comentários, o motor SHALL ignorar comentários da própria conta e escolher a primeira automação ativa (por data de criação) cuja palavra case no modo `word`, `contains` ou `exact` (sem acento, maiúscula ou pontuação) ou que aceite qualquer texto, e cujo escopo valha para o post: posts escolhidos, todos os posts ou o próximo post publicado depois da criação, que fica preso a ele ao casar.

#### Scenario: Palavra com acento e pontuação
- **WHEN** a palavra é "QUERO" e o comentário é "quéro!!"
- **THEN** a automação casa no modo `word`

#### Scenario: Comentário da própria conta
- **WHEN** o autor do comentário é a conta conectada
- **THEN** nada é disparado

### Requirement: Regras de envio da Meta
O motor MUST mandar no máximo uma private reply por comentário e só até 7 dias (com folga de 1h) do comentário, no máximo uma DM por pessoa por post, direct comum só dentro de 24h da última mensagem recebida da pessoa e nunca com tag de mensagem, e MUST respeitar o teto por hora por conta de `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200).

#### Scenario: Comentário antigo
- **WHEN** o comentário tem mais de 7 dias
- **THEN** a private reply é pulada com o motivo registrado

#### Scenario: Fora da janela de 24h
- **WHEN** a DM seria enviada para quem não mandou mensagem nas últimas 24h
- **THEN** o passo fica `skipped` e nada sai

### Requirement: Pedido para parar
Quando a pessoa mandar uma palavra de parada ("parar", "pare", "sair", "stop", "cancelar", "descadastrar" ou "nao quero mais mensagens"), o sistema MUST marcar `optOutAt` no contato, confirmar uma vez e não mandar mais nenhuma mensagem automática a ela.

#### Scenario: Contato parou e comenta de novo
- **WHEN** um contato com `optOutAt` comenta a palavra de uma automação
- **THEN** a execução registra `optout` como pulado e nada é enviado

### Requirement: E-mail ou telefone só depois do consentimento
Com o pedido de contato ligado, o sistema MUST guardar o "sim" com data, texto e versão do texto de consentimento antes de pedir o dado, e SHALL só gravar e-mail ou telefone (Brasil, normalizado em +55) válido depois disso; "não" MUST não guardar nada, e após três respostas inválidas o pedido é abandonado.

#### Scenario: Pessoa recusa
- **WHEN** a pessoa responde "não" ao texto de consentimento
- **THEN** `consent.refusedAt` é registrado e nenhum dado é guardado

#### Scenario: Telefone válido após o sim
- **WHEN** a pessoa autorizou e manda um celular com DDD, com espaço ou hífen (formato "DD 9XXXX-XXXX")
- **THEN** o telefone é guardado normalizado no formato `+55DD9XXXXXXXX` com as etiquetas da automação

### Requirement: Cadastro, validação e permissões das automações
Criar e editar automações SHALL validar os limites (nome, até 20 palavras, até 3 respostas públicas de 300 caracteres, DM de até 640, até 3 botões ou 2 com pedido de contato, links `http(s)` completos) e MUST permitir ligar, desligar e tirar do ensaio só ao dono, exigindo `confirm: true` para sair do ensaio e registrando auditoria da mudança; apagar MUST ser só do dono, remove os links e mantém o histórico de execuções.

#### Scenario: Membro tenta ligar
- **WHEN** um membro envia `active: true`
- **THEN** a rota responde 403

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a rota responde 409 no campo `confirm`

### Requirement: Link da DM com clique contado
Cada botão de link da DM SHALL receber um código próprio e apontar para `/api/r/<organização>/<código>`, que soma o clique no link e na automação e redireciona; trocar o link MUST gerar código novo.

#### Scenario: Link trocado
- **WHEN** a automação é salva com outro endereço no botão
- **THEN** um novo código é criado para contar os cliques do novo link

### Requirement: Simulação, log e assinatura do webhook
`POST /api/automacoes/simular` SHALL rodar a automação com um comentário ou mensagem inventado sempre em ensaio, sem chamar a Meta e com as chaves desligadas; `GET /api/automacoes/execucoes` SHALL listar as execuções da organização (até 200); `POST /api/automacoes/assinar` MUST ser só do dono, exigir as chaves do servidor e da organização ligadas (403 caso contrário) e registrar auditoria.

#### Scenario: Simular com tudo desligado
- **WHEN** a pessoa simula uma automação com as chaves desligadas
- **THEN** a execução aparece marcada como simulação e nada é enviado

#### Scenario: Assinar com chave desligada
- **WHEN** o dono pede para assinar o webhook com as automações desligadas para o cliente
- **THEN** a rota responde 403 e nada é feito na Meta
