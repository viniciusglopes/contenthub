# Automações do direct do Instagram

## Purpose
Regras por conta do Instagram que, a partir de um comentário ou mensagem, respondem em público, mandam DM, pedem e-mail/telefone com consentimento, etiquetam e enviam o contato ao CRM. Cobre o webhook da Meta, o motor, o ensaio/simulação, os contatos (LGPD) e os links de clique. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Chaves e ensaio
O sistema SHALL manter as automações desligadas por padrão e exigir, para agir de verdade, a variável `AUTOMACOES_ENABLED=true`, `Organization.automationsEnabled`, `Automation.active` e `Automation.dryRun=false`. A automação nasce inativa e em ensaio; no ensaio o motor casa, registra o que enviaria e não envia mensagens pela Meta.

#### Scenario: Chave do servidor desligada
- **WHEN** chega um evento no webhook sem `AUTOMACOES_ENABLED=true`
- **THEN** o sistema responde 200, conta o evento como `switchedOff` e não guarda nada
- **AND** o motor não processa a fila

#### Scenario: Ensaio
- **WHEN** uma automação ativa em ensaio casa com um evento
- **THEN** a execução é registrada com passos `dry_run` e nenhuma mensagem é enviada

### Requirement: Permissão para ligar e sair do ensaio
O sistema MUST restringir ativar/desativar e tirar do ensaio a quem pode gerir a conta (dono ou administrador), respondendo 403 aos demais. Via `PUT /api/automacoes/[id]`, sair do ensaio sem `confirm: true` é recusado com 409. Excluir automação é só do dono; editar o conteúdo é permitido a qualquer usuário da organização.

#### Scenario: Sair do ensaio sem confirmar
- **WHEN** o dono envia `dryRun: false` sem `confirm: true`
- **THEN** a resposta é 409 e a automação continua em ensaio

#### Scenario: Usuário comum liga automação
- **WHEN** um usuário que não gere a conta tenta ativar uma automação
- **THEN** a resposta é 403

### Requirement: Validação da regra
O sistema SHALL validar nome (2 a 80 caracteres), até 20 palavras-chave de 40 caracteres (ou "qualquer texto"), até 3 respostas públicas de 300, DM de até 640, até 3 botões (2 quando o pedido de contato está ligado), até 13 respostas rápidas e até 10 etiquetas. Gatilho de comentário com escopo `posts` exige ao menos um post; os escopos são `posts`, `all` e `next`.

#### Scenario: Botões demais com pedido de contato
- **WHEN** a automação tem pedido de e-mail ligado e 3 botões
- **THEN** a gravação é recusada com 400

#### Scenario: Próximo post
- **WHEN** o escopo `next` casa com o primeiro comentário em um post publicado depois de `nextAfter`
- **THEN** a automação fica presa a esse post

### Requirement: Webhook do Instagram
O sistema MUST verificar `GET /api/instagram/webhook` com `IG_WEBHOOK_VERIFY_TOKEN` (mínimo de 16 caracteres) e validar em cada `POST` o cabeçalho `X-Hub-Signature-256` sobre o corpo cru, com `IG_WEBHOOK_SECRET` ou `IG_APP_SECRET`. Eventos repetidos são ignorados pela chave única por organização, e só são guardados para organizações ativas, com automações ligadas, que tenham a conta conectada.

#### Scenario: Assinatura inválida
- **WHEN** o POST chega com assinatura errada
- **THEN** a resposta é 401 e a contagem diária `badSignature` sobe

#### Scenario: Limites de entrada
- **WHEN** o corpo passa de 512 KB, ou não há segredo configurado
- **THEN** a resposta é 413 no primeiro caso e 503 no segundo

#### Scenario: Token de verificação errado
- **WHEN** o GET traz token diferente do configurado
- **THEN** a resposta é 403

### Requirement: Fila e processamento
O sistema SHALL processar os eventos em um laço do servidor a cada 5 segundos, ou por `POST /api/automacoes/worker` (só `CRON_TOKEN`), com atraso aleatório de 5 a 40 s para comentários e 1 a 3 s para mensagens. Erros passageiros da Meta geram nova tentativa, até 3 tentativas; o teto por hora reagenda sem gastar tentativa.

