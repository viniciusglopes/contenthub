# Rastreamento

## Purpose
O Rastreamento liga visitas do site, leads e vendas às campanhas: um script por projeto grava primeiro e último toque no próprio site e manda eventos ao servidor, webhooks da Hotmart e da Kiwify registram vendas e as atribuem aos leads do CRM, e a API de Conversões da Meta (CAPI) recebe Lead, InitiateCheckout e Purchase pelo servidor. Rotas em `src/app/api/rastreio/**`, `src/app/api/t/**` e `src/app/api/vendas/**`, regras em `src/lib/tracking/**`, modelos em `src/models/Tracking.ts`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Chaves de ligação
O sistema SHALL receber eventos do script e vendas só com as duas chaves ligadas: variável `TRACKING_ENABLED=true` e `trackingEnabled` na organização. O envio à API de Conversões MUST exigir três chaves: variável `CAPI_ENABLED=true`, `capiEnabled` na organização e, no site, `capi.enabled` com pixel e token preenchidos. Com chave desligada a configuração continua possível e a tela mostra a mensagem do motivo.

#### Scenario: Rastreamento desligado na conta
- **WHEN** o script envia um evento de uma organização com `trackingEnabled` desligado
- **THEN** a resposta é 204 e nada é gravado

#### Scenario: CAPI desligada
- **WHEN** um evento elegível para a Meta ocorre com qualquer uma das três chaves desligada
- **THEN** nada é enviado e um registro `skipped` com o motivo é gravado em `CapiLog`

### Requirement: Visão geral
O sistema SHALL devolver em `GET /api/rastreio` (membros) a situação das chaves de rastreamento e CAPI, os projetos, os sites, as integrações, as 30 vendas mais recentes, os 30 últimos registros de envio à Meta e os totais de vendas dos últimos 30 dias por tipo. `GET /api/rastreio/vendas` SHALL listar vendas filtráveis por `tipo`, com `limite` padrão 100 e máximo 300.

#### Scenario: Lista de vendas limitada
- **WHEN** um membro pede `GET /api/rastreio/vendas?limite=1000`
- **THEN** são devolvidas no máximo 300 vendas da organização, da mais recente para a mais antiga

### Requirement: Cadastro de sites
O sistema SHALL permitir só ao dono criar (`POST /api/rastreio/sites`), editar e apagar (`/api/rastreio/sites/[id]`) um script de rastreamento por projeto, com chave aleatória, domínios permitidos e de checkout (até 20 cada), exigência de consentimento e aviso de cookies ligados por padrão, texto do aviso até 300 caracteres, id do pixel (10 a 20 dígitos), token da CAPI (30+ caracteres, guardado cifrado), código de teste e envio de InitiateCheckout. Apagar o site SHALL remover os visitantes e eventos dele.

#### Scenario: Segundo script no mesmo projeto
- **WHEN** o dono cria um site para um projeto que já tem script
- **THEN** a resposta é 400 no campo `project`

#### Scenario: Ligar CAPI sem pixel
- **WHEN** o dono envia `capiEnabled: true` sem pixel ou sem token
- **THEN** a resposta é 400 no campo `capiEnabled`

### Requirement: Script público do site
O sistema SHALL servir `GET /api/t/[key]/script` sem login, como JavaScript com CORS aberto e cache de 300 s, contendo só a configuração do próprio site; chave inexistente ou organização inativa responde 404. O script MUST guardar primeiro/último toque (UTMs, ids de campanha/conjunto/anúncio, fbclid, gclid, ttclid, referência) e o id do visitante em cookies do próprio site, não gravar nem enviar nada antes do aceite quando o consentimento é exigido, enviar `page_view`, `lead` e `initiate_checkout` por sendBeacon, decorar links de checkout com `src`/`sck` e UTMs, transformar formulários com `data-ch-lead` em lead e repetir o evento no pixel da Meta com o mesmo eventID.

#### Scenario: Visitante recusa cookies
- **WHEN** o site exige consentimento e o visitante clica em Recusar
- **THEN** o script não envia eventos e apaga os cookies de visitante e de toque

### Requirement: Recebimento de eventos do script
O sistema SHALL aceitar `POST /api/t/[key]/evento` com corpo em texto JSON até 8 KB e responder sem dados do cliente: 413 acima do tamanho, 400 para JSON, tipo ou id de visitante inválidos, 404 para chave desconhecida, 403 quando o domínio da página não está entre os permitidos, 429 acima de 60 eventos por minuto por IP (só o hash do IP é guardado) e 204 nos demais casos. Sem consentimento quando exigido, o evento é descartado com 204.

