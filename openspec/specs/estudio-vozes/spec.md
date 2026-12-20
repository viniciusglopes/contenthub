# Estúdio: vozes Azure e Google

## Purpose
O Estúdio oferece vozes da nuvem (Azure Speech e Google Cloud Text-to-Speech) para narrar os Reels com cenas, além das vozes gratuitas do edge-tts. O catálogo é um arquivo versionado (`src/lib/studio/voices-catalog.json`, gerado por `scripts/vozes-nuvem.mjs`) com vozes de pt-BR, es-MX, es-US e es-ES; cada voz tem uma prévia em MP3 gerada uma vez e servida como arquivo, sem gastar cota. A aba Vozes permite filtrar, ouvir e "usar no canal" (gravar a voz no Padrão de vídeo do projeto). A narração do vídeo usa a chave da organização ou, se o administrador liberou, a chave da casa, com controle de cota grátis mensal e reserva no edge-tts. Documentado em 20/12/2026 a partir do código da main (commit 2182b0c). A cadeia de chaves e os limites estão em `hub-de-ia`; os padrões de vídeo e os trabalhos, em `estudio-criacao`.

## Requirements

### Requirement: Catálogo de vozes da nuvem
O sistema SHALL carregar o catálogo de `voices-catalog.json` (data de conferência em `checkedAt`), com cada voz descrita por provedor (`azure` ou `google`), id, nome, idioma (`pt-BR`, `es-MX`, `es-US`, `es-ES`), gênero (`M`/`F`), tipo (`padrao`, `hd` ou `nova`), variante, estilos e marca `preview` (voz Azure ainda não GA na Microsoft). O catálogo MUST ser usado tanto pela tela quanto pelo servidor, e uma voz só MUST ser aceita num padrão se existir no catálogo do provedor indicado ou na lista de vozes gratuitas do edge-tts.

#### Scenario: Voz desconhecida no padrão
- **WHEN** um padrão é salvo com `voice.provider: "google"` e um nome que não está no catálogo do Google
- **THEN** a validação recusa com "voz desconhecida" (400 "O padrão precisa de ajuste: ...")

#### Scenario: Estilo que a voz não tem
- **WHEN** um padrão grava um `style` que não consta nos estilos da voz da nuvem escolhida
- **THEN** a validação recusa com "estilo de voz desconhecido para esta voz"

### Requirement: Prévia por slug servida como arquivo
O sistema SHALL servir a prévia em `GET /api/estudio/vozes/previa/{slug}` (acesso `org`), onde o slug é `<provedor>-<id>` com `:` trocado por `__` e `.` por `-`. O slug MUST casar com `^(azure|google)-[A-Za-z]{2}-[A-Za-z]{2}-[A-Za-z0-9_-]{1,70}$` e corresponder a uma voz do catálogo; o arquivo MUST ser procurado primeiro em `<MEDIA_DIR>/_vozes/` e depois em `estudio/vozes/`, valendo só arquivo com mais de 500 bytes. Encontrado, MUST responder 200 com `audio/mpeg`, `Content-Length`, `Cache-Control: private, max-age=86400` e `X-Content-Type-Options: nosniff`; caso contrário, 404 "Prévia não encontrada." com `no-store`. Ouvir a prévia MUST NOT chamar o provedor nem gastar cota, e a rota MUST NOT expor dado de organização.

#### Scenario: Slug fora do catálogo
- **WHEN** alguém pede `/api/estudio/vozes/previa/azure-pt-BR-Inexistente`
- **THEN** a resposta é 404 "Prévia não encontrada."

#### Scenario: Prévia existente
- **WHEN** a sessão pede o slug de uma voz do catálogo cujo MP3 existe
- **THEN** o áudio é transmitido como `audio/mpeg` com cache privado de 1 dia

### Requirement: Estado das vozes por provedor
O sistema SHALL responder em `GET /api/estudio/vozes` (acesso `org`), para Azure e Google, se a organização tem chave (`configured`), se é da casa (`house`), a região e o estado da cota do mês com um texto pronto (`quotaText`), além de `checkedAt` e a cobertura de prévias (`total` e `ready`). O catálogo em si MUST NOT ir nesta resposta (vai junto com a tela).

#### Scenario: Conta sem chave do Google
- **WHEN** a organização não tem chave do Google TTS e a da casa não está liberada para ela
- **THEN** o provedor `google` vem com `configured: false`, `quota: null` e `quotaText` vazio

### Requirement: Chave de voz própria ou da casa
O sistema SHALL resolver a chave de voz pela cadeia da finalidade `voz`: primeiro as chaves da organização (serviços `azure` e `googletts`), depois as da casa. A chave da casa de `azure` ou `googletts` MUST valer só se a conta tem `studio.useHouse` diferente de `false` E `studio.houseVoice: true` (liberado pelo administrador). A chave do Azure MUST exigir o campo Região (`^[a-z0-9]{3,30}$`); os campos opcionais "Voz do Reel simples" e "Cota mensal (caracteres)" (4 a 10 dígitos) MUST ser validados pelo padrão de cada serviço.

