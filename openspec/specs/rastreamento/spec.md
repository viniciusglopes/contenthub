# Rastreamento de site, vendas e API de Conversões

## Purpose
Fornece um script público por projeto que registra visitas, toques de atribuição (UTMs, ids de clique e de anúncio), leads de formulário e cliques para checkout; recebe vendas da Hotmart e da Kiwify por webhook autenticado, liga cada venda ao lead certo e move a etapa no CRM; e envia eventos Lead, InitiateCheckout e Purchase à API de Conversões da Meta com dados da pessoa em hash. Tudo nasce desligado, com chaves por variável de ambiente e por cliente.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Chaves do rastreamento
O sistema MUST só aceitar eventos do script e vendas quando `TRACKING_ENABLED` for `true` E a organização tiver `trackingEnabled` (ligado pelo administrador em Admin > Clientes), permitindo configurar sites e integrações mesmo desligado.

#### Scenario: Evento com rastreamento desligado
- **WHEN** o script envia um evento e alguma das duas chaves está desligada
- **THEN** a rota responde 204 e nada é gravado

#### Scenario: Venda com rastreamento desligado
- **WHEN** chega uma venda autenticada com as chaves desligadas ou a integração pausada
- **THEN** a resposta é 200 com `ignored: "desligado"` (o provedor não reenvia) e nada é guardado

### Requirement: Chaves da API de Conversões
O sistema MUST só enviar eventos à API de Conversões quando `CAPI_ENABLED` for `true`, a organização tiver `capiEnabled` e o site tiver `capi.enabled` com pixel e token preenchidos; caso contrário registra o evento em `CapiLog` como `skipped` com o motivo.

#### Scenario: Cliente sem CAPI ligada
- **WHEN** um lead do site geraria evento Lead e a organização não tem `capiEnabled`
- **THEN** nada é enviado à Meta e o log mostra `skipped` com "Envio à Meta desligado para esta conta"

#### Scenario: Ligar envio sem pixel ou token
- **WHEN** o dono tenta `capiEnabled: true` num site sem pixel ou sem token
- **THEN** a resposta é 400 no campo `capiEnabled`

### Requirement: Sites de rastreamento
O sistema MUST permitir só ao dono criar, editar e apagar o script de rastreamento, um por projeto da organização, com chave pública aleatória, domínios permitidos e de checkout (até 20 cada, só domínio), aviso de cookies (texto até 300), consentimento exigido por padrão, pixel numérico de 10 a 20 dígitos, token da CAPI criptografado (30+ caracteres sem espaço) e código de teste `^[A-Z0-9]{4,20}$`.

#### Scenario: Segundo script no mesmo projeto
- **WHEN** o dono cria um site para um projeto que já tem um
- **THEN** a resposta é 400 "Este projeto já tem um script de rastreamento."

#### Scenario: Apagar site
- **WHEN** o dono apaga o site
- **THEN** os visitantes e eventos desse site são apagados junto

#### Scenario: Token nunca devolvido
- **WHEN** a tela lê o site
- **THEN** recebe só `hasToken` e nunca o token da CAPI

### Requirement: Script público
O sistema MUST servir em `GET /api/t/[key]/script` um JavaScript com apenas a configuração do próprio site (chave, endereço de eventos, consentimento, aviso de cookies e domínios de checkout padrão mais os do site), com cache público de 300 s, CORS aberto e `nosniff`.

#### Scenario: Chave inexistente
- **WHEN** a chave não existe, foge de `^[\w-]{10,24}$` ou a organização está inativa
- **THEN** a resposta é 404 com o comentário "site não encontrado"

#### Scenario: Consentimento exigido
- **WHEN** o site exige consentimento e o visitante ainda não aceitou
- **THEN** o script não grava cookie nem envia evento até o aceite

