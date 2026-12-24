# Automações do direct do Instagram

## Purpose
Descreve o webhook do Instagram, o motor de automações (comentou palavra → resposta pública + DM; mensagem no direct → resposta), suas regras de segurança e limites, o ensaio e a simulação, os links rastreados e os contatos gerados.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes principais: `src/lib/automations/*`, `src/app/api/instagram/webhook`, `src/app/api/automacoes/*`, `src/app/api/r/[org]/[code]`, `src/app/api/contatos/*`, `src/models/Automation.ts`.

## Requirements

### Requirement: Três chaves de liga/desliga
O sistema SHALL só receber eventos e executar automações quando `AUTOMACOES_ENABLED=true` no servidor E `Organization.automationsEnabled` ligado (só o administrador liga, em Admin › Clientes), e MUST executar apenas automações com `Automation.active=true`; todas nascem desligadas.

#### Scenario: Chave do servidor desligada
- **WHEN** `AUTOMACOES_ENABLED` não é `true`
- **THEN** o webhook responde 200 sem guardar nada (conta `switchedOff`), o motor (`processDue` e o laço de 5 s) não roda

#### Scenario: Chave do cliente desligada
- **WHEN** a organização não tem `automationsEnabled`
- **THEN** os eventos da conta dela não são guardados e a tela mostra que é possível montar e simular, mas nada é recebido nem enviado

#### Scenario: Botão de automação desligada
- **WHEN** chega um clique de botão de uma automação que foi desligada ou apagada
- **THEN** nada é enviado e o passo fica como `skipped`

### Requirement: Verificação do webhook
O sistema SHALL responder ao `GET /api/instagram/webhook` com o `hub.challenge` somente quando `hub.mode=subscribe` e `hub.verify_token` for igual a `IG_WEBHOOK_VERIFY_TOKEN` (comparação em tempo constante), e MUST recusar com 403 se o token configurado tiver menos de 16 caracteres ou o challenge não for alfanumérico de até 128 caracteres.

#### Scenario: Token errado
- **WHEN** o verify token não confere
- **THEN** a resposta é 403 "Token de verificação inválido."

### Requirement: Assinatura e limites do POST do webhook
O sistema SHALL conferir o cabeçalho `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com `IG_WEBHOOK_SECRET`, ou `IG_APP_SECRET` na falta dele) antes de ler o JSON, e MUST recusar corpo acima de 512 KB.

#### Scenario: Sem segredo configurado
- **WHEN** nenhum dos segredos existe
- **THEN** a resposta é 503 "Webhook não configurado."

#### Scenario: Assinatura inválida
- **WHEN** a assinatura falta ou não confere
- **THEN** a resposta é 401, o contador diário `badSignature` sobe e nada é guardado

#### Scenario: Corpo grande ou JSON inválido
- **WHEN** o corpo passa de 512 KB ou não é JSON
- **THEN** a resposta é 413 ou 400, respectivamente

### Requirement: Ingestão idempotente por organização
O sistema SHALL separar comentários, mensagens, postbacks e indicações (referral de anúncio/ig.me) e guardar um `AutomationEvent` por organização que tenha a conta ativa e as automações ligadas, com chave única por evento, e MUST agendar o processamento com atraso aleatório (comentário 5 a 40 s; mensagem 1 a 3 s).

#### Scenario: Evento repetido
- **WHEN** a Meta reenvia o mesmo evento
- **THEN** ele é contado como `duplicate` e não é guardado de novo

#### Scenario: Conta desconhecida
- **WHEN** nenhuma conta ativa tem o `entry.id` informado
- **THEN** o evento conta como `unknownAccount` e não é guardado

#### Scenario: Retenção
- **WHEN** um evento tem mais de 30 dias
- **THEN** ele expira (índice TTL); execuções expiram em 180 dias

### Requirement: Casamento de palavra e escopo do post
O sistema SHALL casar a palavra sem acento, sem maiúscula e sem pontuação, nos modos `word` (padrão), `contains` ou `exact` (ou qualquer texto com `anyText`), usando a primeira automação ativa por data de criação, e MUST respeitar o escopo do comentário: posts escolhidos, todos, ou o próximo post publicado depois de `nextAfter`, ao qual a automação fica presa.

#### Scenario: Próximo post
- **WHEN** chega comentário num post publicado depois de `nextAfter` e a automação ainda não tem post
- **THEN** o post é gravado em `trigger.mediaIds` e só ele passa a valer

#### Scenario: Comentário da própria conta
- **WHEN** o autor é a própria conta (id ou usuário) ou não há autor
- **THEN** nada dispara

### Requirement: Resposta pública e private reply
O sistema SHALL responder publicamente em rodízio entre até 3 textos, uma vez por comentário, e enviar a DM a partir do comentário (private reply) MUST ocorrer só até 7 dias menos 1 hora do comentário, uma por comentário e uma por pessoa por post.

#### Scenario: Comentário antigo
- **WHEN** o comentário tem mais de 7 dias (menos 1h de folga)
- **THEN** a private reply é pulada com o motivo no log

#### Scenario: Mesma pessoa no mesmo post
- **WHEN** a pessoa já recebeu a DM daquele post
- **THEN** a nova DM é pulada

#### Scenario: Erro passageiro da Meta
- **WHEN** o envio falha por rede, instabilidade ou limite
- **THEN** as travas "uma vez só" são liberadas e o evento volta à fila em 2 minutos, até 3 tentativas

### Requirement: Janela de 24h no direct
O sistema SHALL enviar direct comum somente dentro de 24h da última mensagem RECEBIDA da pessoa e MUST nunca usar tag de mensagem para sair da janela.

#### Scenario: Fora da janela
- **WHEN** a última mensagem recebida da pessoa tem mais de 24h
- **THEN** o envio é pulado com "a Meta não permite enviar"

#### Scenario: Mensagem antiga processada depois
- **WHEN** um evento antigo é processado após um mais novo
- **THEN** `lastInboundAt` só avança, nunca recua

### Requirement: Teto por hora por conta
O sistema SHALL limitar envios reais por conta e por hora, separadamente para respostas públicas e DMs, ao valor de `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200, valor inválido vira 60), e MUST conferir o teto antes de qualquer envio.