#### Scenario: Falha definitiva
- **WHEN** o evento esgota as tentativas
- **THEN** fica `failed` e uma execução com o erro aparece no log

### Requirement: Limites de envio da Meta
O sistema MUST respeitar: private reply só até 7 dias (menos 1 hora) do comentário e uma por comentário; uma DM de comentário por pessoa por post; DM direta só dentro de 24 h da última mensagem recebida; nada em comentário da própria conta; e teto por hora por conta definido por `AUTOMACOES_HOURLY_CAP` (padrão 60, máximo 200), contado separadamente para DMs e respostas públicas.

#### Scenario: Fora da janela
- **WHEN** um passo de DM ocorre mais de 24 h depois da última mensagem da pessoa
- **THEN** o passo é registrado como `skipped`

#### Scenario: Teto atingido
- **WHEN** o teto da hora está esgotado em uma automação real
- **THEN** o evento volta para a fila na hora seguinte

### Requirement: Palavra-chave e opt-out
O sistema SHALL comparar palavras sem acento, maiúscula ou pontuação, nos modos `word` (padrão), `contains` e `exact`, usando a primeira automação ativa que casar, na ordem de criação. Uma mensagem direta igual a um termo de parada (parar, pare, sair, stop, cancelar, descadastrar, "não quero mais mensagens") marca `optOutAt`.

#### Scenario: Opt-out
- **WHEN** a pessoa manda "parar" no direct
- **THEN** recebe a confirmação (se houver automação real ativa e a janela permitir) e nada automático a mais
- **AND** volta a receber se mandar de novo uma palavra-chave de automação de DM

### Requirement: Pedido de e-mail ou telefone com consentimento
O sistema MUST guardar e-mail ou telefone somente depois de um "sim" explícito ao texto de consentimento, registrando data, texto e versão. Telefone é validado como brasileiro (DDD + número) e o pedido pendente expira em 24 h.

#### Scenario: Recusa
- **WHEN** a pessoa responde "não"
- **THEN** nada é guardado e `consent.refusedAt` é registrado

#### Scenario: Valor inválido três vezes
- **WHEN** a pessoa manda três valores inválidos
- **THEN** o pedido é abandonado sem guardar dado

### Requirement: Simulação
O sistema SHALL permitir testar uma automação por `POST /api/automacoes/simular` com um texto inventado, sem chamar a Meta e mesmo com as chaves desligadas; a execução fica no log marcada como simulação.

#### Scenario: Teste com chaves desligadas
- **WHEN** um usuário simula um comentário
- **THEN** recebe os passos que aconteceriam e nenhum contato é criado

### Requirement: Assinatura do webhook na conta
O sistema MUST permitir `POST /api/automacoes/assinar` (escrita na Meta) somente ao dono e com a chave do servidor e a da organização ligadas.

#### Scenario: Chaves desligadas
- **WHEN** o dono tenta assinar com as automações desligadas
- **THEN** a resposta é 403 e nada é feito na Meta

### Requirement: Contatos e LGPD
O sistema SHALL listar contatos da organização (até 500) em `GET /api/contatos`, exportar CSV com `?formato=csv` neutralizando células que começam como fórmula, e permitir ao dono excluir um contato em `DELETE /api/contatos/[id]`.

#### Scenario: Exclusão a pedido
- **WHEN** o dono exclui um contato
- **THEN** o contato, linha do tempo, tarefas e eventos de site são apagados
- **AND** vendas e execuções ficam sem ligação com a pessoa e um registro `erased` é gravado

### Requirement: Link com clique contado
O sistema SHALL trocar o link dos botões da DM por `/api/r/<organização>/<código>` (quando `APP_URL` está definida), somar o clique no link e na automação e redirecionar com 302.

#### Scenario: Código inexistente
- **WHEN** o código não existe naquela organização
- **THEN** a resposta é 404

### Requirement: Retenção
O sistema SHALL apagar automaticamente os eventos crus após 30 dias e os logs de execução após 180 dias.

#### Scenario: Evento antigo
- **WHEN** um evento tem mais de 30 dias
- **THEN** o índice TTL do banco o remove