### Requirement: Coleta de eventos do script
O sistema MUST aceitar em `POST /api/t/[key]/evento` apenas eventos `page_view`, `lead` e `initiate_checkout` de até 8 KB, com id de visitante de 24 hex, de host permitido pelos domínios do site (ou subdomínio; sem domínios cadastrados, qualquer host), no máximo 60 por minuto por IP (guardado só em hash), e responder sem dado do cliente.

#### Scenario: Domínio não permitido
- **WHEN** o evento vem de um host fora dos domínios do site
- **THEN** a resposta é 403

#### Scenario: Evento sem consentimento
- **WHEN** o site exige consentimento e o evento chega sem `c: true`
- **THEN** a resposta é 204 e o evento é descartado

#### Scenario: Limites
- **WHEN** o corpo passa de 8 KB ou o IP passa de 60 eventos no minuto
- **THEN** a resposta é 413 ou 429; corpo que não é JSON dá 400 e tipo ou visitante inválido dá 400

#### Scenario: Visita registrada
- **WHEN** chega um `page_view` válido
- **THEN** o visitante guarda primeiro e último toque, `fbc` (do cookie ou montado do `fbclid`) e `fbp`, com validade de 395 dias, e o site soma o acesso

### Requirement: Lead pelo formulário do site
O sistema MUST transformar um evento `lead` em lead do CRM somente com e-mail ou telefone válido e `consent: true`, com origem `landing`, etiqueta `site`, consentimento de canal `landing`, o primeiro toque do visitante como primeiro toque do lead, ligando visitante e eventos anteriores ao contato e enviando o evento Lead à API de Conversões com o mesmo `eventId` do pixel.

#### Scenario: Lead sem autorização
- **WHEN** o evento `lead` traz e-mail mas `consent` diferente de `true`
- **THEN** só o evento é registrado e nenhum lead é criado

#### Scenario: Clique para o checkout
- **WHEN** um visitante já ligado a um contato envia `initiate_checkout`
- **THEN** a linha do tempo do lead ganha "Clicou para o checkout" e, se houver `eventId`, sai InitiateCheckout para a CAPI (só se o site ligou `initiateCheckout`)

### Requirement: Webhook de vendas Hotmart e Kiwify
O sistema MUST receber vendas em `POST /api/vendas/[provider]/[key]` apenas para `hotmart` ou `kiwify`, chave de 16 a 40 caracteres de uma integração de organização ativa, corpo até 256 KB, conferindo a autenticação antes de guardar: hottok (cabeçalho `X-HOTMART-HOTTOK` ou campo do corpo) na Hotmart e `?signature=` HMAC-SHA1 do corpo cru na Kiwify.

#### Scenario: Integração inexistente
- **WHEN** o provedor ou a chave não batem com nenhuma integração
- **THEN** a resposta é 404 "Integração não encontrada."

#### Scenario: Autenticação inválida
- **WHEN** o hottok ou a assinatura não conferem
- **THEN** a resposta é 401 e nada é guardado
- **AND** corpo que não é JSON recebe 400 e corpo acima de 256 KB recebe 413

#### Scenario: Venda repetida
- **WHEN** o provedor reenvia a mesma transação com o mesmo tipo
- **THEN** a resposta é 200 com `status: "duplicate"` e nada muda

#### Scenario: Evento sem transação
- **WHEN** o corpo não traz transação (nem id de abandono)
- **THEN** a resposta é 200 com `ignored: "evento sem transação"`

### Requirement: Ligação da venda ao lead e efeitos no CRM
O sistema MUST ligar a venda ao lead pelo `src`/`sck` do visitante do script, depois por e-mail, depois por telefone; comprador sem lead (exceto abandono) vira lead com origem `sale`, etiqueta `cliente` e consentimento de canal `purchase`. Na compra aprovada grava o valor se o lead não tinha e move para a etapa configurada (padrão: primeira etapa de ganho; `-` desliga); reembolso e chargeback movem para `stageOnRefund` se houver; carrinho abandonado põe a etiqueta `carrinho-abandonado`.