#### Scenario: Teto atingido
- **WHEN** não há vaga na hora
- **THEN** o evento volta à fila para a hora seguinte (com até 5 min aleatórios) sem gastar tentativa

#### Scenario: Ensaio não conta
- **WHEN** a automação está em ensaio
- **THEN** o envio registrado não consome o teto

### Requirement: Pedido para parar (opt-out)
O sistema SHALL marcar `optOutAt` quando a pessoa manda exatamente uma das palavras de parada (parar, pare, sair, stop, cancelar, descadastrar, "nao quero mais mensagens", sem acento/maiúscula) e MUST não enviar mais nada automático a ela.

#### Scenario: Pediu para parar
- **WHEN** a pessoa manda "PARAR"
- **THEN** recebe uma única confirmação (real só se houver automação ativa fora do ensaio na conta) e comentários/botões seguintes são pulados

#### Scenario: Volta a receber
- **WHEN** quem parou manda de novo a palavra de uma automação de direct
- **THEN** `optOutAt` é limpo e a automação responde

### Requirement: Consentimento antes de guardar e-mail ou telefone
O sistema SHALL pedir consentimento explícito (texto próprio ou padrão com o nome da empresa) antes de pedir o dado, e MUST só guardar e-mail ou telefone válidos depois do "sim", registrando data, texto e versão (hash do texto).

#### Scenario: Não autoriza
- **WHEN** a pessoa responde "não"
- **THEN** grava `consent.refusedAt`, avisa que nada foi guardado e encerra o pedido

#### Scenario: Resposta confusa
- **WHEN** a resposta ao consentimento não é sim nem não
- **THEN** pergunta de novo uma vez; na segunda, desiste sem guardar

#### Scenario: Dado inválido
- **WHEN** o e-mail ou telefone (Brasil, DDD + 10/11 dígitos) é inválido
- **THEN** pede de novo até 2 vezes; na terceira inválida, desiste

#### Scenario: Pedido vencido
- **WHEN** o pedido pendente tem mais de 24h
- **THEN** ele é descartado

### Requirement: Ensaio, permissões e auditoria
O sistema SHALL criar automações em ensaio (`dryRun=true`) e desligadas, registrando no log o que seria enviado sem chamar a Meta, e MUST permitir que só o dono (`canManage`) ligue/desligue ou tire do ensaio, exigindo `confirm: true` para sair do ensaio.

