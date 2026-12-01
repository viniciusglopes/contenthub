# CRM de Leads

## Purpose
Organizar leads em funis com etapas, linha do tempo, notas e tarefas, recebendo leads por cadastro manual, planilha, formulários de captura públicos, formulários de cadastro da Meta (Lead Ads) e automações do direct, com relatórios de leads, vendas e custo. Código em `src/app/api/crm/*`, `src/app/api/captura/[org]/[code]`, `src/lib/crm/*` e `src/models/Crm.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Funis e etapas
O sistema SHALL criar sozinho o funil padrão "Vendas" (Novo, Em conversa, Proposta, Ganhou, Perdeu) na primeira leitura e permitir só ao dono criar, editar e apagar funis (`GET/POST /api/crm/funis`, `PUT/DELETE /api/crm/funis/[id]`), com até 10 funis, até 12 etapas, etapas do tipo `open`, `won` ou `lost` e pelo menos uma `open` (`src/lib/crm/pipelines.ts`).

#### Scenario: Remover etapa com leads
- **WHEN** o dono salva o funil sem uma etapa que ainda tem leads e sem `moveTo` para ela
- **THEN** a rota responde 409 com a quantidade de leads e nada muda

#### Scenario: Apagar funil padrão ou com leads
- **WHEN** o dono tenta apagar o funil padrão
- **THEN** a rota responde 400 pedindo outro funil como padrão antes
- **WHEN** o funil tem leads
- **THEN** a rota responde 409 pedindo para mover os leads

### Requirement: Entrada única de leads com deduplicação
O sistema SHALL passar toda entrada de lead por `upsertLead` (`src/lib/crm/leads.ts`), que procura o mesmo lead por e-mail e depois por telefone dentro da organização e MUST atualizar o existente em vez de duplicar, completando só campos vazios, somando etiquetas, mantendo o primeiro toque e atualizando o último toque (`applyTouch`).

#### Scenario: Mesmo e-mail de novo
- **WHEN** chega um lead com e-mail já cadastrado na organização
- **THEN** o cadastro existente é atualizado, a linha do tempo recebe "Entrou de novo" e o resultado indica `deduped`

#### Scenario: Cadastro manual
- **WHEN** um usuário cria lead em `POST /api/crm/leads` sem nome, @, e-mail nem telefone
- **THEN** a rota responde 400

### Requirement: Lista, kanban e exportação CSV
O sistema SHALL listar em `GET /api/crm/leads` os leads de um funil (padrão se `funil` vazio) com filtros `etapa`, `responsavel` (`eu`, `ninguem` ou id), `origem`, `campanha`, `etiqueta`, período e `q`, até 1000 linhas (`capped`), com contagem e valor por etapa e tarefas abertas, e MUST exportar `?formato=csv` como `leads.csv` com UTM, ids de campanha/anúncio/post e dados do consentimento (`listLeads`, `leadsCsv`).

#### Scenario: Busca por telefone
- **WHEN** `q` contém 4 ou mais dígitos
- **THEN** a busca também procura na chave normalizada do telefone

### Requirement: Detalhe, edição e mudança de etapa
O sistema SHALL devolver em `GET /api/crm/leads/[id]` dados, linha do tempo (até 200 eventos), tarefas, consentimentos e possíveis repetidos (mesmo e-mail, telefone ou @), e `PUT` MUST registrar na linha do tempo mudanças de etapa, valor, responsável e campos, marcando `wonAt`/`lostAt` conforme o tipo da etapa e guardando o motivo de perda (`leadDetail`, `updateLead`, `changeStage`).

#### Scenario: Mover para etapa perdida
- **WHEN** o lead vai para uma etapa `lost` com `lostReason`
- **THEN** `lostAt` e o motivo são gravados e a linha do tempo mostra "origem → destino (motivo: ...)"

#### Scenario: Tirar do funil
- **WHEN** o usuário envia `lead: false`
- **THEN** o contato sai do funil e continua nos contatos

### Requirement: Notas e tarefas
O sistema SHALL permitir notas (`POST /api/crm/leads/[id]/notas`, até 2000 caracteres) e tarefas com lembrete (`POST /api/crm/leads/[id]/tarefas`, `PUT/DELETE /api/crm/tarefas/[id]`, título até 200 caracteres), e `GET /api/crm/tarefas` MUST listar até 300 tarefas abertas da equipe, com `?minhas=1` e `?feitas=1` (`addNote`, `createTask`, `updateTask`, `listTasks`).

#### Scenario: Tarefa sem responsável
- **WHEN** uma tarefa é criada sem `assignee`
- **THEN** o responsável passa a ser quem criou

#### Scenario: Concluir tarefa
- **WHEN** uma tarefa é marcada como feita
- **THEN** `doneAt` é gravado e a linha do tempo recebe "Concluída: ..."

### Requirement: Mesclar cadastros repetidos
O sistema SHALL juntar dois cadastros em `POST /api/crm/leads/[id]/mesclar` (`{ other }`), mantendo o do Instagram quando houver, senão o atual, e MUST mover linha do tempo, tarefas, consentimentos, execuções e avisos de Lead Ads para o mantido antes de apagar o outro (`mergeLeads`).

#### Scenario: Dois contatos do Instagram da mesma conta
- **WHEN** os dois cadastros têm `igsid` real na mesma conta
- **THEN** a rota responde 400 e nada é juntado

### Requirement: Opções dos filtros
O sistema SHALL devolver em `GET /api/crm/opcoes` numa só chamada os funis, a equipe ativa, etiquetas, origens e campanhas dos leads (com nomes das campanhas sincronizadas no Tráfego), se o usuário pode gerenciar, a quantidade de tarefas atrasadas dele e o estado das chaves de Lead Ads (`crmOptions`).

#### Scenario: Campanha sem nome sincronizado
- **WHEN** um lead tem `campaignId` sem campanha sincronizada
- **THEN** a campanha aparece com o próprio id como nome

### Requirement: Importar planilha CSV
O sistema SHALL importar em `POST /api/crm/importar` até 5000 linhas e 2 MB, com mapa de colunas sugerido pelo cabeçalho ou informado, e MUST devolver só a prévia (novo, atualiza, repetido no arquivo, inválido) quando `commit` não for `true`; e-mail/telefone só entram com `consent: true` e `consentBasis` de pelo menos 3 caracteres (`src/lib/crm/importer.ts`).

#### Scenario: Prévia
- **WHEN** a planilha é enviada sem `commit: true`
- **THEN** nada é gravado e a resposta traz contagens e até 300 linhas de prévia

#### Scenario: Sem autorização declarada
- **WHEN** a importação é confirmada sem `consent`
- **THEN** os leads entram sem e-mail/telefone e a prévia avisa em cada linha afetada

### Requirement: Formulários de captura e endpoint público
O sistema SHALL gerenciar até 50 formulários (`GET/POST /api/crm/capturas`, `PUT /api/crm/capturas/[id]`, `DELETE` só do dono) com HTML pronto para colar, e a rota pública `/api/captura/[org]/[code]` MUST entregar no GET uma ficha assinada (HMAC com `AUTH_SECRET`) e o texto de consentimento, e no POST (JSON ou formulário HTML, até 16 KB) exigir ficha emitida entre 2 s e 2 h antes, consentimento marcado e o campo pedido, com teto de 5 envios por IP (só o hash) a cada 10 min e 300 por organização por hora (`src/lib/crm/capture.ts`).

#### Scenario: Campo-isca preenchido
- **WHEN** o campo `website` vem preenchido
- **THEN** a resposta finge sucesso e nada é guardado

#### Scenario: Envio rápido demais ou ficha vencida
- **WHEN** o POST chega menos de 2 s ou mais de 2 h depois da ficha
- **THEN** a rota responde 400 no campo `_t`

#### Scenario: Teto de envios
- **WHEN** o mesmo IP passa de 5 envios em 10 minutos no formulário
- **THEN** a rota responde 429

#### Scenario: Formulário HTML com página de obrigado
- **WHEN** um formulário HTML comum é aceito e tem `redirectUrl`
- **THEN** a rota redireciona com 303 para a página de obrigado

### Requirement: Lead Ads da Meta com duas chaves
O sistema SHALL receber avisos `leadgen` em `/api/crm/lead-ads/webhook` (GET com `LEAD_ADS_VERIFY_TOKEN`; POST até 256 KB com `X-Hub-Signature-256` conferida com `META_APP_SECRET` ou `LEAD_ADS_APP_SECRET`) e MUST guardar avisos só com `CRM_LEAD_ADS_ENABLED=true` e para organizações com `leadAdsEnabled`, de forma idempotente pelo `leadgen_id` (`src/lib/crm/leadads.ts`).

#### Scenario: Chave do servidor desligada
- **WHEN** chega um aviso válido com `CRM_LEAD_ADS_ENABLED` desligada
- **THEN** a rota responde 200 com `switchedOff` e nada é gravado

#### Scenario: Assinatura inválida
- **WHEN** a assinatura do corpo não confere
- **THEN** a rota responde 401 e soma `badSignature` no contador diário

### Requirement: Processamento de Lead Ads e cadastro de Páginas
O sistema SHALL processar os avisos num laço a cada 15 s e em `POST /api/crm/lead-ads/processar` (login = só a própria organização, cron = todas com a chave ligada), buscando o lead na Meta com o token criptografado da Página e criando-o com origem `meta_lead_ads` e consentimento do formulário, com novas tentativas exponenciais até 5 para erros passageiros; o cadastro de Páginas (`POST /api/crm/lead-ads/paginas`, `PUT/DELETE /api/crm/lead-ads/paginas/[id]`) MUST ser só do dono e conferir o token apenas com leitura (`GET /{page-id}`).

#### Scenario: Lead já existente
- **WHEN** o `leadgen_id` já está em `origin.leadgenId` de um contato
- **THEN** o aviso termina como "Lead já estava no CRM." sem nova chamada à Meta

#### Scenario: Token de outra Página
- **WHEN** o token informado devolve um id diferente do `pageId`
- **THEN** a rota responde 400 "Esse token não é desta Página."

#### Scenario: Processar com chave da organização desligada
- **WHEN** um usuário logado chama `/api/crm/lead-ads/processar` sem `leadAdsEnabled`
- **THEN** a resposta é `enabled: false` com a mensagem e nada é processado

### Requirement: Relatórios de leads, vendas e custo
O sistema SHALL montar em `GET /api/crm/relatorios` o relatório dos leads que entraram no período, agrupados por `agrupar` (`campanha`, `conjunto`, `anuncio`, `post`, `automacao`, `origem`) e pelo primeiro ou último toque (`toque=ultimo`), com ganhos no funil, vendas pagas, receita e reembolsos dos webhooks, e MUST mostrar custo só quando o id bate com o gasto do Tráfego, rotulando como `estimativa` a ligação por post ou por nome de campanha na UTM; `?formato=csv` exporta `relatorio-leads-<grupo>.csv` (`src/lib/crm/reports.ts`).

#### Scenario: Agrupamento inválido
- **WHEN** `agrupar` não é um dos valores aceitos
- **THEN** a rota responde 400 "Agrupamento inválido."

#### Scenario: UTM com nome desconhecido
- **WHEN** um lead tem `utm_campaign` com nome que não corresponde a nenhuma campanha sincronizada
- **THEN** a linha aparece como `utm_campaign: <nome>` sem custo e com observação

#### Scenario: Gasto sem lead
- **WHEN** uma campanha teve gasto no período e nenhum lead
- **THEN** ela aparece no relatório com zero leads
