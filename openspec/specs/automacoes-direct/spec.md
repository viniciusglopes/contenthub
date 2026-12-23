# Automações do direct (Instagram)

## Purpose
Recebe eventos do Instagram (comentários, mensagens, botões e indicações de anúncio/link ig.me) por webhook assinado, guarda-os por organização e os processa num motor que responde publicamente, manda DM (private reply ou direct na janela de 24h), pede e-mail/telefone com consentimento LGPD, põe etiquetas e envia o contato ao CRM. Inclui CRUD das automações, simulação, log de execuções, link com clique contado e gestão de contatos (etiquetas, opt-out, exportação CSV e exclusão a pedido).
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Chaves liga/desliga em três níveis
O sistema MUST só receber e enviar eventos de automação quando a variável `AUTOMACOES_ENABLED` for `true` E a organização tiver `automationsEnabled` ligado (só o administrador liga); cada automação ainda tem `active` e `dryRun` (ensaio, ligado por padrão).

#### Scenario: Servidor desligado
- **WHEN** chega um POST válido no webhook com `AUTOMACOES_ENABLED` diferente de `true`
- **THEN** a rota responde 200 com `switchedOff` igual ao número de eventos e nada é guardado
- **AND** o motor (`processDue`) devolve `enabled: false` sem processar organização alguma

#### Scenario: Cliente desligado
- **WHEN** a conta do Instagram do evento pertence a uma organização com `automationsEnabled` falso ou inativa
- **THEN** o evento é contado como `switchedOff` e não é gravado para essa organização
- **AND** a tela mostra a mensagem de que é possível montar e simular, mas nada é recebido nem enviado

### Requirement: Verificação do webhook pela Meta
O sistema MUST responder ao GET de `/api/instagram/webhook` com o `hub.challenge` somente quando `hub.mode=subscribe`, o `hub.verify_token` coincidir com `IG_WEBHOOK_VERIFY_TOKEN` (com ao menos 16 caracteres, comparado em tempo constante) e o challenge casar com `^[\w.-]{1,128}$`.

#### Scenario: Token errado
- **WHEN** a Meta (ou qualquer um) chama o GET com um token diferente
- **THEN** a rota responde 403 "Token de verificação inválido."

#### Scenario: Token certo
- **WHEN** o GET traz modo, token e challenge válidos
- **THEN** a rota devolve o challenge em texto puro com status 200

### Requirement: Assinatura e tamanho do corpo do webhook
O sistema MUST conferir o cabeçalho `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com `IG_WEBHOOK_SECRET` ou, na falta, `IG_APP_SECRET`) antes de ler o JSON, e recusar corpos acima de 512 KB.

#### Scenario: Segredo não configurado
- **WHEN** nenhuma das variáveis de segredo existe
- **THEN** o POST responde 503 "Webhook não configurado."

#### Scenario: Assinatura inválida
- **WHEN** o cabeçalho falta ou não confere
- **THEN** o POST responde 401, soma `badSignature` no contador diário (`WebhookDaily`) e nada é guardado

#### Scenario: Corpo grande ou JSON quebrado
- **WHEN** o `content-length` ou o corpo lido passa de 512 KB
- **THEN** a resposta é 413
- **AND** um corpo assinado mas que não é JSON recebe 400

### Requirement: Separação e gravação idempotente dos eventos
O sistema MUST aceitar só corpos com `object: "instagram"`, separar comentários (`changes` com field `comments`), mensagens, postbacks e indicações (`messaging` ou `changes` de `messages`, `messaging_postbacks`, `messaging_referral`) e gravar cada evento uma vez por organização que tenha a conta ativa, com chave única (`c:`, `m:`, `p:`, `r:`) e atraso aleatório de 5 a 40 s para comentários e 1 a 3 s para mensagens.

#### Scenario: Evento repetido pela Meta
- **WHEN** o mesmo comentário chega duas vezes
- **THEN** a segunda gravação é contada como `duplicate` e não cria outro evento

#### Scenario: Conta desconhecida
- **WHEN** o `entry.id` não corresponde a nenhuma conta do Instagram ativa
- **THEN** os eventos são contados como `unknownAccount` e nada é gravado
- **AND** entradas com id fora de `^\d{5,30}$` são ignoradas

### Requirement: Fila do motor com trava, novas tentativas e teto
O sistema MUST processar os eventos vencidos por organização ligada com trava atômica (até 50 por organização por rodada, trava expira em 5 minutos), repetir erros passageiros da Meta (rede, temporário, limite) em 2 minutos até 3 tentativas e marcar `failed` depois disso, registrando a falha no log de execuções.

#### Scenario: Erro passageiro
- **WHEN** a Meta devolve erro de rede na primeira tentativa
- **THEN** o evento volta a `pending` com `runAfter` em 2 minutos e a trava "uma vez só" é liberada

#### Scenario: Rodada por rotina
- **WHEN** `POST /api/automacoes/worker` é chamado com `Authorization: Bearer` do `CRON_TOKEN`
- **THEN** roda `processDue` e devolve organizações, processados, adiados e falhos
- **AND** sem o token de rotina a rota é recusada; além disso o servidor roda o mesmo laço a cada 5 s

### Requirement: Teto de envios por hora por conta
O sistema MUST limitar envios reais por conta e por hora, separados em respostas públicas e DMs, ao valor de `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200, valor inválido volta a 60); ensaio e simulação não contam.

