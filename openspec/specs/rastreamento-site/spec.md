# Rastreamento: script do site, eventos e redirecionador

## Purpose
Descreve o rastreamento próprio do site do cliente: o cadastro do script por projeto (`/api/rastreio/sites`), o script público `GET /api/t/<chave>/script`, o recebimento de eventos `POST /api/t/<chave>/evento` (visitas, leads e cliques de checkout), a visão geral `GET /api/rastreio` e o redirecionador de links da DM `GET /api/r/<org>/<código>`. Lógica em `src/lib/tracking/collect.ts`, `script.ts`, `overview.ts` e `src/lib/automations/links.ts`; modelos em `src/models/Tracking.ts`. Variável citada só pelo nome: `TRACKING_ENABLED`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Duas chaves para coletar
A coleta de eventos MUST acontecer somente com `TRACKING_ENABLED=true` e `Organization.trackingEnabled` ligados; com alguma desligada, o evento é aceito com 204 e descartado. A configuração dos sites continua possível com as chaves desligadas.

#### Scenario: Cliente sem rastreamento ligado
- **WHEN** chega um evento válido para um site de organização com `trackingEnabled` falso
- **THEN** a resposta é 204 e nada é gravado

### Requirement: Um script por projeto, configurado pelo dono
Criar, editar e apagar sites MUST exigir o dono da organização. Cada projeto da organização SHALL ter no máximo um site, com chave pública sorteada de 64 bits, domínios permitidos e domínios de checkout (até 20 cada), consentimento exigido e aviso de cookies ligados por padrão, texto do aviso de até 300 caracteres e pixel numérico; apagar o site MUST apagar seus visitantes e eventos.

#### Scenario: Segundo script no mesmo projeto
- **WHEN** o dono cria um site para um projeto que já tem um
- **THEN** a resposta é 400 "Este projeto já tem um script de rastreamento."

#### Scenario: Pixel inválido
- **WHEN** o `pixelId` enviado não tem de 10 a 20 dígitos
- **THEN** a resposta é 400 "Id do pixel inválido (só números)."

### Requirement: Script público de primeiro-partido
`GET /api/t/<chave>/script` SHALL devolver JavaScript com só a configuração do próprio site (chave, endpoint, consentimento, aviso, domínios de checkout padrão mais os do site), com cache público de 5 minutos e CORS aberto, ou 404 para chave desconhecida ou organização inativa. O script lê UTMs, `fbclid` (gera `fbc`), `gclid`, `ttclid` e ids de campanha/conjunto/anúncio, guarda primeiro e último toque e o id do visitante em cookies do próprio site.

#### Scenario: Chave inexistente
- **WHEN** o script é pedido com uma chave que não existe
- **THEN** a resposta é 404 com o comentário "site não encontrado"

### Requirement: Consentimento do visitante
Com `requireConsent`, o script MUST não gravar cookie nem enviar evento até o aceite (pelo aviso próprio ou por `chTrack.consent(true)`); recusar apaga os cookies de visitante e toque. O servidor também SHALL descartar com 204 eventos sem a marca de consentimento quando o site exige.

#### Scenario: Evento sem aceite
- **WHEN** o servidor recebe um evento com `c` diferente de `true` de um site que exige consentimento
- **THEN** a resposta é 204 e o evento é descartado

### Requirement: Validação e limites do evento
O endpoint de evento MUST aceitar corpo de até 8 KB, tipo `page_view`, `lead` ou `initiate_checkout`, id de visitante de 24 caracteres hexadecimais, host da página dentro dos domínios permitidos (vazio = qualquer) e no máximo 60 eventos por minuto por IP (guardando só o hash); as respostas SHALL ser apenas códigos, sem dados do cliente.

#### Scenario: Domínio não permitido
- **WHEN** o evento vem de um host fora da lista de domínios do site
- **THEN** a resposta é 403

#### Scenario: Excesso por IP
- **WHEN** o mesmo IP envia o 61º evento no mesmo minuto
- **THEN** a resposta é 429

### Requirement: Visitante e eventos com retenção limitada
Cada evento aceito SHALL atualizar o visitante (primeiro toque só na criação, último toque, `fbc`/`fbp`, contagem de visitas) e gravar um `TrackEvent` com o endereço sem a parte de consulta; visitantes MUST expirar 13 meses após a última visita e eventos em 180 dias.

#### Scenario: Visita com UTM nova
- **WHEN** um visitante existente volta com novas UTMs
- **THEN** só o `lastTouch` do visitante muda e `pageViews` soma 1

### Requirement: Lead pelo formulário do site
Um evento `lead` com e-mail ou telefone válido e `consent: true` SHALL criar ou atualizar o lead com origem `landing`, etiqueta `site`, consentimento do canal `landing`, aplicar o primeiro toque do visitante ao lead, ligar visitante e eventos ao contato e enviar o evento `Lead` à API de Conversões (sujeito às chaves dela). Sem consentimento, nenhum lead é criado.

#### Scenario: Formulário sem caixinha marcada
- **WHEN** chega um evento `lead` com e-mail e `consent` falso
- **THEN** o evento é gravado, mas nenhum lead é criado

### Requirement: Clique de checkout
Links para domínios de checkout SHALL ser decorados pelo script com `src`/`sck` iguais ao id do visitante e as UTMs do último toque; o clique gera `initiate_checkout`, que registra "Clicou para o checkout" na linha do tempo do lead ligado e, com id de evento, tenta enviar `InitiateCheckout` à API de Conversões.

#### Scenario: Visitante já é lead
- **WHEN** um visitante ligado a um lead clica num link de checkout
- **THEN** a linha do tempo do lead recebe um evento `checkout`

### Requirement: Redirecionador de links da DM
`GET /api/r/<org>/<código>` SHALL, para um código válido da organização, somar um clique ao link e à automação, registrar o clique na linha do tempo do contato quando `?k=` traz a chave opaca dele, e redirecionar com 302 sem referência; código desconhecido MUST responder 404.

#### Scenario: Código inexistente
- **WHEN** alguém abre um link com código que não existe na organização
- **THEN** a resposta é 404 "Link não encontrado."

### Requirement: Visão geral do rastreamento
`GET /api/rastreio` SHALL devolver a situação das chaves de rastreamento e da API de Conversões, os projetos, sites (com URL e trecho do script, sem o token da API, apenas `hasToken`), integrações de venda, as 30 vendas mais recentes, os 30 últimos envios à Meta e os totais de vendas por tipo nos últimos 30 dias.

#### Scenario: Site com token
- **WHEN** um site tem token da API de Conversões salvo
- **THEN** a visão geral mostra `capi.hasToken: true` e não devolve o token
