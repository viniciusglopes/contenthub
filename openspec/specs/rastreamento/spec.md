# Rastreamento de site, vendas e API de Conversões

## Purpose
Script próprio por projeto que registra origem e visitas do site do cliente, webhooks de venda da Hotmart e da Kiwify ligados aos leads e envio de eventos à API de Conversões da Meta. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Chaves de liga/desliga
O sistema SHALL coletar eventos e vendas somente com `TRACKING_ENABLED=true` e `Organization.trackingEnabled`, e enviar à Meta somente com `CAPI_ENABLED=true`, `Organization.capiEnabled` e o envio ligado no site (com pixel e token).

#### Scenario: Coleta desligada
- **WHEN** o script envia um evento com o rastreamento desligado
- **THEN** a resposta é 204 e nada é guardado

#### Scenario: Envio à Meta desligado
- **WHEN** um evento seria enviado com alguma chave de CAPI desligada
- **THEN** o registro fica `skipped` com o motivo

### Requirement: Site rastreado
O sistema MUST permitir somente ao dono criar, editar e apagar o site de rastreamento (um por projeto), com domínios, consentimento, aviso de cookies, pixel e token de CAPI cifrado. Apagar o site remove visitantes e eventos.

#### Scenario: Segundo site no mesmo projeto
- **WHEN** o projeto já tem um script
- **THEN** a criação é recusada com 400

#### Scenario: Ligar envio sem token
- **WHEN** o dono liga o CAPI sem pixel ou token
- **THEN** a gravação é recusada com 400

### Requirement: Script do site
O sistema SHALL servir em `GET /api/t/[key]/script` um script público que guarda primeiro e último toque em cookies do próprio site, envia `page_view`, `lead` e `initiate_checkout` e acrescenta `src`/`sck`/UTMs aos links de checkout. Com consentimento exigido (padrão), nada é gravado nem enviado antes do aceite.

#### Scenario: Chave desconhecida
- **WHEN** a chave não existe
- **THEN** a resposta é 404

### Requirement: Recebimento de eventos
O sistema MUST validar `POST /api/t/[key]/evento`: corpo de até 8 KB, tipo conhecido, id de visitante de 24 caracteres hexadecimais, domínio permitido (lista vazia aceita qualquer um) e teto de 60 eventos por minuto por IP (guardado como hash). A resposta não traz dado algum.

#### Scenario: Domínio não permitido
- **WHEN** o evento vem de um host fora da lista
- **THEN** a resposta é 403

#### Scenario: Excesso
- **WHEN** o IP passa de 60 eventos no minuto
- **THEN** a resposta é 429

### Requirement: Lead do formulário do site
O sistema SHALL criar ou atualizar o lead no CRM somente quando o evento `lead` traz e-mail ou telefone e consentimento marcado, ligando o visitante e seus eventos ao contato.

#### Scenario: Sem caixinha marcada
- **WHEN** o evento `lead` vem sem consentimento do formulário
- **THEN** o evento é registrado mas nenhum lead é criado

### Requirement: Webhook de vendas
O sistema MUST receber vendas em `POST /api/vendas/[provider]/[key]` (hotmart ou kiwify, corpo até 256 KB), autenticando pelo hottok (Hotmart) ou pela assinatura HMAC-SHA1 (Kiwify) com o segredo cifrado da integração, e ser idempotente por provedor, transação e tipo.

#### Scenario: Autenticação inválida
- **WHEN** o hottok ou a assinatura não confere
- **THEN** a resposta é 401

#### Scenario: Integração pausada ou chave desligada
- **WHEN** a autenticação confere mas o recebimento está desligado
- **THEN** a resposta é 200 e nada é guardado

#### Scenario: Reenvio
- **WHEN** a mesma transação e tipo chegam de novo
- **THEN** o resultado é `duplicate` sem repetir efeitos

### Requirement: Atribuição e efeitos da venda
O sistema SHALL ligar a venda ao contato pelo `src`/`sck` do script, depois e-mail, depois telefone; criar o lead quando o comprador não existe (exceto carrinho abandonado); registrar na linha do tempo; e mover a etapa conforme a integração (na aprovação, a primeira etapa de ganho por padrão; `-` não mexe; no reembolso ou chargeback só se configurado).

#### Scenario: Carrinho abandonado
- **WHEN** chega um abandono de um contato conhecido
- **THEN** ele recebe a etiqueta `carrinho-abandonado`

### Requirement: Envio à API de Conversões
O sistema SHALL enviar `Lead`, `InitiateCheckout` (se ligado no site) e `Purchase` com os dados da pessoa em hash SHA-256 (IP, navegador, `fbc` e `fbp` sem hash), com `event_id` para deduplicação com o pixel.

#### Scenario: Sem dado para casar
- **WHEN** não há e-mail, telefone, id externo, `fbc`, `fbp` nem IP
- **THEN** o envio é `skipped`

#### Scenario: Evento de teste
- **WHEN** o dono chama `POST /api/rastreio/sites/[id]/testar` sem código de teste
- **THEN** a resposta é 400

### Requirement: Registro e retenção
O sistema MUST registrar cada envio de CAPI apenas com os nomes das chaves enviadas, nunca os valores, e apagar eventos do site após 180 dias, logs de CAPI após 90 dias e visitantes 395 dias após a última visita.

#### Scenario: Consulta do log
- **WHEN** o usuário chama `GET /api/rastreio/capi`
- **THEN** vê situação, chaves usadas e resposta da Meta, sem dados pessoais