#### Scenario: Domínio não autorizado
- **WHEN** o evento vem de uma página cujo domínio não está na lista do site
- **THEN** a resposta é 403 e nada é gravado

#### Scenario: Lead com autorização
- **WHEN** chega um evento `lead` com e-mail ou telefone válido e `consent: true`
- **THEN** o lead é criado ou atualizado no CRM com origem `landing` e etiqueta `site`, o visitante e seus eventos são ligados ao lead e um evento Lead é encaminhado à CAPI

### Requirement: Integrações de venda
O sistema SHALL permitir só ao dono criar (`POST /api/rastreio/integracoes`), editar e apagar (`/api/rastreio/integracoes/[id]`) integrações Hotmart ou Kiwify, até 20 por organização, com chave aleatória de 128 bits na URL do webhook, segredo obrigatório (hottok ou token, 8 a 200 caracteres sem espaço, guardado cifrado), projeto, funil e etapas para compra aprovada (`-` desliga) e para reembolso.

#### Scenario: Criar sem segredo
- **WHEN** o dono cria uma integração sem informar o segredo
- **THEN** a resposta é 400 no campo `secret`

#### Scenario: Provedor desconhecido
- **WHEN** `provider` não é `hotmart` nem `kiwify`
- **THEN** a resposta é 400 no campo `provider`

### Requirement: Webhook público de vendas
O sistema SHALL receber `POST /api/vendas/[provider]/[key]` sem login, até 256 KB (413 acima). Integração ou organização inexistente/inativa MUST responder 404; JSON inválido 400; autenticação inválida 401 (Hotmart: hottok no cabeçalho `X-HOTMART-HOTTOK` ou no corpo; Kiwify: `?signature=` HMAC-SHA1 do corpo cru). Com as chaves desligadas ou integração pausada SHALL responder 200 com `ignored: "desligado"` sem guardar. A venda é idempotente por transação e tipo (`duplicate`).

#### Scenario: Reenvio da mesma transação
- **WHEN** o provedor reenvia o mesmo evento da mesma transação
- **THEN** a resposta é 200 com `status: "duplicate"` e nada é duplicado

#### Scenario: Assinatura Kiwify errada
- **WHEN** a assinatura não confere com o corpo cru e o token
- **THEN** a resposta é 401 "Autenticação inválida."

### Requirement: Atribuição da venda ao lead
O sistema SHALL ligar a venda ao lead pelo id de visitante (`src`/`sck` vindo do script), depois pelo e-mail e depois pelo telefone; comprador não encontrado (fora de carrinho abandonado) SHALL virar lead novo com origem `sale` e etiqueta `cliente`. Com lead, a venda entra na linha do tempo e atualiza o toque; compra aprovada preenche o valor vazio e move para a etapa configurada (padrão: primeira etapa de ganho); reembolso ou chargeback move para a etapa de reembolso, se configurada; carrinho abandonado adiciona a etiqueta `carrinho-abandonado`.

#### Scenario: Compra aprovada de lead existente
- **WHEN** chega uma compra aprovada cujo e-mail pertence a um lead da organização
- **THEN** a venda é gravada com `matchedBy: "email"`, o lead vai para a etapa de ganho e um evento Purchase é encaminhado à CAPI

### Requirement: Envio à API de Conversões
O sistema SHALL enviar eventos à Meta em `POST /{pixel-id}/events` com o token do site, com dados da pessoa em hash SHA-256 e `event_id` para deduplicação com o pixel. O envio MUST ser pulado (registro `skipped`) quando falta qualquer chave, quando é InitiateCheckout com essa opção desligada no site, ou quando não há nenhum dado para casar (em, ph, external_id, fbc, fbp ou IP). Cada tentativa SHALL gerar um registro em `CapiLog` com status (`sent`, `test`, `skipped`, `failed`), quais chaves foram usadas e a resposta da Meta, nunca os valores da pessoa. `GET /api/rastreio/capi` lista os 100 últimos registros.

#### Scenario: Purchase sem site
- **WHEN** chega uma compra aprovada e a organização não tem nenhum site aplicável
- **THEN** nada é enviado e a venda fica com `capi: "sem site"`

### Requirement: Evento de teste da CAPI
O sistema SHALL permitir só ao dono disparar `POST /api/rastreio/sites/[id]/testar`, que envia um evento Lead de teste com o código de teste do Gerenciador de Eventos, sujeito às mesmas três chaves.

#### Scenario: Sem código de teste
- **WHEN** o site não tem `testEventCode`
- **THEN** a resposta é 400 no campo `testEventCode` e nada é enviado
