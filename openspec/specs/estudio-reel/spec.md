# Estúdio: Reel montado e Reel com vídeo de IA

## Purpose
Cria Reels a partir de um roteiro de cenas em dois tipos: `reel_montado` (imagens enviadas, imagens de fundo geradas por IA ou só texto, com narração opcional e trilha) e `reel_ia` (cada cena gerada por um provedor de vídeo de IA). O custo é estimado antes, vídeo de IA sempre pede confirmação e o trabalho roda na fila do Estúdio. Rota: `POST /api/estudio/trabalhos` (kinds `reel_montado` e `reel_ia`). Código: `src/lib/studio/studio.ts` (`planReel`), `jobs.ts`, `ffmpeg.ts`, `script.ts`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Conferência do roteiro de Reel
O roteiro MUST passar por `validateReel` (2 a 8 cenas, limites de título, narração e descrição visual, legenda e hashtags, termos vetados do setor) e as imagens e a trilha citadas MUST existir como mídia da própria organização.

#### Scenario: Imagem de outra organização
- **WHEN** uma cena aponta para uma imagem que não é da organização da sessão
- **THEN** a rota responde "Imagem da cena" não encontrada e nenhum trabalho é criado

#### Scenario: Tipo de Reel ausente
- **WHEN** o pedido não traz `kind` válido
- **THEN** a rota responde 400 "Diga o tipo de Reel."

### Requirement: Imagem e vídeo de IA conforme o setor
Imagem ou vídeo gerado por IA MUST ficar desligado em setor que não permite (ex.: `odontologia`), salvo se o administrador liberou `studio.aiVisuals` para a conta; no `reel_ia` toda cena MUST ter descrição do visual.

#### Scenario: Odontologia pede vídeo de IA
- **WHEN** o kit está no setor `odontologia` sem liberação do administrador e o pedido é `reel_ia`
- **THEN** a rota responde 400 explicando que imagem e vídeo gerados por IA ficam desligados nesse setor

### Requirement: Estimativa por linha de custo
O servidor SHALL montar a estimativa por linha (narração por caracteres, segundos de vídeo gerados por cena arredondados para a duração aceita pelo modelo, quantidade de imagens de fundo) usando a primeira chave liberada para as redes de destino que cabe nos limites, e guardar a reserva por chave no trabalho.

#### Scenario: Simulação
- **WHEN** o pedido traz `simular: true`
- **THEN** a resposta traz `estimateUsd`, `estimateBrl`, as linhas, a duração prevista, as pendências do kit e o saldo do teto, sem criar trabalho

### Requirement: Confirmação e teto
O pedido MUST passar pelo teto mensal e pelos limites por IA e por área antes de criar o trabalho; acima do valor de confirmação, e SEMPRE no `reel_ia`, SHALL responder 409 com `needsConfirm` até vir `confirm: true`; com custo, a conferência final e a criação acontecem dentro da trava de limites.

#### Scenario: Reel com vídeo de IA sem confirmação
- **WHEN** chega um `reel_ia` sem `confirm: true`
- **THEN** a rota responde 409 com a estimativa e a mensagem de que o valor é estimado

#### Scenario: Teto estourado
- **WHEN** a estimativa passa do que resta no teto do mês
- **THEN** a rota responde 402 dizendo teto, usado, reservado e custo, e que só o administrador altera o teto

### Requirement: Narração e imagens retomáveis
No processamento, cada narração e cada imagem gerada SHALL ser guardada no estado do trabalho e na pasta do trabalho, para que uma retomada não pague de novo; o áudio e a imagem recebidos MUST ser conferidos antes de aceitar.

#### Scenario: Retomada após reinício
- **WHEN** o trabalho é retomado depois de já ter narrado as cenas 1 e 2
- **THEN** só as cenas restantes são narradas

### Requirement: Vídeo de IA assíncrono
No `reel_ia`, o servidor SHALL pedir cada cena ao provedor, registrar o custo no pedido aceito, deixar o trabalho em `waiting` e voltar a consultar a cada 10 segundos até todas as cenas estarem prontas; cena recusada pelo provedor encerra o trabalho com mensagem.

#### Scenario: Cenas ainda pendentes
- **WHEN** parte das cenas ainda está em processamento no provedor
- **THEN** o trabalho fica `waiting` com o passo "Aguardando o provedor de vídeo (N de M cenas prontas)"

#### Scenario: Chave removida no meio
- **WHEN** a chave do provedor de vídeo some com o trabalho em andamento
- **THEN** o trabalho falha com "A chave do provedor de vídeo foi removida com o trabalho em andamento."

### Requirement: Montagem e rascunho
O servidor SHALL desenhar as camadas de texto pelo motor de arte, montar o MP4 com ffmpeg (duração da cena = fala, ou tempo de leitura das legendas sem voz, trilha opcional), guardar o vídeo como mídia da organização e criar o post em rascunho com formato `reel`; nada é publicado sem aprovação.

#### Scenario: Reel pronto
- **WHEN** a montagem termina
- **THEN** o trabalho fica `done` com o passo "Pronto: o Reel está nos rascunhos" e aponta para o post e a mídia criados
