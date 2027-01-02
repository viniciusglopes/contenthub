# Rastreamento: vendas Hotmart/Kiwify e API de Conversões

## Purpose
Descreve as integrações de venda (cadastro em `/api/rastreio/integracoes`, webhook público `POST /api/vendas/<hotmart|kiwify>/<chave>`, lista em `/api/rastreio/vendas`) e o envio de eventos à API de Conversões da Meta (`src/lib/tracking/capi.ts`, registro em `/api/rastreio/capi`, teste em `/api/rastreio/sites/<id>/testar`). Lógica em `src/lib/tracking/sales.ts` e `pure.ts`. Variáveis citadas só pelo nome: `TRACKING_ENABLED`, `CAPI_ENABLED`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Cadastro de integrações de venda pelo dono
Criar, editar e apagar integrações MUST exigir o dono da organização. O sistema SHALL aceitar provedor `hotmart` ou `kiwify`, no máximo 20 integrações por organização, exigir o hottok ou token do webhook (8 a 200 caracteres, sem espaço) guardado cifrado, sortear uma chave de 128 bits para a URL e validar projeto, funil e etapas ao aprovar/reembolsar contra o funil escolhido.

#### Scenario: Criar sem segredo
- **WHEN** o dono cria uma integração Hotmart sem hottok
- **THEN** a resposta é 400 pedindo para colar o hottok

#### Scenario: Etapa de outro funil
- **WHEN** `stageOnApproved` não existe no funil da integração
- **THEN** a resposta é 400 "Etapa não existe neste funil."

### Requirement: Autenticação do webhook de venda
O webhook MUST recusar corpo acima de 256 KB (413), chave ou provedor desconhecidos (404), JSON inválido (400) e autenticação inválida (401): na Hotmart pelo hottok do cabeçalho `X-HOTMART-HOTTOK` ou do corpo, na Kiwify pelo `?signature=` igual ao HMAC-SHA1 do corpo cru, ambos comparados em tempo constante.

#### Scenario: Assinatura da Kiwify errada
- **WHEN** a Kiwify envia uma venda com `signature` que não confere
- **THEN** a resposta é 401 "Autenticação inválida." e nada é guardado

### Requirement: Chaves desligadas respondem sem guardar
Com `TRACKING_ENABLED` ou `Organization.trackingEnabled` desligados, ou com a integração pausada, o webhook autenticado SHALL responder 200 com `ignored: "desligado"` e não guardar nada, para o provedor não ficar reenviando.

#### Scenario: Integração pausada
- **WHEN** chega uma venda autenticada para uma integração com `active` falso
- **THEN** a resposta é 200 `{ ok: true, ignored: "desligado" }`

### Requirement: Venda idempotente por transação e tipo
Cada venda SHALL ser gravada uma única vez por organização, provedor, transação e tipo (aprovada, reembolso, chargeback, abandono, pendente, cancelada ou outro), com valor, moeda, produto e parâmetros de origem; a repetição MUST ser respondida como `duplicate` sem reprocessar. Abandono da Hotmart sem transação usa o id do evento.

#### Scenario: Reenvio da mesma aprovação
- **WHEN** o provedor reenvia a mesma compra aprovada
- **THEN** a resposta é 200 com `status: "duplicate"` e nenhum efeito é repetido

### Requirement: Ligação da venda ao lead
O sistema SHALL ligar a venda ao lead nesta ordem: `src`/`sck` igual a um id de visitante do script (usando o contato do visitante), e-mail, telefone; sem contato e com e-mail ou telefone do comprador (exceto abandono), MUST criar um lead novo com origem "Venda", etiqueta `cliente` e consentimento do canal `purchase`. A forma de ligação fica em `matchedBy`.

#### Scenario: Comprador novo
- **WHEN** uma compra aprovada chega de um e-mail que não existe no CRM
- **THEN** um lead é criado com origem `sale` e a venda fica com `matchedBy: "new"`

### Requirement: Efeitos da venda no CRM
Com lead ligado, a venda SHALL entrar na linha do tempo e atualizar o toque; aprovada preenche o valor do lead quando vazio e move para `stageOnApproved` (vazio = primeira etapa de ganho; `-` = não mexe); reembolso ou chargeback move para `stageOnRefund` quando definida, com o motivo; abandono acrescenta a etiqueta `carrinho-abandonado`.

#### Scenario: Aprovação com etapa padrão
- **WHEN** uma venda aprovada chega para integração com `stageOnApproved` vazio
- **THEN** o lead vai para a primeira etapa do tipo `won` do funil

### Requirement: Três chaves para a API de Conversões
O envio à Meta MUST acontecer somente com `CAPI_ENABLED=true`, `Organization.capiEnabled` e `TrackingSite.capi.enabled` ligados, com pixel e token no site; ligar o envio no site sem pixel e token é recusado. Cada tentativa, inclusive a não enviada, SHALL ser registrada em `CapiLog` com status `sent`, `test`, `failed` ou `skipped` e o motivo.

#### Scenario: Chave geral desligada
- **WHEN** um evento Lead seria enviado com `CAPI_ENABLED` desligado
- **THEN** nada vai à Meta e o log registra `skipped` com "Envio à Meta desligado no servidor (CAPI_ENABLED)."

#### Scenario: Ligar sem token
- **WHEN** o dono tenta ligar `capiEnabled` num site sem pixel ou token
- **THEN** a resposta é 400 "Para ligar o envio, preencha o pixel e o token."

### Requirement: Dados da pessoa com hash e log sem valores
O evento SHALL enviar e-mail, telefone (com código do país), nome, sobrenome e `external_id` em SHA-256, e `fbc`, `fbp`, IP e navegador sem hash; sem nenhum dado casável MUST ser pulado. O `CapiLog` MUST guardar só quais chaves foram enviadas, nunca os valores, e expira em 90 dias.

#### Scenario: Sem dado casável
- **WHEN** um evento não tem e-mail, telefone, `external_id`, `fbc`, `fbp` nem IP
- **THEN** o log registra `skipped` com "Sem nenhum dado da pessoa para a Meta casar."

### Requirement: Purchase com deduplicação
Venda aprovada SHALL enviar `Purchase` com `event_id` `purchase.<provedor>.<transação>`, valor e moeda, pelo site do visitante, do projeto da integração ou o primeiro site com envio ligado; sem site, a venda registra `capi: "sem site"`. `InitiateCheckout` só vai quando o site liga essa opção.

#### Scenario: Venda sem site de rastreamento
- **WHEN** uma venda aprovada chega e a organização não tem site aplicável
- **THEN** nada é enviado e a venda fica com `capi: "sem site"`

### Requirement: Evento de teste e registro de envios
`POST /api/rastreio/sites/<id>/testar` MUST ser restrito ao dono, exigir o código de teste do Gerenciador de Eventos e enviar um `Lead` de teste sem dado de pessoa real, sujeito às três chaves; `GET /api/rastreio/capi` SHALL listar os 100 envios mais recentes com status, motivo, chaves e resposta da Meta.

#### Scenario: Teste sem código
- **WHEN** o dono pede o teste num site sem `testEventCode`
- **THEN** a resposta é 400 pedindo para preencher o código de teste antes
