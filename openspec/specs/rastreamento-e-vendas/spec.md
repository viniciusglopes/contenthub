# Rastreamento e vendas

## Purpose
Script primeiro-partido para o site do cliente (toques UTM/cliques, leads, checkout), webhooks de venda Hotmart/Kiwify ligados ao CRM e envio de Lead/InitiateCheckout/Purchase à API de Conversões da Meta, tudo atrás de chaves desligadas por padrão. Lógica em `src/lib/tracking/*` e modelos em `src/models/Tracking.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Chaves de liga/desliga do rastreamento
O sistema SHALL só receber eventos e vendas quando `TRACKING_ENABLED === "true"` no servidor E `Organization.trackingEnabled === true` (`trackingSwitch` em `src/lib/tracking/collect.ts`); a configuração continua permitida com as chaves desligadas.

#### Scenario: Conta com rastreamento desligado
- **WHEN** o script envia um evento para `POST /api/t/[key]/evento` de uma organização com `trackingEnabled` falso
- **THEN** a rota responde 204 e nada é gravado

#### Scenario: Venda com chaves desligadas ou integração pausada
- **WHEN** um webhook autenticado chega e a chave global/da conta está desligada ou `integ.active` é falso
- **THEN** responde 200 com `{ ok: true, ignored: "desligado" }` sem guardar a venda

### Requirement: Script público do site
O sistema SHALL servir em `GET /api/t/[key]/script` (acesso `public`) um JavaScript gerado por `buildScript` (`src/lib/tracking/script.ts`) contendo apenas a configuração do site (chave, endpoint, consentimento, aviso, domínios de checkout padrão + do site), com `Cache-Control: public, max-age=300`, CORS `*` e `nosniff`.

#### Scenario: Chave inexistente ou organização inativa
- **WHEN** a chave não casa `^[\w-]{10,24}$`, não existe, ou a organização não está `active`
- **THEN** responde 404 com o corpo `/* site não encontrado */`

#### Scenario: Comportamento do script no navegador
- **WHEN** o script carrega com consentimento dado
- **THEN** grava primeiro/último toque no cookie `_cht` e id de visitante em `_chv` (400 dias), envia `page_view`, decora links de checkout com `src`/`sck` = id do visitante e UTMs, e dispara o pixel com o mesmo `eventID` enviado ao servidor

### Requirement: Consentimento antes de rastrear
O sistema SHALL, quando `requireConsent` do site não for `false` (padrão verdadeiro), não gravar cookies nem enviar eventos até o aceite (aviso próprio ou `chTrack.consent(true)`), e o servidor MUST descartar eventos sem `c === true`.

#### Scenario: Evento sem consentimento
- **WHEN** um evento chega com `requireConsent` ligado e `c` diferente de `true`
- **THEN** a rota responde 204 sem gravar nada

#### Scenario: Recusa no aviso
- **WHEN** o visitante clica em "Recusar"
- **THEN** o script grava `_chc=0` e apaga os cookies `_chv` e `_cht`

### Requirement: Coleta de eventos com limites
O sistema SHALL aceitar em `POST /api/t/[key]/evento` apenas JSON de até 8 KB (`MAX_EVENT_BYTES`) com tipo `page_view`, `lead` ou `initiate_checkout` e id de visitante de 24 hex, vindo de domínio permitido do site, limitado a 60 eventos por minuto por IP (hash com `AUTH_SECRET`), respondendo sempre sem dados do cliente.

#### Scenario: Corpo grande ou inválido
- **WHEN** o corpo passa de 8 KB ou não é JSON
- **THEN** responde 413 ou 400 respectivamente

#### Scenario: Domínio fora da lista
- **WHEN** o host da URL/origem não é igual nem subdomínio de `site.domains` (lista não vazia)
- **THEN** responde 403

#### Scenario: Excesso de eventos
- **WHEN** o mesmo IP passa de 60 eventos no minuto
- **THEN** responde 429

### Requirement: Lead pelo formulário do site
O sistema SHALL, para evento `lead` com e-mail ou telefone e `lead.consent === true`, criar/atualizar o contato no CRM (`upsertLead`, tag `site`, consentimento canal `landing`), aplicar o primeiro toque do visitante, ligar visitante e eventos ao contato e enviar `Lead` à API de Conversões.

#### Scenario: Formulário com data-ch-lead
- **WHEN** um formulário com `data-ch-lead` e caixa `ch_consent` marcada é enviado
- **THEN** o contato é criado/atualizado com origem no host e o evento `Lead` é enviado (ou registrado como pulado) em `CapiLog`

#### Scenario: Clique para checkout de visitante conhecido
- **WHEN** chega `initiate_checkout` de visitante já ligado a contato
- **THEN** registra "Clicou para o checkout" na linha do tempo e, havendo `eventId`, chama `sendCapi` com `InitiateCheckout`

### Requirement: Sites de rastreamento por projeto
O sistema SHALL permitir ao dono (acesso `owner`) criar (`POST /api/rastreio/sites`), editar (`PUT /api/rastreio/sites/[id]`) e excluir (`DELETE`) um único site por projeto, com chave sorteada de 8 bytes hex, domínios normalizados (máx. 20), pixel numérico de 10 a 20 dígitos e token CAPI cifrado; a resposta (`publicSite`) MUST expor só `hasToken`, nunca o token.

#### Scenario: Segundo site no mesmo projeto
- **WHEN** o dono cria um site para projeto que já tem um
- **THEN** recebe erro 400 "Este projeto já tem um script de rastreamento."

#### Scenario: Ligar envio sem pixel ou token
- **WHEN** `capiEnabled: true` é enviado sem `pixelId` ou token salvo
- **THEN** recebe erro 400 no campo `capiEnabled`

#### Scenario: Exclusão do site
- **WHEN** o dono exclui o site
- **THEN** visitantes e eventos daquele site são apagados junto

### Requirement: Webhook de venda Hotmart/Kiwify autenticado
O sistema SHALL receber vendas em `POST /api/vendas/[provider]/[key]` (acesso `public`, corpo até 256 KB) só para `hotmart` ou `kiwify` com chave de 16 a 40 caracteres, conferindo antes de guardar o hottok (`X-HOTMART-HOTTOK` ou `hottok` no corpo) ou a assinatura `?signature=` HMAC-SHA1 do corpo cru (Kiwify), em comparação de tempo constante.

#### Scenario: Autenticação inválida
- **WHEN** o hottok ou a assinatura não confere com o segredo da integração
- **THEN** responde 401 "Autenticação inválida."

#### Scenario: Integração inexistente
- **WHEN** provedor ou chave não correspondem a integração de organização ativa
- **THEN** responde 404

#### Scenario: Evento sem transação
- **WHEN** o corpo não traz id de transação (exceto abandono Hotmart, que usa o id do evento)
- **THEN** responde 200 com `ignored: "evento sem transação"`

### Requirement: Processamento idempotente da venda
O sistema SHALL gravar cada venda única por organização + provedor + `externalId` + tipo, ligar ao contato por `src`/`sck` do script, depois e-mail, depois telefone, ou criar lead novo (tag `cliente`, exceto abandono), registrar na linha do tempo e aplicar etapa configurada (`stageOnApproved`, padrão etapa `won`, `-` desliga; `stageOnRefund` para reembolso/chargeback; tag `carrinho-abandonado` para abandono).

#### Scenario: Reenvio do mesmo evento
- **WHEN** o provedor reenvia a mesma transação com o mesmo tipo
- **THEN** responde 200 com `status: "duplicate"` sem efeitos repetidos

#### Scenario: Compra aprovada
- **WHEN** chega uma venda `approved`
- **THEN** o contato muda para a etapa configurada, recebe `value` se vazio, e `Purchase` com `eventId` `purchase.<provedor>.<externalId>` é enviado ao site do visitante, do projeto ou o primeiro com CAPI ligada (senão `capi = "sem site"`)

### Requirement: Integrações de venda e listagem
O sistema SHALL permitir ao dono criar (`POST /api/rastreio/integracoes`), editar e excluir (`/api/rastreio/integracoes/[id]`) até 20 integrações, exigindo o segredo (8 a 200 caracteres, cifrado) e validando etapas contra o funil, devolvendo a URL do webhook; e SHALL listar vendas em `GET /api/rastreio/vendas` (filtro `tipo`, `limite` até 300, padrão 100).

#### Scenario: Criar sem segredo
- **WHEN** o dono cria integração sem hottok/token
- **THEN** recebe erro 400 no campo `secret`

#### Scenario: Visão geral
- **WHEN** um membro chama `GET /api/rastreio`
- **THEN** recebe estado das chaves, sites, integrações, 30 vendas recentes, 30 envios à Meta e totais dos últimos 30 dias por tipo

### Requirement: API de Conversões com três chaves e registro
O sistema SHALL enviar à Meta (`POST /{pixelId}/events`) somente com `CAPI_ENABLED === "true"`, `Organization.capiEnabled` e `site.capi.enabled` com pixel e token, com dados pessoais normalizados e em SHA-256 (em, ph com 55, fn, ln, external_id) e IP/UA/fbc/fbp sem hash; cada tentativa MUST gerar `CapiLog` com status `skipped`/`sent`/`test`/`failed` e só os nomes das chaves enviadas.

#### Scenario: Chave desligada
- **WHEN** qualquer das três chaves está desligada
- **THEN** grava `CapiLog` `skipped` com o motivo e não chama a Meta

#### Scenario: InitiateCheckout desligado no site ou sem dado da pessoa
- **WHEN** o evento é `InitiateCheckout` sem `capi.initiateCheckout`, ou não há em/ph/external_id/fbc/fbp/IP
- **THEN** grava `skipped` com o motivo

#### Scenario: Teste e registro
- **WHEN** o dono chama `POST /api/rastreio/sites/[id]/testar` com código de teste preenchido
- **THEN** envia um `Lead` com `test_event_code` e o resultado aparece em `GET /api/rastreio/capi` (últimos 100)

### Requirement: Retenção (TTL)
O sistema MUST expirar automaticamente dados de rastreamento por índices TTL em `src/models/Tracking.ts`: visitante 395 dias após a última visita (`expiresAt`), eventos em 180 dias e `CapiLog` em 90 dias.

#### Scenario: Evento antigo
- **WHEN** um `TrackEvent` passa de 180 dias
- **THEN** o MongoDB o remove pelo índice `expireAfterSeconds`
