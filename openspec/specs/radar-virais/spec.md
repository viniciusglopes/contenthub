# Radar de Virais

## Purpose
Acompanha temas por projeto no YouTube, TikTok e Instagram, ordena os vídeos que estouraram e, sob clique, usa IA para explicar o formato e escrever um roteiro original. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Temas por projeto
O sistema SHALL manter temas (nome, termo, idioma e país de uma lista fechada) em `/api/radar/temas`, com até 6 por projeto e 12 por conta.

#### Scenario: Busca repetida
- **WHEN** o projeto já acompanha o mesmo termo, idioma e país
- **THEN** a resposta é 409

#### Scenario: Tirar tema
- **WHEN** um tema é removido
- **THEN** ele é arquivado e nada é apagado

### Requirement: Fontes independentes
O sistema SHALL varrer YouTube (chave `youtube` própria ou da casa) e TikTok e Instagram (chave `monid` da conta), e uma fonte que falha MUST NOT derrubar as outras.

#### Scenario: Fonte sem chave
- **WHEN** não há chave da fonte
- **THEN** ela fica `nao_configurado`

#### Scenario: Estados da fonte
- **WHEN** a varredura termina
- **THEN** cada fonte registra `ok`, `vazio`, `erro`, `nao_configurado` ou `teto`

### Requirement: Limites da varredura manual
O sistema MUST limitar "Varrer agora" a uma vez a cada 30 minutos por tema e a 30 varreduras por dia na conta, contando as automáticas.

#### Scenario: Varrido há pouco
- **WHEN** o tema foi varrido há menos de 30 minutos
- **THEN** a resposta é 429

#### Scenario: Já varrendo
- **WHEN** há varredura em andamento no tema
- **THEN** a resposta é 409

### Requirement: Teto da Monid
O sistema MUST reservar US$ 0,002 antes de cada busca na Monid e parar no teto mensal por conta (padrão US$ 1, alterável por `RADAR_MONID_TETO_USD`).

#### Scenario: Teto atingido
- **WHEN** a reserva não cabe no teto
- **THEN** a busca não é feita e a fonte fica `teto`

#### Scenario: Acerto do custo
- **WHEN** a Monid informa o custo em dólar
- **THEN** o contador usa esse valor; recusa 4xx não é contada

### Requirement: Arquivo de resposta da Monid
O sistema MUST baixar resposta grande somente por HTTPS do host `sfs.monid.ai`, sem enviar a chave, sem seguir redirecionamento e até 8 MB.

#### Scenario: Endereço desconhecido
- **WHEN** o link aponta para outro host
- **THEN** nada é baixado e a fonte fica com erro

### Requirement: Varredura diária
O sistema SHALL varrer automaticamente apenas com `RADAR_DIARIO=true`, a partir das 6h de Brasília, uma vez por dia cada tema ativo de organizações e projetos ativos.

#### Scenario: Desligada
- **WHEN** `RADAR_DIARIO` não é `true`
- **THEN** nenhuma varredura automática ocorre

#### Scenario: Laços desligados
- **WHEN** `STUDIO_LOOP=0`
- **THEN** o laço do Radar não é iniciado

### Requirement: Ranking
O sistema SHALL listar até 60 vídeos ordenados por views por inscrito, views ou views por dia, com filtros de tema, rede, período (padrão 14 dias) e mínimo de views.

#### Scenario: Sem número de inscritos
- **WHEN** a fonte não informa os inscritos
- **THEN** a razão de views por inscrito fica nula

#### Scenario: Roteiros guardados
- **WHEN** a consulta usa `salvos=1`
- **THEN** vêm até 100 vídeos com roteiro

### Requirement: IA sob clique
O sistema MUST chamar IA somente em `POST /api/radar/videos/<id>/gerar` (`porque` ou `roteiro`), com confirmação de custo, e SHALL recusar roteiro que repita 7 palavras seguidas do original.

#### Scenario: Confirmação
- **WHEN** a estimativa passa do valor sem `confirm: true`
- **THEN** a resposta é 409

#### Scenario: Editar antes de gerar
- **WHEN** se salva um roteiro que ainda não foi gerado
- **THEN** a resposta é 409

### Requirement: Roteiro vira rascunho
O sistema SHALL criar, a partir do roteiro, um post Reel em rascunho sem mídia, com o link do vídeo que inspirou o formato.

#### Scenario: Já virou rascunho
- **WHEN** o post criado ainda existe
- **THEN** a resposta é 409
