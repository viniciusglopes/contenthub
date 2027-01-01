# Mídia e uploads

## Purpose
Descreve o envio, a validação, a conversão, o armazenamento e a entrega pública das mídias dos posts (imagens e vídeos), além do envio de vídeo grande em partes e da cota de espaço por organização. Código principal: `src/lib/media/**`, `src/models/MediaAsset.ts`, rotas `src/app/api/uploads/**` e `src/app/api/media/[org]/[file]`, e o componente `src/components/posts/MediaUploader.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Armazenamento em disco por organização
O sistema SHALL guardar cada arquivo em `<MEDIA_DIR>/<id da organização>/<48 caracteres hexadecimais sorteados>.<extensão>` (192 bits aleatórios), usando sempre a organização da sessão e nunca um caminho vindo do navegador; sem `MEDIA_DIR`, o padrão é `/data/media` em produção e `.media` na pasta do app fora dela.

#### Scenario: Envio de arquivo
- **WHEN** um usuário envia uma imagem
- **THEN** o arquivo é gravado na pasta da organização da sessão com nome sorteado e um `MediaAsset` é criado com tipo, mime, bytes, dimensões e quem enviou

### Requirement: Envio de um arquivo pelo corpo do pedido
O sistema SHALL receber em `POST /api/uploads` o próprio arquivo como corpo do pedido (sem formulário), gravando-o direto em arquivo temporário e cortando ao passar do limite, com `?name=` (nome original, limpo e cortado em 120 caracteres) e `?fit=crop|pad` opcionais.

#### Scenario: Corpo vazio ou interrompido
- **WHEN** o arquivo chega vazio, não chega ou a conexão cai
- **THEN** o sistema responde 400 com mensagem em português e apaga o temporário

### Requirement: Tipo conferido pelo conteúdo
O sistema SHALL identificar o tipo pelos primeiros bytes do arquivo (ignorando extensão e Content-Type), aceitando JPEG, PNG, WebP, MP4 e MOV, e MUST recusar HEIC, GIF e qualquer outro tipo com erro 415.

#### Scenario: Foto HEIC
- **WHEN** chega uma foto HEIC de iPhone
- **THEN** o sistema responde 415 explicando como enviar em JPG

#### Scenario: GIF
- **WHEN** chega um GIF
- **THEN** o sistema responde 415 "GIF não é aceito pelo Instagram..."

### Requirement: Conversão de imagem para o padrão do Instagram
O sistema SHALL converter toda imagem aceita em JPEG sRGB: girando conforme o EXIF, tirando transparência (fundo branco), limitando a largura entre 320 e 1440 pixels e reduzindo a qualidade (90, 82, 72, 60) até ficar com no máximo 8 MB; proporção fora de 4:5 a 1,91:1 MUST ser marcada como problema de nível "erro".

#### Scenario: Imagem alta demais
- **WHEN** chega uma imagem 1080x1920 sem `fit`
- **THEN** a mídia é guardada com problema "proporcao" (erro) oferecendo recortar ou ajustar com fundo

#### Scenario: Imagem pequena
- **WHEN** a imagem tem menos de 320 pixels de largura
- **THEN** ela é ampliada e recebe o aviso "pequena"

### Requirement: Ajuste de proporção
O sistema SHALL permitir, em `PUT /api/uploads/[id]` com `{ fit: "crop" | "pad" }`, recortar pelo centro ou encaixar a imagem inteira sobre fundo desfocado dela mesma, gerando arquivo novo com nome novo e apagando o antigo; o ajuste MUST existir só para imagem.

#### Scenario: Ajuste de vídeo
- **WHEN** alguém pede ajuste de um vídeo
- **THEN** o sistema responde 400 "O ajuste automático só existe para imagem..."

#### Scenario: Imagem já na proporção
- **WHEN** a imagem não tem o problema "proporcao"
- **THEN** o sistema devolve a mídia sem alterar

### Requirement: Análise de vídeo
O sistema SHALL ler do próprio arquivo MP4/MOV a duração, dimensões, quadros por segundo e codecs, e MUST marcar como erro: codec de vídeo diferente de H.264/HEVC, áudio diferente de AAC, duração fora de 3 segundos a 15 minutos, mais de 300 MB, largura acima de 1920 e fps fora de 23 a 60; áudio acima de 48 kHz, bitrate acima de 25 Mbps, vídeo sem início rápido, cortes guardados e proporção fora de em pé (9:16) viram aviso.

#### Scenario: Vídeo ilegível
- **WHEN** o vídeo está incompleto ou não é MP4/MOV de verdade
- **THEN** o sistema responde 400 pedindo para exportar de novo

### Requirement: Limites de tamanho e cota
O sistema SHALL aceitar imagem de até 30 MB e vídeo de até 300 MB por envio e MUST limitar o espaço total de mídia da organização a 5 GB, ou ao valor de `MEDIA_QUOTA_MB` quando definido, recusando com 413 o que passar.

#### Scenario: Cota cheia
- **WHEN** a organização já usa todo o espaço ou o tamanho declarado passa do que sobra
- **THEN** o sistema responde 413 "O espaço de mídia desta conta está cheio..."

#### Scenario: Espaço usado
- **WHEN** o formulário pede `GET /api/uploads`
- **THEN** recebe bytes usados, cota e os limites de envio e do Instagram

### Requirement: Vídeo grande em partes
O sistema SHALL receber em `POST /api/uploads/partes` (só dono) vídeo grande em pedaços de até o tamanho de parte definido em `FILE_LIMITS`, identificados por `envio` (32 hexadecimais), `de` e `total`, retomando de onde parou, e MUST limitar a dois envios abertos por organização, descartar envio parado há mais de 24 horas e manter 5 GB livres no disco do servidor.

#### Scenario: Pedaço repetido ou fora de ordem
- **WHEN** chega um pedaço cujo início não bate com o tamanho já recebido
- **THEN** o sistema responde `{ done: false, next }` dizendo onde continuar

#### Scenario: Último pedaço
- **WHEN** o último pedaço completa o arquivo e ele é MP4/MOV legível
- **THEN** o sistema cria o `MediaAsset` de vídeo e responde `{ done: true, asset }`; se não for MP4/MOV, apaga o arquivo e responde 415

#### Scenario: Terceiro envio simultâneo
- **WHEN** já há dois vídeos sendo recebidos e começa outro
- **THEN** o sistema responde 409

### Requirement: Ligação da mídia ao post e limpeza
O sistema SHALL ligar ao post, na ordem recebida, no máximo 10 mídias da própria organização que estejam livres ou já sejam desse post, apagar as que saíram da lista, e MUST apagar depois de 24 horas a mídia enviada e nunca ligada a post (exceto as marcadas `keep`).

#### Scenario: Mídia de outro post
- **WHEN** o formulário envia uma mídia já ligada a outro post
- **THEN** o sistema responde 409 "Essa mídia já está em outro post. Envie o arquivo de novo."

#### Scenario: Apagar mídia em uso
- **WHEN** alguém pede `DELETE /api/uploads/[id]` de uma mídia citada em um post
- **THEN** o sistema responde 409 pedindo para tirar do post e salvar

#### Scenario: Falha ao criar post com mídia
- **WHEN** a ligação das mídias falha na criação do post
- **THEN** o post recém-criado é apagado para não ficar pela metade

### Requirement: Entrega pública da mídia
O sistema SHALL servir em `GET /api/media/[org]/[file]`, sem login, apenas caminhos na forma exata `<24 hex>/<48 hex>.<jpg|mp4|mov|png|mp3|m4a>`, somente leitura, sem listagem, com suporte a `Range` e cabeçalhos `nosniff`, `noindex` e cache imutável.

#### Scenario: Caminho malformado
- **WHEN** o pedido contém `..`, barras extras ou nome fora do padrão
- **THEN** o sistema responde 404 sem tocar no disco

#### Scenario: Pedido parcial de vídeo
- **WHEN** chega `Range: bytes=0-1023`
- **THEN** o sistema responde 206 com `Content-Range`; faixa inválida recebe 416

### Requirement: Endereço público para a Meta
O sistema SHALL montar o endereço completo da mídia com `APP_URL` e MUST considerar que não há endereço público quando `APP_URL` não começa com https.

#### Scenario: APP_URL sem https
- **WHEN** `APP_URL` não está em https
- **THEN** a conferência de aprovação reprova o item de mídia com "O endereço público do sistema não está configurado (APP_URL em https). Avise o suporte."
