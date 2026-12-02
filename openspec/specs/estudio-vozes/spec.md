# Vozes da nuvem do Estúdio (Azure e Google)

## Purpose
Vozes do Azure Speech e do Google Cloud Text-to-Speech para narrar os vídeos do Estúdio: catálogo pt-BR e espanhol com prévia gravada, chaves por organização (e da casa, com liberação do administrador), cota mensal em caracteres com aviso em 80% e queda para o edge-tts em 100%, "usar no canal" e narração do Reel com cenas pela nuvem. Entregue nos commits decc2f2 e dd1458e de 30/11/2026. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Catálogo de vozes da nuvem
O sistema SHALL servir um catálogo fixo (`src/lib/studio/voices-catalog.json`, lido por `src/lib/studio/vozes.ts`) com as vozes do Azure e do Google nos idiomas `pt-BR`, `es-MX`, `es-US` e `es-ES`, cada uma com provedor, id, nome, idioma, gênero (`M`/`F`), tipo (`padrao`, `hd`, `nova`), variante, estilos e indicação de prévia da Microsoft. O catálogo MUST ser regenerado só por `node scripts/vozes-nuvem.mjs catalogo`, que lê as listas oficiais com as chaves do ambiente (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `GOOGLE_TTS_API_KEY`) e mantém a lista anterior de um provedor sem chave. (01/12/2026, commit decc2f2)

#### Scenario: Conteúdo do catálogo
- **WHEN** o catálogo de 30/11/2026 é carregado
- **THEN** há 242 vozes, com masculinas e femininas para Azure pt-BR/es-MX/es-US/es-ES e Google pt-BR/es-US/es-ES, e pelo menos 40 vozes pt-BR de cada provedor (tests/vozes.test.ts)

#### Scenario: Tipo da voz
- **WHEN** a voz do Azure é MAI-Voice, Dragon/NeuralHD ou outra
- **THEN** o tipo é `nova`, `hd` ou `padrao`; no Google, Chirp HD e Studio são `hd` e as demais `padrao`

### Requirement: Prévias gravadas uma vez
O sistema SHALL tocar a prévia de cada voz a partir de arquivo MP3 já gerado com um texto curto fixo (`PREVIEW_TEXT`, português ou espanhol), procurado primeiro em `<MEDIA_DIR>/_vozes` e depois em `estudio/vozes/<provedor>-<voz>.mp3` (`findPreview` em `src/lib/studio/vozes-server.ts`). `GET /api/estudio/vozes/previa/[slug]` exige sessão e MUST aceitar só nomes que casam com `SLUG_RE` e existem no catálogo, sem chamar o provedor (ouvir não gasta cota). As prévias são geradas por `scripts/vozes-nuvem.mjs previas [--force] [--provider] [--locale]` ou por `POST /api/admin/vozes` (só administrador, com a chave da casa do provedor, auditado); `GET /api/admin/vozes` informa total, prontas e faltantes. (01/12/2026, commit decc2f2)

#### Scenario: Prévia de voz do catálogo
- **WHEN** um usuário logado pede o slug de uma voz do catálogo
- **THEN** recebe `audio/mpeg` com `Cache-Control: private, max-age=86400` e nenhuma chamada ao Azure ou Google acontece

#### Scenario: Nome fora do catálogo ou com caminho
- **WHEN** o slug é `../../package`, uma voz inexistente ou um id sem prefixo de provedor
- **THEN** a rota responde 404; sem sessão responde 401

#### Scenario: Regerar sem chave da casa
- **WHEN** o administrador chama `POST /api/admin/vozes` sem chave da casa ativa do provedor
- **THEN** a rota responde 400 pedindo para cadastrar a chave em Admin › Estúdio

### Requirement: Chaves de voz Azure e Google por organização
O sistema SHALL aceitar os serviços de chave `azure` (Microsoft Azure Speech) e `googletts` (Google Cloud Text-to-Speech) com finalidade `voz` em `src/lib/studio/catalog.ts`, com campos não secretos: no Azure, `region` obrigatória (`^[a-z0-9]{3,30}$`), `voice` opcional e `monthlyChars`; no Google, `voice` opcional e `monthlyChars`. Gravar sem região do Azure MUST falhar (`saveKey` em `keys.ts`). O teste da chave MUST listar vozes (Azure: `voices/list` na região; Google: `voices?languageCode=pt-BR`) com a chave só no cabeçalho. (01/12/2026, commit decc2f2)