#### Scenario: Compra aprovada de lead do site
- **WHEN** chega `PURCHASE_APPROVED` com `src` igual ao id de um visitante ligado a um lead
- **THEN** a venda fica com `matchedBy: "src"`, a linha do tempo ganha "Compra aprovada" com o valor, o último toque é atualizado e o lead vai para a etapa de ganho

#### Scenario: Comprador desconhecido
- **WHEN** a compra traz e-mail de alguém que não está no CRM
- **THEN** é criado um lead com origem `sale` e a venda fica com `matchedBy: "new"`

### Requirement: Evento Purchase na API de Conversões
O sistema MUST, em toda venda aprovada, tentar enviar Purchase com `event_id` `purchase.<provedor>.<transação>`, valor e moeda, usando o site do visitante, ou o do projeto da integração, ou qualquer site com CAPI ligada, e gravar o resultado na venda (`capi`), ou `sem site` se não houver nenhum.

#### Scenario: Sem site configurado
- **WHEN** uma compra aprovada chega numa organização sem site de rastreamento
- **THEN** a venda é guardada com `capi: "sem site"` e nada vai à Meta

### Requirement: Dados da pessoa enviados à Meta
O sistema MUST enviar e-mail, telefone (só dígitos, com 55 para número brasileiro sem código), primeiro e último nome e `external_id` somente em SHA-256, e `fbc`, `fbp`, IP e user agent sem hash; sem nenhum dado de casamento (em, ph, external_id, fbc, fbp ou IP) o envio é pulado; o log guarda só quais chaves foram, nunca os valores.

#### Scenario: Evento sem dado de casamento
- **WHEN** um evento não tem nenhum identificador da pessoa
- **THEN** o log fica `skipped` com "Sem nenhum dado da pessoa para a Meta casar."

#### Scenario: Erro da Meta
- **WHEN** a Meta recusa o envio
- **THEN** o log fica `failed` com código e mensagem da resposta

### Requirement: Evento de teste da CAPI
O sistema MUST permitir só ao dono enviar em `POST /api/rastreio/sites/[id]/testar` um evento Lead de teste com o código de teste do Gerenciador de Eventos, respeitando as três chaves.

#### Scenario: Sem código de teste
- **WHEN** o site não tem `testEventCode`
- **THEN** a resposta é 400 no campo `testEventCode`

#### Scenario: Teste enviado
- **WHEN** as chaves estão ligadas e o código existe
- **THEN** o evento vai com `test_event_code` e o log fica com status `test`

### Requirement: Integrações de venda
O sistema MUST permitir só ao dono criar até 20 integrações por organização (Hotmart ou Kiwify) com chave aleatória de 128 bits na URL, segredo obrigatório de 8 a 200 caracteres sem espaço guardado criptografado, projeto, funil e etapas de aprovação e reembolso válidas no funil.

#### Scenario: Integração sem segredo
- **WHEN** o dono cria uma integração sem hottok ou token
- **THEN** a resposta é 400 no campo `secret`

#### Scenario: Etapa inválida
- **WHEN** `stageOnApproved` não existe no funil e não é `-`
- **THEN** a resposta é 400 "Etapa não existe neste funil."

### Requirement: Painel de rastreamento
O sistema MUST devolver em `GET /api/rastreio` (qualquer membro) o estado das chaves de rastreamento e CAPI, projetos, sites, integrações, 30 vendas recentes, 30 envios à Meta e totais de vendas por tipo nos últimos 30 dias; `GET /api/rastreio/vendas` lista até 300 vendas (padrão 100, filtro `tipo`) e `GET /api/rastreio/capi` os últimos 100 envios.

#### Scenario: Membro consulta vendas
- **WHEN** um membro chama `GET /api/rastreio/vendas?tipo=approved`
- **THEN** recebe só as vendas aprovadas da própria organização, com nome do contato ligado e como foi ligado