#### Scenario: Teto atingido
- **WHEN** uma automação real casa e a conta já usou todas as vagas da hora
- **THEN** o evento volta para a fila para a hora seguinte (com até 5 minutos de folga aleatória) sem gastar tentativa

### Requirement: Disparo por comentário
O sistema MUST, ao receber comentário, ignorar comentários da própria conta ou sem autor, escolher a primeira automação ativa de gatilho `comment` (por data de criação) cuja palavra-chave case (modos `word`, `contains`, `exact`, sem acento, maiúscula ou pontuação, ou `anyText`) e cujo escopo case (`posts`, `all` ou `next`), e executar resposta pública em rodízio, private reply, etiquetas e passo de CRM.

#### Scenario: Próximo post
- **WHEN** a automação tem escopo `next` e chega comentário num post publicado depois de `nextAfter`
- **THEN** a automação casa e fica presa a esse post (grava o `mediaId` em `trigger.mediaIds`)

#### Scenario: Comentário do próprio perfil
- **WHEN** o autor do comentário é a própria conta conectada
- **THEN** nada dispara e o evento fica com a nota de comentário ignorado

### Requirement: Regras de envio da Meta sempre aplicadas
O sistema MUST, inclusive em ensaio, permitir private reply só até 7 dias menos 1 hora após o comentário, uma resposta pública e uma DM por comentário, uma DM por pessoa por post, e direct comum só dentro de 24h da última mensagem RECEBIDA da pessoa, sem usar tag de mensagem.

#### Scenario: Comentário antigo
- **WHEN** o comentário tem mais de 7 dias
- **THEN** o passo `private_reply` fica `skipped` com o motivo explicado

#### Scenario: Fora da janela de 24h
- **WHEN** uma DM comum precisaria sair para quem não mandou mensagem nas últimas 24h
- **THEN** o passo fica `skipped` e nada é enviado

#### Scenario: Mesma pessoa, mesmo post
- **WHEN** a pessoa comenta de novo no mesmo post
- **THEN** a DM é pulada com "Essa pessoa já recebeu a DM deste post."

### Requirement: Disparo por direct, botões e respostas rápidas
O sistema MUST tratar mensagens recebidas (ignorando ecos e mensagens da própria conta), abrindo ou renovando a janela de 24h, e responder a postbacks e respostas rápidas pelo payload (`b:`, `q:`, `ask:`, `ask-yes:`, `ask-no:`) com o texto e a etiqueta configurados; botão de automação apagada ou desligada não age mais.

#### Scenario: Palavra no direct
- **WHEN** a pessoa manda uma mensagem que casa com uma automação ativa de gatilho `dm`
- **THEN** a DM configurada é enviada (template de botões se houver botões, até 3; até 13 respostas rápidas), as etiquetas são aplicadas e o passo de CRM roda

