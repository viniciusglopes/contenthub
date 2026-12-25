# Rastreamento do site e vendas

## Purpose
Rastreamento próprio por organização: script primário do site (visitante, primeiro/último toque, consentimento de cookies), webhooks de venda da Hotmart e da Kiwify ligados aos leads do CRM, envio à API de Conversões da Meta (CAPI) e números de atribuição (receita, CPA, ROAS).
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes: src/lib/tracking/*, src/app/api/rastreio/*, src/app/api/t/[key]/*, src/app/api/vendas/[provider]/[key], src/models/Tracking.ts e src/lib/crm/reports.ts.

## Requirements

### Requirement: Chaves de liga/desliga do rastreamento
O sistema SHALL só registrar eventos do script e vendas quando a variável `TRACKING_ENABLED` for `true` E `Organization.trackingEnabled` for `true`. Com qualquer uma desligada, o endpoint de evento MUST responder 204 sem gravar nada e o webhook de venda MUST responder 200 com `ignored: "desligado"` sem gravar (para o provedor não reenviar). A configuração de sites e integrações SHALL continuar possível com as chaves desligadas, e `GET /api/rastreio` SHALL informar o estado das chaves e a mensagem correspondente.

#### Scenario: Organização sem rastreamento ligado
- **WHEN** o script envia um `page_view` e `Organization.trackingEnabled` é falso
- **THEN** a resposta é 204 e nenhum `TrackEvent` ou `TrackVisitor` é criado

#### Scenario: Venda com chave geral desligada
- **WHEN** a Hotmart envia uma venda autenticada e `TRACKING_ENABLED` não é `true`
- **THEN** a resposta é 200 com `ignored: "desligado"` e nenhuma `Sale` é gravada

### Requirement: Permissões das rotas de rastreamento
O sistema SHALL exigir acesso `owner` (dono ou administrador) para criar, editar e apagar sites (`/api/rastreio/sites*`), enviar evento de teste CAPI (`POST /api/rastreio/sites/[id]/testar`) e criar, editar e apagar integrações de venda (`/api/rastreio/integracoes*`). Leitura do painel (`GET /api/rastreio`), vendas (`GET /api/rastreio/vendas`) e registro CAPI (`GET /api/rastreio/capi`) MUST aceitar qualquer usuário logado da organização. O script, o evento e o webhook de venda MUST ser públicos e nunca devolver dado do cliente.

#### Scenario: Usuário comum cria site
- **WHEN** um usuário sem `canManage` chama `POST /api/rastreio/sites`
- **THEN** a resposta é 403

### Requirement: Site de rastreamento por projeto
O sistema SHALL permitir um único site de rastreamento por projeto da organização, com chave pública sorteada (64 bits, hex), domínios permitidos e domínios de checkout (até 20 cada), `requireConsent` e `banner` ligados por padrão, texto do aviso de até 300 caracteres e pixel com 10 a 20 dígitos. O token CAPI MUST ser guardado criptografado, ter ao menos 30 caracteres sem espaços e nunca ser devolvido (só `hasToken`). Apagar o site MUST apagar seus visitantes e eventos.

#### Scenario: Segundo site no mesmo projeto
- **WHEN** o dono cria um site para um projeto que já tem um
- **THEN** a resposta é 400 "Este projeto já tem um script de rastreamento."

#### Scenario: Ligar CAPI sem pixel
- **WHEN** o dono envia `capiEnabled: true` sem pixel ou sem token
- **THEN** a resposta é 400 pedindo o pixel e o token

### Requirement: Script do site
O sistema SHALL servir em `GET /api/t/[key]/script` (público, cache de 300 s, CORS aberto) um script sem biblioteca que: guarda um id de visitante (`_chv`) e o primeiro/último toque (`_cht`) em cookies do próprio site por 400 dias; lê `utm_*`, `utm_id`, `campaign_id`, `adset_id`, `ad_id`, `fbclid` (vira `_fbc`), `gclid`, `ttclid` e a referência externa; envia `page_view`, `lead` e `initiate_checkout` para `/api/t/[key]/evento`; decora links dos domínios de checkout (lista padrão com Hotmart, Kiwify, Eduzz, Monetizze etc. mais os do site) com `src`/`sck` = id do visitante e as UTMs; e, com o pixel da Meta na página, dispara o mesmo evento com o mesmo `eventID`. Com `requireConsent`, o script MUST NOT gravar cookie nem enviar evento até o aceite (aviso próprio ou `chTrack.consent(true)`); recusar MUST apagar `_chv` e `_cht`. Chave inexistente MUST responder 404.

#### Scenario: Visitante ainda não aceitou cookies
- **WHEN** o site exige consentimento e o visitante não aceitou
- **THEN** o script só mostra o aviso e não envia evento nem grava `_chv`

#### Scenario: Clique em link de checkout
- **WHEN** o visitante com consentimento clica num link `pay.hotmart.com`
- **THEN** o link ganha `src` e `sck` com o id do visitante e as UTMs do último toque, e é enviado `initiate_checkout` com um `eventID`

### Requirement: Recebimento de eventos do script
O sistema SHALL aceitar em `POST /api/t/[key]/evento` corpo de até 8 KB e MUST responder: 404 para chave inexistente ou organização inativa; 400 para tipo fora de `page_view`/`lead`/`initiate_checkout` ou id de visitante que não seja hex de 24 caracteres; 204 sem gravar quando o site exige consentimento e o evento chega sem `c: true`; 403 quando o domínio da página não está em `domains` (lista vazia = qualquer domínio, subdomínios aceitos); 429 acima de 60 eventos por minuto por IP (só hash do IP). Aceito, o sistema SHALL atualizar o visitante (último toque, `fbc`/`fbp`, contagem de páginas, validade de 395 dias), gravar o `TrackEvent` sem a parte de consulta da URL e somar `hits` do site.

#### Scenario: Domínio não autorizado
- **WHEN** o site tem `domains: ["meusite.com.br"]` e o evento vem de `outro.com`
- **THEN** a resposta é 403

#### Scenario: Excesso de eventos
- **WHEN** o mesmo IP envia o 61º evento no mesmo minuto
- **THEN** a resposta é 429

### Requirement: Lead vindo do site
O sistema SHALL, num evento `lead` com e-mail ou telefone válido E `lead.consent === true`, criar ou atualizar o lead no CRM pela entrada única (`upsertLead`) com origem `landing`, etiqueta `site` e consentimento do canal `landing`, aplicar também o primeiro toque do visitante ao lead, ligar o visitante e todos os seus eventos ao lead e enviar o evento `Lead` à CAPI. Sem a caixinha de consentimento marcada, o lead MUST NOT ser criado.

#### Scenario: Formulário com data-ch-lead sem a caixinha
- **WHEN** o formulário é enviado sem `ch_consent` marcado
- **THEN** o evento chega com `consent: false` e nenhum lead é criado

### Requirement: Integrações de venda Hotmart e Kiwify
O sistema SHALL permitir até 20 integrações por organização, cada uma com provedor `hotmart` ou `kiwify`, chave de URL sorteada de 128 bits (`/api/vendas/<provedor>/<chave>`), segredo obrigatório de 8 a 200 caracteres sem espaços guardado criptografado, funil opcional, etapa ao aprovar (`""` = primeira etapa de ganho, `"-"` = não mexe) e etapa no reembolso/chargeback (`""` = não mexe), validadas contra o funil. Integração pausada (`active: false`) MUST responder 200 sem gravar.

#### Scenario: Criar integração sem segredo
- **WHEN** o dono cria uma integração Kiwify sem token
- **THEN** a resposta é 400 pedindo o token do webhook

### Requirement: Autenticação dos webhooks de venda
O sistema SHALL, em `POST /api/vendas/[provider]/[key]`, recusar corpo acima de 256 KB (413), chave/provedor desconhecido ou organização inativa (404), JSON inválido (400) e autenticação inválida (401) antes de qualquer gravação. Para a Hotmart, o `hottok` (cabeçalho `X-HOTMART-HOTTOK` ou campo `hottok` do corpo) MUST ser comparado ao segredo em tempo constante; para a Kiwify, `?signature=` MUST ser o HMAC-SHA1 hex do corpo cru com o token. Evento sem transação MUST responder 200 com `ignored: "evento sem transação"`.

#### Scenario: Assinatura Kiwify errada
- **WHEN** a Kiwify envia uma venda com `signature` que não bate com o HMAC do corpo
- **THEN** a resposta é 401 e nada é gravado

### Requirement: Idempotência e tipos de venda
O sistema SHALL traduzir os eventos dos provedores para `approved`, `refunded`, `chargeback`, `abandoned`, `pending`, `canceled` ou `other`, e MUST gravar no máximo uma `Sale` por (organização, provedor, transação, tipo); a repetição MUST responder `status: "duplicate"` sem novo efeito. Na Kiwify o valor vem em centavos (`Commissions.charge_amount`) e é convertido para reais; carrinho abandonado da Hotmart, sem transação, usa `abandono:<id do evento>`.

#### Scenario: Hotmart reenvia a mesma aprovação
- **WHEN** chega pela segunda vez `PURCHASE_APPROVED` da mesma transação
- **THEN** a resposta é 200 com `status: "duplicate"` e o lead não é alterado de novo

#### Scenario: Reembolso depois da aprovação
- **WHEN** chega `PURCHASE_REFUNDED` de uma transação já aprovada
- **THEN** é gravada uma nova `Sale` do tipo `refunded`

### Requirement: Ligação da venda ao lead
O sistema SHALL procurar o lead da venda nesta ordem: `src`/`sck` igual ao id de um visitante do script ligado a um lead (`matchedBy: "src"`), e-mail do comprador, telefone do comprador; não achando e havendo e-mail ou telefone (e não sendo abandono), MUST criar um lead com origem `sale`, etiqueta `cliente` e consentimento do canal `purchase`. Com lead, o sistema SHALL registrar a venda na linha do tempo, aplicar o toque (do visitante ou dos parâmetros do checkout) ao primeiro/último toque, e: na aprovação, preencher o valor do lead se vazio e mover para a etapa configurada; no reembolso/chargeback, mover para `stageOnRefund` com o motivo; no abandono, somar a etiqueta `carrinho-abandonado`.

#### Scenario: Comprador novo
- **WHEN** uma venda aprovada traz um e-mail que não existe no CRM
- **THEN** é criado um lead de origem "Venda (checkout)" com `matchedBy: "new"` e ele vai para a primeira etapa de ganho do funil

#### Scenario: Carrinho abandonado de quem não é lead
- **WHEN** chega um abandono com e-mail desconhecido
- **THEN** a venda é gravada com `matchedBy: "none"` e nenhum lead é criado

### Requirement: API de Conversões com três chaves
O sistema SHALL enviar eventos à CAPI (`POST /{pixel}/events`) somente quando `CAPI_ENABLED` for `true`, `Organization.capiEnabled` for `true` e o site tiver `capi.enabled` com pixel e token. Caso contrário, MUST gravar `CapiLog` com status `skipped` e o motivo. `InitiateCheckout` MUST ser pulado sem `capi.initiateCheckout` no site; evento sem nenhum dado casável (em, ph, external_id, fbc, fbp ou IP) MUST ser pulado. A compra aprovada SHALL gerar `Purchase` com `event_id` `purchase.<provedor>.<transação>` e `action_source` `system_generated`, usando o site do visitante, o do projeto da integração ou o primeiro com CAPI ligada (sem site = `capi: "sem site"` na venda). Com código de teste preenchido, o envio MUST ir com `test_event_code` e status `test`.

#### Scenario: Conta com CAPI desligada
- **WHEN** uma venda aprovada chega e `Organization.capiEnabled` é falso
- **THEN** nada é enviado à Meta e o `CapiLog` fica `skipped` com "Envio à Meta desligado para esta conta..."

#### Scenario: Evento de teste
- **WHEN** o dono chama `POST /api/rastreio/sites/[id]/testar` sem código de teste no site
- **THEN** a resposta é 400 pedindo o código de teste

### Requirement: Hash e privacidade dos dados enviados à Meta
O sistema SHALL normalizar e aplicar SHA-256 em e-mail (minúsculas, sem espaços), telefone (só dígitos, sem zero à esquerda, com 55 quando tem 10 ou 11 dígitos), primeiro nome, último nome e `external_id`, e MUST enviar `fbc`, `fbp`, IP e user agent sem hash (`fbc`/`fbp` só no formato `fb.N.N...`). O `CapiLog` MUST guardar só os nomes das chaves enviadas e a resposta da Meta, nunca os valores da pessoa.

#### Scenario: Registro do envio
- **WHEN** um `Lead` é enviado com e-mail e telefone
- **THEN** o `CapiLog` guarda `keys` como `["em","ph",...]` sem os valores

### Requirement: Prazos de retenção
O sistema SHALL apagar automaticamente (índices TTL do MongoDB) `TrackEvent` 180 dias depois do evento, `CapiLog` 90 dias depois do envio e `TrackVisitor` quando vence `expiresAt` (renovado a cada evento para 395 dias, cerca de 13 meses). O contador de limite por IP MUST expirar em 5 minutos.

#### Scenario: Visitante sumido
- **WHEN** um visitante não volta por mais de 395 dias
- **THEN** o registro `TrackVisitor` é removido pelo TTL

### Requirement: Atribuição de receita, CPA e ROAS
O sistema SHALL somar no relatório `GET /api/crm/relatorios` as vendas `approved` (vendas e receita) e `refunded`/`chargeback` (reembolsos) com data no período, atribuídas pelo toque do lead ligado ou, sem lead, pelos ids de campanha/conjunto/anúncio do toque da própria venda, e SHALL calcular CPA = gasto / vendas e ROAS = (receita − reembolsos) / gasto apenas nas linhas em que o id bate com o gasto do Tráfego. O painel `GET /api/rastreio` SHALL mostrar, por tipo, a quantidade e o valor das vendas dos últimos 30 dias.

#### Scenario: Linha sem gasto ligado
- **WHEN** um grupo tem vendas, mas nenhum gasto com o mesmo id no período
- **THEN** a linha mostra receita e vendas com `cpa` e `roas` nulos