#### Scenario: Chave do Azure sem região
- **WHEN** o dono grava a chave `azure` sem o campo `region`
- **THEN** a rota responde 400 "Preencha o campo \"Região\"."

#### Scenario: Testar chave do Azure
- **WHEN** o dono testa a chave `azure`
- **THEN** a mensagem diz quantas vozes em português e espanhol existem na região, e a chave não volta na resposta

### Requirement: Chave de voz da casa só com liberação
O sistema SHALL tratar `azure` e `googletts` como serviços com chave da casa restrita (`HOUSE_GATED` em `src/lib/studio/chain.ts`): a chave da casa só entra na cadeia e na cobertura de `GET /api/estudio/chaves` se a organização tiver `studio.houseVoice === true`. O administrador MUST ser o único a alterar `houseVoice` e `voiceCharsCap` (inteiro de 1.000 a 100 milhões, ou vazio) em `PUT /api/admin/estudio` com `acao: "cliente"`; os campos ficam em `src/models/Organization.ts` com padrões `false` e `null`. (01/12/2026, commit decc2f2)

#### Scenario: Conta sem liberação
- **WHEN** existe chave da casa do Azure e a organização não tem `houseVoice`
- **THEN** `GET /api/estudio/vozes` mostra o Azure como não configurado e o vídeo sai no edge-tts com o aviso "nenhuma chave do Azure cadastrada"

#### Scenario: Limite de voz inválido
- **WHEN** o administrador envia `voiceCharsCap` menor que 1.000 ou não inteiro
- **THEN** a rota responde 400 pedindo para conferir o limite

### Requirement: Cota mensal em caracteres por provedor
O sistema SHALL contar o uso de voz em caracteres em `AiUsage` (custo zero) por serviço e calcular a cota do mês de Brasília por CHAVE (`ttsQuota` em `src/lib/studio/cost.ts`): chave própria soma o que a organização mandou com chave própria; chave da casa soma o que todas as organizações mandaram com ela. O limite é o campo `monthlyChars` da chave ou o padrão do provedor (Azure 500.000, Google 1.000.000). Na chave da casa, `voiceQuota` MUST aplicar também o `voiceCharsCap` da conta e valer o mais apertado. O nível MUST ser `ok` abaixo de 80%, `alerta` de 80% e `esgotada` em 100% (`quotaState` em `vozes.ts`). (01/12/2026, commit decc2f2)

#### Scenario: Aviso em 80%
- **WHEN** a organização usou 850 de 1.000 caracteres na chave própria do Azure
- **THEN** o nível é `alerta` e o texto começa com "Azure: 85% da cota"

#### Scenario: Cota esgotada na cadeia
- **WHEN** a cota do Azure passou de 100% e há chave do Google
- **THEN** `runChain` de voz pula o Azure sem chamá-lo, registra "cota grátis do mês esgotada" e usa o Google

#### Scenario: Uso separado por provedor
- **WHEN** a organização usou caracteres no Google
- **THEN** esse uso não entra na cota do Azure

### Requirement: Estado das vozes da conta
O sistema SHALL responder em `GET /api/estudio/vozes`, para Azure e Google, se a conta tem chave (própria ou da casa liberada), se é da casa, a região, a cota (`QuotaState` com `scope`) e o texto do aviso, além da data do catálogo e da cobertura de prévias (`cloudStatus` em `src/lib/studio/tts-cloud.ts`). A resposta MUST nunca conter a chave e só considera chaves da organização da sessão. (01/12/2026, commit decc2f2)

#### Scenario: Chave de outra organização
- **WHEN** só a organização B tem chaves `azure` e `googletts`
- **THEN** para a organização A os dois provedores aparecem com `configured: false` e o JSON de B não contém o valor das chaves

