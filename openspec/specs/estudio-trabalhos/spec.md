# Estúdio: Fila de trabalhos

## Purpose
Processa em segundo plano os trabalhos de geração de Reel (`reel_montado`, `reel_ia`, `reel_cenas`) numa fila persistente no banco (modelo `StudioJob`), que sobrevive a reinícios do servidor, respeita limites de simultaneidade e tempo, e permite acompanhar, marcar como visto e cancelar. Rotas: `GET/POST /api/estudio/trabalhos`, `GET/PUT/DELETE /api/estudio/trabalhos/[id]`, `POST /api/estudio/worker`. Código: `src/lib/studio/jobs.ts`, `src/instrumentation.ts`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Trabalhos isolados por organização
A listagem SHALL devolver os 30 trabalhos mais recentes da organização da sessão (com filtro opcional por projeto) e as rotas de um trabalho MUST encontrar só trabalhos da própria organização.

#### Scenario: Trabalho de outra organização
- **WHEN** um membro consulta o id de um trabalho de outra organização
- **THEN** a rota responde "Trabalho" não encontrado

### Requirement: Trava atômica e retomada
Cada trabalho MUST ser pego com trava atômica; quem processa renova a trava a cada 20 segundos e trava parada há mais de 90 segundos SHALL ser tratada como servidor caído: o trabalho é retomado contando uma tentativa e reaproveitando o que já está no estado e na pasta do trabalho.

#### Scenario: Servidor reiniciou no meio
- **WHEN** um trabalho está `running` com trava parada há mais de 90 segundos
- **THEN** outro ciclo da fila o retoma com o passo "Retomando depois de um reinício"

#### Scenario: Reinícios demais
- **WHEN** um trabalho retomado já usou todas as tentativas
- **THEN** ele falha com "O servidor reiniciou várias vezes durante este trabalho. Gere de novo."

### Requirement: Limites de simultaneidade
A fila MUST respeitar `maxJobsGlobal` e `maxJobsPerOrg` da plataforma (padrões 2 e 1) e SHALL rodar no máximo um `reel_cenas` por vez na plataforma inteira.

#### Scenario: Organização já com um trabalho rodando
- **WHEN** a organização já tem um trabalho em execução e o limite por organização é 1
- **THEN** o próximo trabalho dela fica na fila

### Requirement: Tempo máximo por trabalho
Ao começar, o trabalho SHALL receber prazo de `jobMaxMinutes` (padrão 30); passado o prazo, inclusive esperando o provedor de vídeo, MUST ser encerrado como falho.

#### Scenario: Prazo estourado
- **WHEN** a fila encontra um trabalho com o prazo vencido
- **THEN** o trabalho vira `failed` com "O trabalho passou do tempo máximo e foi encerrado." e a pasta do trabalho é apagada

### Requirement: Falha passageira e falha definitiva
Erro de tela (mensagem amigável) ou roteiro fora das regras MUST encerrar o trabalho como `failed` com a mensagem; outros erros SHALL devolver o trabalho à fila com espera crescente (5 s vezes as tentativas) até `maxAttempts`, depois falhar com mensagem genérica.

#### Scenario: Erro passageiro
- **WHEN** a montagem falha por erro inesperado na primeira tentativa
- **THEN** o trabalho volta a `queued` com o passo "Tentando de novo"

### Requirement: Quem processa a fila
A fila SHALL ser processada pelo laço interno do servidor (a cada 10 segundos, iniciado em `src/instrumentation.ts`), por um disparo logo após criar um trabalho e pela rota `POST /api/estudio/worker`, que só aceita `Authorization: Bearer` com `CRON_TOKEN` e espera os trabalhos pegos terminarem.

#### Scenario: Worker sem token
- **WHEN** a rota do worker é chamada com sessão de login e sem o token
- **THEN** o acesso é recusado

### Requirement: Cancelar e marcar como visto
`DELETE` SHALL cancelar só trabalho `queued`, `running` ou `waiting` (o que já foi gasto com IA não volta) e `PUT` marca o aviso de término como visto.

#### Scenario: Cancelar trabalho terminado
- **WHEN** um membro cancela um trabalho já `done`
- **THEN** a rota responde 409 "Esse trabalho já terminou."

### Requirement: Resultado como rascunho
Todo trabalho concluído SHALL guardar o MP4 como mídia da organização e criar o post em rascunho; se a criação do rascunho falhar, a mídia criada MUST ser apagada.

#### Scenario: Trabalho concluído
- **WHEN** o vídeo fica pronto
- **THEN** o trabalho fica `done` com progresso 100, lista de provedores usados e ids do post e da mídia