#### Scenario: Botão de automação desligada
- **WHEN** chega o postback de um botão cuja automação não está mais ativa
- **THEN** o passo fica `skipped` com "Botão de uma automação que não existe mais ou está desligada."

### Requirement: Opt-out
O sistema MUST parar todo envio automático para quem mandar exatamente uma das palavras de parada (parar, pare, sair, stop, cancelar, descadastrar, "nao quero mais mensagens", sem acento/maiúscula), e voltar a enviar só se a pessoa mandar de novo a palavra de uma automação de direct.

#### Scenario: Pessoa pede para parar
- **WHEN** a mensagem é "PARAR"
- **THEN** o contato recebe `optOutAt`, o pedido pendente é descartado e sai uma confirmação (real só se existir alguma automação ativa fora do ensaio na conta)
- **AND** comentários seguintes geram execução com passo `optout` `skipped`

### Requirement: Consentimento antes de guardar e-mail ou telefone
O sistema MUST guardar e-mail ou telefone somente depois de um "sim" explícito ao texto de consentimento, registrando data, texto, versão (`v-` + 10 primeiros hex do SHA-256 do texto) e automação; o pedido pendente expira em 24h.

#### Scenario: Pessoa autoriza e informa e-mail válido
- **WHEN** a pessoa toca "Sim, autorizo" (ou responde sim, s, autorizo, pode, ok) e depois manda um e-mail válido
- **THEN** o e-mail é guardado com as etiquetas da automação, o passo `lead` fica `done` e sai o agradecimento

#### Scenario: Pessoa recusa ou não responde claro
- **WHEN** a pessoa responde "não"
- **THEN** grava `consent.refusedAt`, nada é guardado e ela recebe "Tudo bem! Não guardei nenhum dado seu."
- **AND** resposta não entendida gera uma nova pergunta só uma vez; depois disso desiste

#### Scenario: Valor inválido
- **WHEN** a pessoa manda e-mail ou telefone inválido (telefone do Brasil com DDD 11-99, 10 ou 11 dígitos, celular começando com 9)
- **THEN** o sistema pede de novo até 2 vezes e, na terceira resposta inválida, desiste

### Requirement: Indicação de anúncio e link ig.me
O sistema MUST registrar a indicação (`referral`) de anúncio clique-para-direct ou link ig.me como toque de atribuição do contato, definir a origem (`ig_ad` ou `ig_link`) se ele ainda não tiver uma e completar campanha e conjunto quando o anúncio já estiver sincronizado no Tráfego.

#### Scenario: Chegou pelo anúncio
- **WHEN** a mensagem traz `referral` com `ad_id` numérico
- **THEN** o contato ganha origem `ig_ad` e um evento "Chegou pelo anúncio" na linha do tempo

### Requirement: Cadastro e validação de automações
O sistema MUST validar automações com os limites: nome 2 a 80 caracteres, até 20 palavras-chave de até 40 caracteres (ou `anyText`), até 3 respostas públicas de até 300, DM até 640, até 3 botões (2 se o pedido de contato estiver ligado) com título até 20, até 13 respostas rápidas, até 10 etiquetas de até 30, texto de consentimento até 600 e até 50 posts; links de botão só `http`/`https` com domínio.

#### Scenario: Escopo de posts sem post
- **WHEN** uma automação de comentário com escopo `posts` é salva sem nenhum post
- **THEN** a resposta é 400 no campo `mediaIds`

#### Scenario: Automação sem conteúdo
- **WHEN** uma automação de comentário não tem resposta pública nem DM
- **THEN** a resposta é 400 "Escreva a resposta pública, a DM, ou as duas."

### Requirement: Permissões para ligar e sair do ensaio
O sistema MUST criar automações desligadas e em ensaio por padrão, permitir só ao dono (ou administrador) ligar, desligar ou tirar do ensaio, exigir `confirm: true` para sair do ensaio e registrar auditoria nessas mudanças; apagar automação e assinar o webhook também são só do dono.

