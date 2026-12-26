# Mídia e uploads

## Purpose
Cobre o envio, a conversão, a conferência, a cota e a entrega pública dos arquivos de mídia, guardados no disco do aplicativo por organização. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Armazenamento por organização
O sistema MUST guardar cada arquivo em `<MEDIA_DIR>/<organização>/` (em produção, `/data/media` quando a variável não existe) com nome aleatório de 48 caracteres hexadecimais, usando sempre a organização da sessão.

#### Scenario: Novo arquivo
- **WHEN** um usuário envia uma mídia
- **THEN** o nome original é só um rótulo (até 120 caracteres filtrados) e o caminho não vem do navegador

### Requirement: Envio de um arquivo
O sistema SHALL receber em `POST /api/uploads` o próprio arquivo no corpo, gravando em fluxo no disco, e responder 201.

#### Scenario: Tipo pelo conteúdo
- **WHEN** o arquivo chega
- **THEN** o tipo é decidido pelos primeiros bytes, não pela extensão nem pelo `Content-Type`

#### Scenario: Formato recusado
- **WHEN** o arquivo é HEIC, GIF ou desconhecido
- **THEN** a resposta é 415

#### Scenario: Tamanho
- **WHEN** a imagem passa de 30 MB ou o vídeo passa de 300 MB
- **THEN** a resposta é 413

### Requirement: Cota por organização
O sistema SHALL limitar o espaço de mídia a 5 GB por organização, alterável por `MEDIA_QUOTA_MB`.

#### Scenario: Cota cheia
- **WHEN** o envio não cabe no espaço restante
- **THEN** a resposta é 413 informando o uso

#### Scenario: Consulta
- **WHEN** o usuário chama `GET /api/uploads`
- **THEN** recebe bytes usados, cota e limites

### Requirement: Conversão de imagens
O sistema SHALL converter JPEG, PNG e WebP em JPEG sRGB, respeitando a orientação da câmera, com largura entre 320 e 1440 px, tentando ficar em até 8 MB.

#### Scenario: Proporção fora do aceito
- **WHEN** a imagem está fora de 4:5 a 1,91:1 e não há `fit`
- **THEN** é guardada com o problema `proporcao` de nível erro

#### Scenario: Ajuste automático
- **WHEN** o envio usa `?fit=crop|pad` ou `PUT /api/uploads/{id}` envia `fit`
- **THEN** a imagem é recortada pelo centro ou encaixada sobre fundo desfocado

### Requirement: Conferência de vídeos
O sistema SHALL ler vídeos MP4 ou MOV e registrar problemas de nível erro (codec fora de H.264/HEVC, áudio não AAC, duração fora de 3 s a 15 min, largura acima de 1920, fps fora de 23 a 60, tamanho acima de 300 MB) e de nível aviso.

#### Scenario: Vídeo ilegível
- **WHEN** o arquivo está incompleto ou não é MP4/MOV legível
- **THEN** a resposta é 400 e nada é guardado

### Requirement: Vídeo grande em pedaços
O sistema SHALL aceitar em `POST /api/uploads/partes`, só para dono ou administrador, vídeos MP4 ou MOV em pedaços de até 4 MB, com retomada.

#### Scenario: Pedaço fora de ordem
- **WHEN** o byte inicial não é o esperado
- **THEN** a resposta traz `done: false` e `next` com o ponto de continuação

#### Scenario: Envios simultâneos
- **WHEN** a organização já tem 2 vídeos em recebimento
- **THEN** um novo envio responde 409

#### Scenario: Disco cheio
- **WHEN** o envio deixaria menos de 5 GB livres no servidor
- **THEN** a resposta é 507

### Requirement: Ligação da mídia ao post
O sistema MUST aceitar no post até 10 mídias da própria organização, livres ou já daquele post, apagando as que saíram.

#### Scenario: Mídia de outro post
- **WHEN** a mídia já está ligada a outro post
- **THEN** a resposta é 409

### Requirement: Remoção e limpeza
O sistema SHALL permitir `DELETE /api/uploads/{id}` para mídia fora de post e apagar, em envios seguintes, as órfãs com mais de 24 horas que não estejam marcadas com `keep`.

#### Scenario: Mídia em uso
- **WHEN** a mídia está em um post
- **THEN** a exclusão responde 409

### Requirement: Entrega pública do arquivo
O sistema MUST servir `GET /api/media/{org}/{file}` sem login, somente para o formato exato de nome, com suporte a `Range` e cabeçalhos `nosniff`, `noindex` e cache imutável.

#### Scenario: Caminho inválido ou inexistente
- **WHEN** o nome não casa com o padrão ou o arquivo não existe
- **THEN** a resposta é 404

#### Scenario: Intervalo
- **WHEN** há `Range` válido
- **THEN** a resposta é 206, e um intervalo inválido responde 416

#### Scenario: Endereço para a Meta
- **WHEN** `APP_URL` não começa com https
- **THEN** não há endereço público e o post com mídia enviada não pode ser aprovado
