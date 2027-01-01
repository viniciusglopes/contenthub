# CRM: formulários de cadastro da Meta (Lead Ads)

## Purpose
Descreve a entrada no CRM de leads dos formulários de cadastro dos anúncios da Meta: o webhook público `leadgen` (`/api/crm/lead-ads/webhook`), o cadastro das Páginas do Facebook com o token da Página, a fila de avisos (`LeadAdsEvent`) e o processamento que busca o lead na Meta (`/api/crm/lead-ads/processar` e laço do servidor). Lógica em `src/lib/crm/leadads.ts`. Variáveis citadas só pelo nome: `CRM_LEAD_ADS_ENABLED`, `META_APP_SECRET` (ou `LEAD_ADS_APP_SECRET`), `LEAD_ADS_VERIFY_TOKEN`, `CRON_TOKEN`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Duas chaves desligadas por padrão
A entrada de leads da Meta MUST funcionar somente com a chave geral `CRM_LEAD_ADS_ENABLED=true` e a chave do cliente `Organization.leadAdsEnabled` ligadas; com qualquer uma desligada nada é guardado nem processado para aquela organização, e a tela recebe a mensagem que explica qual chave falta.

#### Scenario: Chave geral desligada
- **WHEN** chega um aviso válido e `CRM_LEAD_ADS_ENABLED` não é `true`
- **THEN** o webhook responde 200, conta os avisos como `switchedOff` e não grava nenhum `LeadAdsEvent`

#### Scenario: Processar pela tela com chave do cliente desligada
- **WHEN** um membro chama `POST /api/crm/lead-ads/processar` e a organização não tem `leadAdsEnabled`
- **THEN** a resposta traz `enabled: false`, a mensagem explicativa e `processed: 0`

### Requirement: Verificação do webhook
`GET /api/crm/lead-ads/webhook` SHALL devolver o `hub.challenge` somente quando `hub.mode` é `subscribe`, `LEAD_ADS_VERIFY_TOKEN` tem pelo menos 16 caracteres, o token enviado confere (comparação em tempo constante) e o challenge tem formato válido; caso contrário MUST responder 403.

#### Scenario: Token errado
- **WHEN** a verificação chega com `hub.verify_token` diferente do configurado
- **THEN** a resposta é 403 "Token de verificação inválido."

### Requirement: Assinatura e tamanho do aviso
`POST /api/crm/lead-ads/webhook` MUST responder 503 sem segredo do app configurado, 413 para corpo acima de 256 KB, e conferir a assinatura `X-Hub-Signature-256` no corpo cru antes de interpretar o JSON, respondendo 401 e contando a tentativa quando a assinatura é inválida.

#### Scenario: Assinatura inválida
- **WHEN** o aviso chega com assinatura que não confere
- **THEN** a resposta é 401 "Assinatura inválida.", o contador diário `badSignature` é incrementado e nada é guardado

### Requirement: Guarda idempotente dos avisos por organização
O sistema SHALL extrair apenas mudanças `leadgen` de objetos `page` com `leadgen_id` e `page_id` numéricos, e gravar um `LeadAdsEvent` pendente para cada organização ativa, com a chave ligada, que cadastrou aquela Página ativa; avisos repetidos MUST ser ignorados pelo índice único organização + `leadgen_id`. A resposta não devolve dados do cliente, só contagens.

#### Scenario: Aviso repetido
- **WHEN** a Meta reenvia um aviso com o mesmo `leadgen_id`
- **THEN** o aviso é contado como `duplicate` e não gera segundo evento

#### Scenario: Página desconhecida
- **WHEN** o `page_id` não está cadastrado em nenhuma organização
- **THEN** o aviso é contado como `unknownPage` e descartado