#### Scenario: Chave da casa sem liberação
- **WHEN** existe chave da casa do Azure ativa, mas a organização não tem `studio.houseVoice: true`
- **THEN** a organização é tratada como sem chave do Azure (vídeos saem no edge-tts)

#### Scenario: Azure sem região
- **WHEN** o dono salva uma chave `azure` sem o campo Região
- **THEN** a resposta é 400 "Preencha o campo \"Região\"."

### Requirement: Cota grátis mensal e limite da conta
O sistema SHALL calcular a cota de voz por chave no mês de Brasília: chave própria soma os caracteres da organização com chave própria; chave da casa soma os caracteres de TODAS as organizações com a chave da casa (agregação entre organizações só de contagem). O limite MUST ser o campo "Cota mensal" da chave ou o padrão do provedor (Azure 500 mil, Google 1 milhão). Na chave da casa, MUST valer também `studio.voiceCharsCap` da conta, prevalecendo o mais apertado. O nível MUST ser `ok` abaixo de 80%, `alerta` de 80% a menos de 100% e `esgotada` a partir de 100%, com texto que avisa que em 100% os vídeos passam para o edge-tts.

#### Scenario: Cota em 85%
- **WHEN** a organização usou 425 mil de 500 mil caracteres do Azure no mês
- **THEN** o estado é `alerta` com o texto "Azure: 85% da cota grátis do mês já foi usada ..."

#### Scenario: Cota esgotada na cadeia
- **WHEN** a cadeia de voz encontra uma chave `azure` ou `googletts` com cota `esgotada`
- **THEN** a chave não é chamada, a tentativa é registrada como "cota grátis do mês esgotada" e a cadeia passa ao próximo provedor

### Requirement: Usar no canal
O sistema SHALL gravar a voz em `POST /api/estudio/vozes/usar` (acesso `org`) com `{ project, template?, voice: { name, provider, rate, pitch, style } }`, conferindo que o projeto é da organização. Com `template`, MUST usar esse padrão do projeto (404 se não existir); sem ele, o padrão principal, ou o mais antigo; sem nenhum padrão, MUST criar "Padrão do canal" como principal e responder `created: true`. As configurações MUST passar pela validação do padrão (voz, estilo, velocidade e tom dentro dos limites). `provider: "edge"` MUST gravar como voz gratuita (sem provedor); ausente ou outro valor diferente de `google` MUST virar `azure`.

#### Scenario: Projeto sem padrão
- **WHEN** o usuário usa uma voz do Google num projeto sem nenhum padrão de vídeo
- **THEN** é criado "Padrão do canal" como principal com essa voz e a resposta traz `created: true`

#### Scenario: Padrão de outro projeto
- **WHEN** o pedido informa um `template` que não pertence ao projeto
- **THEN** a resposta é 404 (padrão não encontrado)

### Requirement: Narração do vídeo pela nuvem com reserva no edge-tts
O sistema SHALL, no trabalho `reel_cenas` cujo padrão tem voz da nuvem, obter a chave e a cota (`cloudForJob`); havendo chave e cota disponível, MUST mandar ao motor `estudio/cenas.py` o provedor, a chave, a região, o estilo e a voz gratuita de reserva (a mesma voz no edge-tts se existir lá, senão a do mesmo idioma e gênero). Sem chave ou com cota esgotada, MUST narrar direto no edge-tts com a voz de reserva e registrar o motivo. Se a nuvem falhar em qualquer fala, TODAS as falas MUST ser refeitas no edge-tts (o vídeo nunca mistura vozes). Os caracteres enviados à nuvem MUST ser registrados em `AiUsage` (finalidade `voz`, unidade caracteres, custo zero, marcando falha quando caiu no edge-tts). A narração fica guardada na pasta do trabalho para uma retomada não refazer, e as notas do rascunho MUST dizer qual narração foi usada (Azure Speech, Google Cloud Text-to-Speech ou edge-tts com o motivo).

#### Scenario: Chave da voz não liberada para a rede
- **WHEN** a voz do padrão usa uma chave que não está liberada para todas as redes do vídeo
- **THEN** a criação do vídeo responde 400 explicando como liberar, sem trocar a voz escondido

#### Scenario: Provedor recusa no meio do vídeo
- **WHEN** a Azure falha na terceira fala de um vídeo com voz da Azure
- **THEN** todas as falas são refeitas no edge-tts com a voz de reserva, o uso é gravado com erro "falhou; narrado no edge-tts" e as notas do post citam o edge-tts