### Requirement: Usar a voz no canal
O sistema SHALL gravar em `POST /api/estudio/vozes/usar` (`{ project, template?, voice: { name, provider, rate, pitch, style } }`) a voz da nuvem no padrão de vídeo escolhido do projeto ou, sem escolha, no principal; sem padrão nenhum MUST criar "Padrão do canal" já como principal (`setTemplateVoice` em `src/lib/studio/cenas.ts`). O provedor é `google` quando informado assim, edge-tts quando `edge` e `azure` nos demais casos; a voz passa pela validação do padrão. (01/12/2026, commit decc2f2)

#### Scenario: Projeto sem padrão
- **WHEN** o projeto não tem padrão de vídeo
- **THEN** a resposta traz o padrão criado e `created: true`

#### Scenario: Projeto de outra conta
- **WHEN** o projeto não pertence à organização da sessão
- **THEN** nada é gravado

### Requirement: Padrão de vídeo com voz da nuvem
O sistema SHALL aceitar em `TemplateSettings.voice` os campos `provider` (`azure` ou `google`) e `style`, validando que a voz existe no catálogo daquele provedor e que o estilo está na lista de estilos da voz (`validateSettings` em `src/lib/studio/cenas-spec.ts`); sem `provider`, a voz MUST ser uma das vozes edge-tts de `VOICES`. Uma voz informada sem provedor que não está em `VOICES` mas está no catálogo recebe o provedor correspondente. O idioma do vídeo (`langOf`) sai do idioma da voz da nuvem. (01/12/2026, commit decc2f2)

#### Scenario: Estilo que a voz não tem
- **WHEN** o padrão traz uma voz do Azure com estilo fora da lista dela
- **THEN** a validação recusa com "estilo de voz desconhecido para esta voz"

#### Scenario: Voz edge-tts segue igual
- **WHEN** o padrão usa uma voz de `VOICES` sem provedor
- **THEN** o padrão é aceito como antes, sem `provider` nem `style`

### Requirement: Narração do Reel com cenas pela nuvem
O sistema SHALL, no trabalho `reel_cenas` com padrão de voz da nuvem, pedir a chave e a cota (`cloudForJob`) e mandar ao motor a voz, o estilo, a voz de reserva do edge-tts e a chave/região (`runCenasJob`). Sem chave ou com cota esgotada, MUST narrar direto no edge-tts com a voz de reserva: a mesma voz se existir no edge-tts, senão a do mesmo idioma e gênero (`edgeFallback`). Os caracteres narrados pela nuvem MUST ser registrados no uso por provedor com custo zero, inclusive quando houve queda para o edge-tts (`recordCloudChars`), e `state.voz` e as notas do rascunho dizem qual provedor narrou e por quê. (01/12/2026, commit decc2f2)

#### Scenario: Padrão com voz do Google
- **WHEN** a conta tem chave `googletts` e o padrão usa voz do Google
- **THEN** o vídeo é narrado pelo Google, `state.voz.provedor` é `google` e os caracteres vão para o serviço `googletts`

#### Scenario: Nuvem recusando
- **WHEN** o Azure recusa durante a narração
- **THEN** o vídeo sai inteiro no edge-tts com a voz parecida e a nota diz "porque o Azure não respondeu"

#### Scenario: Reserva por idioma e gênero
- **WHEN** a voz é `pt-BR-Chirp3-HD-Kore` (Google, feminina)
- **THEN** a reserva no edge-tts é `pt-BR-FranciscaNeural`

### Requirement: Motor de narração pela nuvem
O motor `estudio/cenas.py` (op `tts`) SHALL narrar pela nuvem quando `voz.provider` e `nuvem.provider` coincidem: Azure por WebSocket (`wss://<região>.tts.speech.microsoft.com/...`) com SSML, marcas de palavra `WordBoundary` e chave no cabeçalho, estimando as marcas quando a voz (MAI-Voice) não as envia; Google por REST `text:synthesize` com texto puro e marcas estimadas pela duração (`estimate_words`). Cada fala tem até 2 tentativas; se qualquer fala falhar, TODAS as falas MUST ser refeitas no edge-tts com a voz de reserva (o vídeo nunca mistura vozes). A saída traz `falas`, `provedor` (`azure`, `google` ou `edge`), `nuvem_chars` e `aviso`. (01/12/2026, commit decc2f2)