### Requirement: Cadastro de Páginas só pelo dono, com token conferido só por leitura
Cadastrar, editar e remover Páginas MUST exigir o dono da organização. O cadastro SHALL exigir id numérico da Página (5+ dígitos) e token de pelo menos 20 caracteres, conferir o token com uma leitura `GET /{page-id}?fields=id,name` (recusando se o id não bate), guardar o token cifrado e nunca escrever nada na Meta. A resposta pública informa só se há token (`hasToken`).

#### Scenario: Token de outra Página
- **WHEN** o dono cadastra uma Página com token que devolve outro id
- **THEN** a resposta é 400 "Esse token não é desta Página."

#### Scenario: Página já cadastrada
- **WHEN** a mesma Página é cadastrada de novo na organização
- **THEN** a resposta é 400 "Esta Página já está cadastrada."

#### Scenario: Remover Página
- **WHEN** o dono remove uma Página
- **THEN** os avisos ainda não concluídos dessa Página são apagados junto com ela

### Requirement: Mapa de campos do formulário
Cada Página SHALL ter funil, etapa, responsável, etiquetas e um mapa opcional de campos (até 40) cujo destino é `name`, `first_name`, `last_name`, `email`, `phone`, `ignore` ou `field:<chave>`; sem mapa, os nomes comuns (`full_name`, `email`, `phone_number`, `telefone` etc.) são reconhecidos e o resto vira campo personalizado.

#### Scenario: Destino inválido no mapa
- **WHEN** o mapa aponta um campo para um destino fora da lista
- **THEN** a resposta é 400 "Destino inválido para o campo <nome>."

### Requirement: Processamento da fila com novas tentativas
O processamento SHALL pegar até 50 avisos por organização (pendentes vencidos ou travados há mais de 5 minutos), buscar `GET /{leadgen_id}` com o token da Página, criar ou atualizar o lead com origem `meta_lead_ads`, completar conjunto/campanha pelo anúncio sincronizado no Tráfego quando faltarem e marcar o aviso como `done`. Erros passageiros da Meta (limite, temporário, rede) MUST ser reagendados com espera crescente até 5 tentativas; os demais marcam `failed` e gravam `lastError` na Página.

#### Scenario: Lead já importado
- **WHEN** já existe contato com o mesmo `origin.leadgenId`
- **THEN** o aviso é concluído com a nota "Lead já estava no CRM." sem nova chamada à Meta

#### Scenario: Erro de limite da Meta
- **WHEN** a busca do lead falha por limite na terceira tentativa
- **THEN** o aviso volta para `pending` com `runAfter` adiado e nota "Nova tentativa: ..."

### Requirement: Dados de contato do formulário com consentimento do canal
E-mail ou telefone vindos do formulário SHALL ser guardados com consentimento do canal `meta_lead_form` (versão `form:<id>`); valores que não passam na conferência MUST ir para campos personalizados (`email_informado`, `telefone_informado`) sem derrubar o lead.

#### Scenario: Telefone inválido no formulário
- **WHEN** o formulário traz um telefone que não é válido
- **THEN** o lead é criado sem telefone e o valor fica em `telefone_informado`

### Requirement: Disparo do processamento pela rotina ou pela tela
`POST /api/crm/lead-ads/processar` SHALL aceitar login (processa só a própria organização) ou a rotina autenticada por `CRON_TOKEN` (processa todas as organizações com a chave ligada); além disso, um laço do servidor roda a cada 15 segundos apenas com a chave geral ligada.

#### Scenario: Chamada da rotina
- **WHEN** a rotina chama o endpoint com o `CRON_TOKEN` válido e a chave geral ligada
- **THEN** todas as organizações ativas com `leadAdsEnabled` têm seus avisos processados

### Requirement: Visão geral para a tela
`GET /api/crm/lead-ads` SHALL devolver a situação das chaves, o caminho do webhook, se o token de verificação e o segredo do app estão configurados (sem revelar valores), as Páginas cadastradas e os últimos 50 avisos com situação, tentativas e nota.

#### Scenario: Segredo não configurado
- **WHEN** o segredo do app não está definido no servidor
- **THEN** a visão geral traz `secretSet: false`
