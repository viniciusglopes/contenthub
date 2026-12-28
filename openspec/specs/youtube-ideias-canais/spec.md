# YouTube: planejamento de canais e vídeos

## Purpose
Ajuda a planejar um canal do YouTube (nicho, concorrente, identidade, palavras-chave e calendário) e a produzir os textos de cada vídeo, com IA ou à mão. Não depende da conexão com a conta Google; envio e publicação ficam fora desta spec. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Canais em planejamento
O sistema SHALL manter canais por projeto em `/api/youtube/canais`, até 10 por projeto, e MUST permitir apagar um canal somente ao dono, removendo os vídeos dele.

#### Scenario: Limite de canais
- **WHEN** o projeto já tem 10 canais
- **THEN** a criação é recusada com 400

#### Scenario: Ficha
- **WHEN** um canal é lido
- **THEN** vêm a ficha do canal em texto e o progresso de preenchimento

### Requirement: Etapas do canal com IA
O sistema SHALL gerar, em `POST /api/youtube/canais/<id>/gerar`, as etapas `nicho`, `concorrente`, `identidade`, `palavras` e `calendario`, comparando no máximo 3 nichos.

#### Scenario: Sem nicho escolhido
- **WHEN** `identidade`, `palavras` ou `calendario` é pedido sem nicho
- **THEN** a resposta é 400

#### Scenario: Concorrente incompleto
- **WHEN** a etapa `concorrente` tem menos de 3 vídeos
- **THEN** a resposta é 400

#### Scenario: Palavras-chave
- **WHEN** a etapa `palavras` é gerada
- **THEN** a resposta avisa que as buscas mensais são estimativa

### Requirement: Vídeos do concorrente
O sistema SHALL buscar os vídeos mais vistos pela YouTube Data API com a chave `youtube` da conta (ou a da casa) e MUST aceitar a lista colada à mão, com até 10 linhas.

#### Scenario: Sem chave do YouTube
- **WHEN** `POST /api/youtube/canais/<id>/concorrente` é chamado sem chave própria nem da casa
- **THEN** a resposta é 400 orientando colar a lista

### Requirement: Uso de IA com teto
O sistema MUST gerar os textos pela cadeia de chaves de texto na área `youtube`, com teto, limites, confirmação de custo e registro de uso, e SHALL dar uma segunda chance quando a resposta vem fora do formato.

#### Scenario: Acima do valor de confirmação
- **WHEN** a etapa é pedida sem `confirm: true` e a estimativa passa do valor
- **THEN** a resposta é 409 com `needsConfirm`

### Requirement: Calendário vira vídeos
O sistema SHALL transformar o calendário gerado em vídeos com situação `ideia` e MUST NOT apagar vídeo já trabalhado (fora de `ideia` ou com texto).

#### Scenario: Gerar de novo
- **WHEN** um novo calendário é gerado
- **THEN** só os vídeos intocados são substituídos, respeitando o limite de 60 por canal

### Requirement: Etapas do vídeo
O sistema SHALL gerar `titulos`, `gancho`, `roteiro` e `thumbnail` em `POST /api/youtube/videos/<id>/gerar`, avançando a situação do vídeo.

#### Scenario: Roteiro curto
- **WHEN** a IA devolve roteiro com menos de 600 palavras
- **THEN** a resposta é recusada pela validação

#### Scenario: Ficha quase vazia
- **WHEN** a ficha tem menos de 4 itens preenchidos
- **THEN** o texto é gerado com aviso de que sairá genérico

### Requirement: Edição com histórico
O sistema SHALL permitir editar à mão os textos das etapas e MUST guardar até 20 versões anteriores de cada um.

#### Scenario: Texto alterado
- **WHEN** um texto diferente do atual é salvo
- **THEN** o anterior vai para o histórico com autor, data e origem

### Requirement: Pronto só com checklist
O sistema MUST permitir a situação `pronto` somente com os 8 itens do checklist marcados e o roteiro escrito.

#### Scenario: Falta item
- **WHEN** se tenta marcar `pronto` sem cumprir
- **THEN** a resposta é 409 com o que falta

#### Scenario: Desmarcar item
- **WHEN** um item é desmarcado em vídeo `pronto`
- **THEN** o vídeo volta para `checklist`

### Requirement: Demo sem IA real
O sistema SHALL usar respostas de exemplo somente com `YT_DEMO_AI=1` e fora de produção.

#### Scenario: Produção
- **WHEN** `NODE_ENV` é `production`
- **THEN** o modo demo não é instalado
