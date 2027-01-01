# Estúdio: Reel com cenas

## Purpose
Monta Reels verticais com clipes em movimento de uma biblioteca de cenas da organização, narração (voz gratuita edge-tts ou voz da nuvem Azure/Google) e legenda palavra a palavra, seguindo um Padrão de vídeo. Inclui a biblioteca de cenas (envio próprio e importação do Pexels com a chave da casa), o roteiro (por IA ou do texto do usuário) e o plano do trabalho. A montagem é feita pelo motor `estudio/cenas.py`, chamado como processo filho. Rotas: `/api/estudio/cenas`, `/api/estudio/cenas/[id]`, `/api/estudio/cenas/pexels`, `/api/estudio/cenas/roteiro` e `POST /api/estudio/trabalhos` com `kind: "reel_cenas"`. Código: `src/lib/studio/cenas.ts`, `cenas-spec.ts`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cena só entra com licença
Toda cena da biblioteca MUST ter categoria e licença de uma lista fechada (gravação própria, Mixkit, Pexels, CC0, domínio público, CC BY, licença comprada); licenças de terceiros MUST ter o endereço https de origem, e gravação própria MUST dizer quem gravou.

#### Scenario: Envio sem licença
- **WHEN** um clipe é enviado sem `licenca`
- **THEN** a rota responde 400 "Diga a licença da cena. Sem licença o clipe não entra na biblioteca."

#### Scenario: Licença Pexels sem endereço https
- **WHEN** a licença exige origem e `fonte` não é https
- **THEN** a rota responde 400 pedindo o endereço da página de onde o clipe veio

### Requirement: Envio e normalização do clipe
`POST /api/estudio/cenas` SHALL aceitar MP4 ou MOV (conferido pelo conteúdo) de até 300 MB, recusar envio incompleto, conferir a cota de espaço e normalizar o clipe para 1080x1920, 30 fps, H.264, sem áudio, com duração de 3 a 20 segundos a partir do início escolhido, gerando também uma capa.

#### Scenario: Arquivo que não é vídeo
- **WHEN** o corpo enviado não é MP4 nem MOV
- **THEN** a rota responde 415 "A cena precisa ser um vídeo MP4 ou MOV."

#### Scenario: Envio cortado
- **WHEN** o corpo recebido é menor que o `content-length` anunciado
- **THEN** a rota responde 400 e não guarda meia cena

### Requirement: Biblioteca por organização
A biblioteca SHALL listar só as cenas da organização da sessão, com filtro por categoria e contagem de cenas ativas por categoria; editar permite categoria, tags (até 8), título e ativo/inativo, e apagar remove o arquivo e a capa sem alterar vídeos já gerados.

#### Scenario: Desativar cena
- **WHEN** um membro envia `{ active: false }` para uma cena
- **THEN** a cena deixa de ser sorteada para novos vídeos

### Requirement: Pexels com a chave da casa
A busca e a importação do Pexels MUST usar a chave da casa do serviço `pexels`; sem ela a busca SHALL devolver `enabled: false` com aviso. A importação MUST recusar vídeo já importado, escolher o MP4 mais perto de 1080x1920 (até 4K), aceitar apenas arquivo servido por domínio do Pexels e gravar licença, origem e autor.

#### Scenario: Plataforma sem chave do Pexels
- **WHEN** não há chave da casa ativa do Pexels
- **THEN** `GET /api/estudio/cenas/pexels` devolve `{ enabled: false, message, results: [] }`

#### Scenario: Vídeo repetido
- **WHEN** o mesmo vídeo do Pexels é importado de novo pela mesma organização
- **THEN** a rota responde 409 "Esse vídeo do Pexels já está na biblioteca."

### Requirement: Roteiro do Reel com cenas
`POST /api/estudio/cenas/roteiro` SHALL aceitar `modo` `tema` (a IA escreve seguindo o padrão, com a quantidade de cenas que a estrutura pede) ou `prompt` (pedido livre; com IA vira roteiro mais ajustes permitidos do padrão). Sem chave de texto, o modo `prompt` MUST transformar o texto do usuário em roteiro, uma frase por cena, sem inventar nada; o modo `tema` responde 400.

#### Scenario: Pedido livre sem IA
- **WHEN** a conta não tem chave de texto e o pedido é `modo: "prompt"` com três frases
- **THEN** a resposta traz `aiUsed: false` e um roteiro com gancho, conteúdo e chamada final feitos das frases

#### Scenario: Palavras proibidas do padrão
- **WHEN** o roteiro contém uma palavra da lista `ai.forbidden` do padrão
- **THEN** o roteiro é recusado como fora das regras

### Requirement: Plano sem custo de IA
A criação de um `reel_cenas` SHALL conferir o kit (nome obrigatório), o roteiro, a liberação da chave de voz da nuvem para as redes de destino e a existência de cenas ativas nas categorias do padrão, e devolver duração prevista e tempo estimado de geração (considerando a fila de Reels com cenas); o custo informado é zero.

#### Scenario: Biblioteca vazia
- **WHEN** não há cena ativa nas categorias escolhidas
- **THEN** a rota responde 409 indicando as categorias sem cena

#### Scenario: Simulação
- **WHEN** o pedido traz `simular: true`
- **THEN** a resposta diz "Este Reel não usa IA paga: custo zero." com `seconds`, `eta` e `scenesAvailable`, sem criar trabalho

### Requirement: Sorteio das cenas
As cenas SHALL ser escolhidas por categoria, embaralhadas com semente fixa pelo id do trabalho e intercaladas pelo peso de cada categoria, sem repetir cena.

#### Scenario: Mesma semente
- **WHEN** o mesmo trabalho é retomado
- **THEN** a ordem das cenas sorteadas é a mesma

### Requirement: Narração com reserva e montagem
O trabalho SHALL narrar pela voz da nuvem quando o padrão tem provedor e a chave está disponível e com cota, refazendo TODAS as falas no edge-tts com a voz gratuita mais parecida se a nuvem falhar; sem chave ou com cota esgotada, narra direto no edge-tts. Falha do edge-tts MUST encerrar o trabalho com mensagem clara. O rascunho criado SHALL registrar a voz usada, o motivo da reserva e os créditos das cenas usadas.

#### Scenario: Cota da nuvem esgotada
- **WHEN** o padrão usa voz do Azure e a cota grátis do mês acabou
- **THEN** a narração sai no edge-tts e as notas do post dizem o motivo

#### Scenario: Edge-tts fora do ar
- **WHEN** o motor responde `tipo: "Voz"`
- **THEN** o trabalho falha com "A narração não foi gerada: o serviço de voz da Microsoft (edge-tts) não respondeu"
