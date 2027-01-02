# Estúdio: Vozes na nuvem

## Purpose
Oferece as vozes de narração do Azure Speech e do Google Cloud Text-to-Speech (pt-BR, es-MX, es-US e es-ES, a partir de `voices-catalog.json`), com prévias geradas uma vez e servidas como arquivo, controle da cota grátis do mês, reserva automática na voz gratuita do edge-tts e o "Usar no canal", que grava a voz no Padrão de vídeo. Rotas: `GET /api/estudio/vozes`, `GET /api/estudio/vozes/previa/[slug]`, `POST /api/estudio/vozes/usar`, `/api/admin/vozes`. Código: `src/lib/studio/vozes.ts`, `tts-cloud.ts`, `vozes-server.ts`, `cost.ts` (`ttsQuota`, `voiceQuota`). Prévias versionadas em `estudio/vozes/*.mp3`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Estado por provedor
`GET /api/estudio/vozes` SHALL informar, para Azure e Google, se a conta tem chave de voz utilizável (própria ou da casa), se é da casa, a região e a cota do mês com texto de aviso, além da data de conferência do catálogo e quantas prévias existem.

#### Scenario: Conta sem chave do Google
- **WHEN** a conta não tem chave própria nem acesso à da casa do Google
- **THEN** o provedor `google` volta com `configured: false` e sem cota

### Requirement: Chave da casa de voz só com liberação
A chave da casa dos serviços `azure` e `googletts` MUST valer apenas para a conta em que o administrador ligou `studio.houseVoice` (além de `useHouse` não estar desligado).

#### Scenario: Conta sem liberação
- **WHEN** existe chave da casa do Azure mas a conta não tem `houseVoice`
- **THEN** a voz do Azure aparece como não configurada para essa conta

### Requirement: Cota grátis do mês
A cota MUST ser contada em caracteres no mês de Brasília a partir das linhas de uso: chave própria conta o que a organização mandou; chave da casa conta o que todas as organizações mandaram com ela e, havendo `studio.voiceCharsCap`, também o limite da conta, valendo o mais apertado. O limite padrão é 500 mil caracteres (Azure) e 1 milhão (Google), trocável pelo campo "Cota mensal" da chave; o aviso sai em 80% e em 100% a cota é esgotada.

#### Scenario: 85% da cota
- **WHEN** a chave do Azure já usou 425 mil de 500 mil caracteres
- **THEN** o nível é `alerta` e o texto avisa que em 100% os vídeos passam para o edge-tts

#### Scenario: Limite da conta mais apertado
- **WHEN** a conta usa a chave da casa e atingiu o seu `voiceCharsCap` antes da cota da chave
- **THEN** a cota que vale é a da conta, com nível `esgotada`

### Requirement: Reserva no edge-tts
Quando a voz da nuvem não está disponível (sem chave, cota esgotada ou falha), a narração SHALL usar a voz gratuita do edge-tts: a mesma voz, se existir no edge-tts, senão a do mesmo idioma e gênero. Chave de voz da nuvem não liberada para as redes de destino MUST parar com aviso em vez de trocar a voz escondido.

#### Scenario: Chave restrita a outra rede
- **WHEN** o padrão usa voz do Azure e a chave só está liberada para YouTube, mas o conteúdo é para Instagram
- **THEN** a criação do trabalho responde 400 pedindo para liberar a chave ou escolher outra voz

### Requirement: Caracteres narrados no uso
Os caracteres enviados à nuvem SHALL ser registrados como uso de voz com custo zero, por provedor, inclusive quando a nuvem falha e o vídeo é narrado no edge-tts.

#### Scenario: Nuvem falhou
- **WHEN** a nuvem falha durante a narração de um vídeo
- **THEN** uma linha de uso com `ok: false` e erro "falhou; narrado no edge-tts" é gravada

### Requirement: Prévias servidas como arquivo
`GET /api/estudio/vozes/previa/[slug]` SHALL servir o MP3 da prévia (primeiro o regerado no volume de mídia em `_vozes`, depois o versionado em `estudio/vozes`) sem chamar o provedor; o nome MUST casar com o padrão de slug e estar no catálogo.

#### Scenario: Slug fora do catálogo
- **WHEN** o slug pedido não corresponde a nenhuma voz do catálogo
- **THEN** a rota responde 404 "Prévia não encontrada."

### Requirement: Regerar prévias pelo administrador
`POST /api/admin/vozes` SHALL ser exclusiva do administrador da plataforma e regerar as prévias de um provedor com a chave da casa ativa, opcionalmente por idioma, por lista de até 200 vozes e com `force`, espaçando os pedidos; a chave MUST estar liberada para "sem rede definida" e a ação é auditada.

#### Scenario: Sem chave da casa
- **WHEN** não há chave da casa ativa do provedor escolhido
- **THEN** a rota responde 400 pedindo para cadastrar a chave em Hub de IA › Chaves de IA

### Requirement: Usar no canal
`POST /api/estudio/vozes/usar` SHALL gravar provedor, voz, velocidade, tom e estilo no padrão escolhido do projeto ou, sem escolha, no principal; sem padrão nenhum, MUST criar "Padrão do canal" já como principal.

#### Scenario: Projeto sem padrão
- **WHEN** um membro usa uma voz num projeto sem padrões
- **THEN** o padrão "Padrão do canal" é criado com a voz e a resposta traz `created: true`