#### Scenario: Sem chave do provedor
- **WHEN** o padrão usa voz do Google e a organização não tem chave do Google utilizável
- **THEN** o vídeo é narrado no edge-tts e o aviso registrado é "nenhuma chave do Google cadastrada (Hub de IA › Chaves de IA)"

### Requirement: Parâmetros aceitos por cada provedor
O sistema SHALL enviar ao Google texto puro com a velocidade em `audioConfig.speakingRate` e o tom convertido para semitons (limitado a ±20), omitindo o tom em vozes Chirp; nome de voz do Google fora do padrão MUST ser recusado. As vozes Chirp do Google e as do tipo `nova` (Azure MAI-Voice) MUST ser tratadas como sem ajuste de tom (`acceptsPitch` falso), e a tela MUST gravar tom 0 para elas. No Azure, o motor narra por WebSocket com marcas de palavra; nas vozes MAI-Voice e no Google as marcas de palavra são estimadas.

#### Scenario: Escolher voz Chirp
- **WHEN** o usuário escolhe uma voz Chirp do Google no diálogo "Usar no canal"
- **THEN** o campo de tom não aparece ("Esta voz não aceita ajuste de tom.") e o pedido vai com `pitch: 0`

### Requirement: Aba Vozes
O sistema SHALL exibir na aba Vozes do Estúdio, para cada provedor, o aviso da cota (barra, chave própria ou da plataforma, região) ou, sem chave, o aviso de que os vídeos saem no edge-tts com atalho para Hub de IA › Chaves de IA. A lista MUST filtrar por idioma (pt-BR, es-MX, es-US, es-ES), provedor (Azure e Google, Azure, Google) e tipo (Todas, Padrão, HD, Nova), separar em Masculinas e Femininas com contagem, permitir tocar/parar a prévia de cada voz, mostrar estilos (até 5 e "+N estilos"), marcar "Em uso no canal" a voz do padrão principal do projeto e abrir o diálogo "Usar no canal" (projeto, padrão, estilo, velocidade, tom).

#### Scenario: Filtrar por idioma
- **WHEN** o usuário escolhe "Espanhol (México)"
- **THEN** só as vozes `es-MX` aparecem, separadas em masculinas e femininas

### Requirement: Lista de voz no Padrão de vídeo
O sistema SHALL mostrar no seletor de voz da aba Padrões de vídeo todas as vozes da nuvem agrupadas por provedor e gênero ("Azure · masculinas", "Azure · femininas", "Google · masculinas", "Google · femininas"), ordenadas por idioma e nome, com rótulo `nome (variante) · idioma · tipo`, seguidas do grupo "Grátis (edge-tts)". Voz da nuvem gravada que saiu do catálogo MUST continuar aparecendo como opção. Ao trocar para uma voz que não aceita tom, MUST zerar o tom; o estilo só MUST ser mantido se a voz não mudou. O botão ▶ de prévia ao lado do seletor só MUST aparecer quando a voz da nuvem escolhida tem a marca `preview` do catálogo.

#### Scenario: Escolher voz da Azure no padrão
- **WHEN** o usuário seleciona uma voz do grupo "Azure · femininas"
- **THEN** o padrão passa a ter `voice.provider: "azure"` e o nome da voz, mantendo a velocidade

### Requirement: Gerar prévias pela plataforma
O sistema SHALL oferecer ao administrador `GET /api/admin/vozes` (total, prontas e lista das que faltam) e `POST /api/admin/vozes` com `{ provider, force?, locale?, ids? }`. Provedor diferente de `azure`/`google` MUST responder 400; sem chave da casa ativa do provedor MUST responder 400 pedindo para cadastrá-la em Hub de IA › Chaves de IA, parte Plataforma; chave da casa não liberada para conteúdo sem rede definida também MUST responder 400. A geração MUST usar só a chave da casa, gravar em `<MEDIA_DIR>/_vozes/` de forma atômica (arquivo temporário e rename), pular as que já existem salvo `force: true`, limitar `ids` a 200, aceitar `locale` só entre os quatro idiomas, usar o texto de prévia em português ou espanhol conforme o idioma, esperar 350 ms entre vozes e 30 s por chamada, e registrar auditoria `estudio.vozes_previas` com feitas, caracteres e falhas.

#### Scenario: Gerar sem chave da casa
- **WHEN** o administrador pede prévias do Google sem chave da casa `googletts` ativa
- **THEN** a resposta é 400 pedindo para cadastrar a chave da casa do Google em Hub de IA › Chaves de IA, parte Plataforma

#### Scenario: Não administrador
- **WHEN** um usuário que não é administrador da plataforma chama `/api/admin/vozes`
- **THEN** a resposta é 404