#### Scenario: Membro tenta ligar
- **WHEN** quem não é dono envia `active` ou `dryRun: false`
- **THEN** a resposta é 403

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a resposta é 409 no campo `confirm`

#### Scenario: Mudança de estado
- **WHEN** `active` ou `dryRun` mudam
- **THEN** grava auditoria `automacao.ligada_de_verdade`, `automacao.ligada_ensaio` ou `automacao.desligada`

#### Scenario: Apagar
- **WHEN** o dono chama `DELETE /api/automacoes/[id]`
- **THEN** a automação e seus links somem; as execuções ficam

### Requirement: Validação da automação
O sistema SHALL validar o cadastro (`cleanAutomation`) e MUST recusar com 400 no campo: nome com menos de 2 ou mais de 80 caracteres, sem palavra (a menos de `anyText`), mais de 20 palavras ou palavra acima de 40 caracteres, comentário em "posts escolhidos" sem post, mais de 3 respostas públicas (300 caracteres cada), DM acima de 640, mais de 3 botões (2 se o pedido de contato estiver ligado), link que não seja http(s) completo, mais de 13 respostas rápidas, mais de 10 etiquetas.

#### Scenario: Comentário sem resposta nem DM
- **WHEN** a automação de comentário não tem resposta pública nem texto de DM
- **THEN** a resposta é 400 pedindo uma das duas

### Requirement: Simulação
O sistema SHALL testar uma automação em `POST /api/automacoes/simular` com comentário ou mensagem inventados, sempre em ensaio, mesmo com as chaves desligadas, e MUST nunca chamar a Meta nem gravar travas ou contatos na simulação.

#### Scenario: Simular
- **WHEN** o usuário simula um texto
- **THEN** a execução fica no log marcada `simulated: true` e a resposta traz se casou, a nota e os passos

### Requirement: Assinar o webhook na conta
O sistema SHALL permitir `POST /api/automacoes/assinar` só ao dono e MUST exigir as chaves do servidor e do cliente ligadas antes de chamar `subscribed_apps` na Meta com os campos comments, messages, messaging_postbacks e messaging_referral.

#### Scenario: Chave desligada
- **WHEN** alguma chave está desligada
- **THEN** a resposta é 403 e nada é feito na Meta; com sucesso, grava auditoria `automacao.webhook_assinado`

### Requirement: Links rastreados
O sistema SHALL trocar o link de cada botão da DM por `/api/r/<org>/<código>` (código aleatório de 64 bits, novo quando o link muda, requer `APP_URL`), e a rota pública MUST somar o clique e redirecionar com 302 só para código existente na organização e URL http(s).

#### Scenario: Código inexistente
- **WHEN** o código não existe naquela organização ou tem formato inválido
- **THEN** a resposta é 404 "Link não encontrado."

#### Scenario: Clique com chave do contato
- **WHEN** a URL traz `?k=` com a chave opaca de um contato
- **THEN** o clique entra na linha do tempo do contato, sem dado pessoal na URL

### Requirement: Contatos e exclusão LGPD
O sistema SHALL listar contatos da organização em `GET /api/contatos` (até 500, filtros por conta, projeto, etiqueta, busca e `lead=1`) com exportação CSV protegida contra fórmula, e MUST permitir exclusão a pedido (`DELETE /api/contatos/[id]`) só ao dono, apagando o contato e seus vínculos.

#### Scenario: Exportar CSV
- **WHEN** `?formato=csv`
- **THEN** devolve CSV UTF-8 com BOM e células iniciadas por `=`, `+`, `-` ou `@` prefixadas com apóstrofo

#### Scenario: Excluir contato
- **WHEN** o dono exclui um contato
- **THEN** usuário e texto saem das execuções, travas, linha do tempo, tarefas e rastreamento do site são apagados, vendas ficam sem vínculo, um `ConsentLog` "erased" e a auditoria `contato.excluido` são gravados

#### Scenario: Edição de campos
- **WHEN** `PUT /api/contatos/[id]` traz mais de 30 etiquetas ou mais de 20 campos ou nome de campo fora de `[a-z0-9_]{1,30}`
- **THEN** a resposta é 400