#### Scenario: Falha na terceira fala
- **WHEN** a nuvem narra duas falas e falha na terceira
- **THEN** todas as falas são refeitas no edge-tts, `provedor` é `edge` e `nuvem_chars` conta os caracteres das duas primeiras

#### Scenario: Teste sem rede
- **WHEN** `STUDIO_TTS_FAKE` é `nuvem_falha` (só testes)
- **THEN** o motor simula a nuvem recusando e cai no edge-tts

### Requirement: Adaptadores de voz da nuvem no Reel simples
O sistema SHALL registrar os adaptadores `VOICE.azure` (SSML com velocidade em %, tom em Hz e estilo por `mstts:express-as`, texto escapado) e `VOICE.googletts` (texto puro, velocidade em `speakingRate`, tom convertido para semitons e omitido em vozes Chirp) em `src/lib/studio/providers.ts`, usando a voz do campo `voice` da chave ou as padrões `pt-BR-FranciscaNeural` e `pt-BR-Chirp3-HD-Kore`. A chave MUST ir só no cabeçalho (`Ocp-Apim-Subscription-Key` ou `X-Goog-Api-Key`), e áudio com menos de 500 bytes é tratado como resposta inválida. (01/12/2026, commit decc2f2)

#### Scenario: Chirp HD com tom
- **WHEN** o corpo do Google é montado para uma voz Chirp com tom diferente de zero
- **THEN** só `speakingRate` é enviado, sem `pitch`

#### Scenario: Voz do Azure inválida
- **WHEN** o nome da voz não casa com o formato `xx-XX-Nome[:variante]`
- **THEN** o adaptador recusa com "voz do Azure inválida"

### Requirement: Tela Estúdio › Vozes
O sistema SHALL oferecer a aba "Vozes" no Estúdio (`src/components/studio/VozesTab.tsx`) com filtros de idioma, provedor e tipo, vozes separadas em masculinas e femininas com o selo do provedor e do tipo, estilos traduzidos, botão de play da prévia e "Usar no canal", que abre um diálogo para escolher projeto, padrão, estilo, velocidade e tom (o tom só aparece se a voz aceita: não em Chirp do Google nem em `nova`). A tela MUST mostrar por provedor o aviso de cota (barra e texto) ou, sem chave, que os vídeos com aquela voz saem no edge-tts, com atalho para Chaves de IA. (01/12/2026, commit decc2f2)

#### Scenario: Gravar no padrão
- **WHEN** o usuário confirma "Gravar no padrão" no diálogo
- **THEN** a tela chama `POST /api/estudio/vozes/usar` e mostra que a voz agora é a do padrão, indicando se o padrão foi criado

#### Scenario: Sem chave do provedor
- **WHEN** a conta não tem chave do Google
- **THEN** a tela avisa que as prévias tocam mas os vídeos com voz do Google saem com a voz gratuita até cadastrar a chave

### Requirement: Lista de voz do Padrão com todas as vozes da nuvem
A aba Padrões de vídeo (`src/components/studio/PadroesTab.tsx`) SHALL listar no campo Voz todas as vozes do catálogo agrupadas em "Azure · masculinas", "Azure · femininas", "Google · masculinas", "Google · femininas" (ordenadas por idioma e nome, com idioma e tipo no rótulo) e depois o grupo "Grátis (edge-tts)". Ao escolher uma voz da nuvem, o padrão MUST gravar `provider` e `name`, zerar o tom se a voz não aceita tom e manter o estilo só se a voz não mudou; uma voz salva que não está mais no catálogo continua aparecendo como opção. Ao lado do campo há um botão ▶ que toca a prévia (`previewUrl`), exibido quando a voz escolhida tem `preview: true` no catálogo. (01/12/2026, commit dd1458e)

#### Scenario: Trocar para voz Chirp
- **WHEN** o usuário escolhe uma voz Chirp do Google num padrão com tom +4 Hz
- **THEN** o padrão passa a ter `provider: "google"`, a voz escolhida e tom 0

#### Scenario: Voltar para edge-tts
- **WHEN** o usuário escolhe uma voz do grupo "Grátis (edge-tts)"
- **THEN** o padrão grava só nome, velocidade e tom, sem `provider` nem `style`