#### Scenario: Membro tenta ligar
- **WHEN** um membro sem gestão envia `active: true` ou `dryRun: false`
- **THEN** a resposta é 403

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a resposta é 409 no campo `confirm`

#### Scenario: Apagar automação
- **WHEN** o dono chama `DELETE /api/automacoes/[id]`
- **THEN** a automação e seus links rastreados são apagados e o histórico de execuções permanece

### Requirement: Simulação
O sistema MUST permitir testar uma automação em `POST /api/automacoes/simular` com comentário ou mensagem inventada, sempre em ensaio, sem chamar a Meta, sem gravar contato nem travas, mesmo com as chaves desligadas, e registrar a execução marcada como simulação.

#### Scenario: Simular sem texto
- **WHEN** a simulação é pedida sem texto nem payload
- **THEN** a resposta é 400 no campo `text`

#### Scenario: Simulação bem-sucedida
- **WHEN** o texto casa com a automação
- **THEN** a resposta traz `matched: true` e os passos com status `dry_run`

### Requirement: Log de execuções e posts da conta
O sistema MUST listar execuções em `GET /api/automacoes/execucoes` filtrando por automação, conta e status (`done`, `dry_run`, `skipped`, `failed`, `partial`), limitado a 200 (padrão 100), e listar em `GET /api/automacoes/midias` os 40 posts mais recentes já sincronizados da conta.

#### Scenario: Filtro com id inválido
- **WHEN** o parâmetro `automation` não é um id válido
- **THEN** a resposta é 404 "Automação"

### Requirement: Assinatura do webhook na conta
O sistema MUST, em `POST /api/automacoes/assinar`, assinar os campos `comments`, `messages`, `messaging_postbacks` e `messaging_referral` na conta do Instagram somente para o dono e com as chaves global e do cliente ligadas, registrando auditoria.

#### Scenario: Chave desligada
- **WHEN** o dono pede a assinatura com automações desligadas para o cliente
- **THEN** a resposta é 403 com a mensagem da chave e "Nada foi feito na Meta."

### Requirement: Link com clique contado
O sistema MUST gerar um código aleatório (64 bits) por botão de link, trocando o código quando o link muda, e em `GET /api/r/[org]/[code]` somar o clique no link e na automação e redirecionar com 302 (`no-store`, `no-referrer`, `noindex`) só para endereços `http`/`https`; o parâmetro `k` (chave opaca do contato) põe o clique na linha do tempo dele.

#### Scenario: Código inexistente
- **WHEN** o código não existe na organização ou foge de `^[\w-]{6,20}$`
- **THEN** a resposta é 404 "Link não encontrado."

#### Scenario: Clique com chave do contato
- **WHEN** o link é aberto com `?k=` de um contato existente
- **THEN** o redirecionamento ocorre e o contato ganha um evento `click` com o domínio do destino

### Requirement: Contatos, exportação e exclusão a pedido (LGPD)
O sistema MUST listar contatos da organização (filtros por conta, projeto, etiqueta, busca e `lead=1`, até 500), exportar CSV com BOM UTF-8 e neutralizando fórmulas, permitir editar etiquetas (até 30), campos (até 20, nomes `^[a-z0-9_]{1,30}$`) e opt-out, e permitir só ao dono excluir o contato apagando travas, linha do tempo, tarefas, visitante e eventos do site e desligando a pessoa de execuções, vendas e logs da CAPI.

#### Scenario: Exportar CSV
- **WHEN** `GET /api/contatos?formato=csv`
- **THEN** o arquivo `contatos.csv` sai com as colunas usuario, email, telefone, etiquetas, consentimento_em, versao_do_texto, parou_em e ultima_mensagem, e células iniciadas por `=`, `+`, `-` ou `@` são prefixadas com apóstrofo

#### Scenario: Excluir a pedido
- **WHEN** o dono chama `DELETE /api/contatos/[id]`
- **THEN** o contato é apagado, as vendas ficam sem ligação (`matchedBy: "apagado"`), é criado um `ConsentLog` com ação `erased` e é registrada auditoria `contato.excluido`
