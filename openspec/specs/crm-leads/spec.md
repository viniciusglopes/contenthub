# CRM de leads

## Purpose
CRM por organização: funis e etapas, leads vindos do direct, formulários da Meta (Lead Ads), páginas de captura, cadastro à mão e planilha, com atribuição, consentimento (LGPD), tarefas e relatórios. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Funis e etapas
O sistema SHALL criar um funil padrão "Vendas" (Novo, Em conversa, Proposta, Ganhou, Perdeu) no primeiro uso, permitir até 10 funis com até 12 etapas e exigir ao menos uma etapa em andamento. Criar, editar e apagar funil é só do dono.

#### Scenario: Remover etapa com leads
- **WHEN** o dono remove uma etapa com leads sem informar `moveTo`
- **THEN** a resposta é 409 com a contagem

#### Scenario: Apagar funil
- **WHEN** o funil é o padrão ou ainda tem leads
- **THEN** a exclusão é recusada

### Requirement: Consentimento e deduplicação
O sistema MUST guardar e-mail e telefone de um lead novo somente com consentimento registrado, e SHALL tratar como o mesmo lead quem tiver o mesmo e-mail ou, depois, o mesmo telefone dentro da organização. O primeiro toque de atribuição só é trocado por um toque mais antigo, e o último é sempre o mais recente.

#### Scenario: Lead repetido
- **WHEN** entra um contato com e-mail já existente
- **THEN** o cadastro existente é atualizado, completando o que falta e somando etiquetas

#### Scenario: Cadastro à mão sem autorização
- **WHEN** `POST /api/crm/leads` traz e-mail ou telefone sem `consent` e `consentBasis`
- **THEN** a resposta é 400

### Requirement: Gestão do lead
O sistema SHALL oferecer lista/kanban (`GET /api/crm/leads`, até 1000, com filtros de funil, etapa, responsável, origem, campanha, etiqueta, período e busca), edição, notas, tarefas, mudança de etapa com marcação de ganho/perda e linha do tempo, sempre dentro da organização. `?formato=csv` exporta.

#### Scenario: Etapa de perda
- **WHEN** o lead vai para uma etapa do tipo perdido com motivo
- **THEN** são gravados `lostAt` e o motivo, e a linha do tempo registra a mudança

### Requirement: Mesclar cadastros
O sistema SHALL juntar dois cadastros em `POST /api/crm/leads/[id]/mesclar`, mantendo o do Instagram quando só um for, e movendo linha do tempo, tarefas, consentimentos e execuções.

#### Scenario: Dois contatos do Instagram da mesma conta
- **WHEN** se tenta juntar duas pessoas diferentes do Instagram na mesma conta
- **THEN** a junção é recusada com 400

### Requirement: Direitos da pessoa
O sistema MUST permitir somente ao dono exportar tudo sobre um lead (`GET /api/crm/leads/[id]/exportar`, registrado no log de consentimento) e excluí-lo (`DELETE /api/crm/leads/[id]`).

#### Scenario: Exportação
- **WHEN** o dono exporta um lead
- **THEN** recebe um JSON com dados, linha do tempo, tarefas, consentimentos, automações, vendas e visitas

### Requirement: Captura pública
O sistema MUST proteger `/api/captura/[org]/[code]` com código sorteado, ficha assinada com `AUTH_SECRET` válida de 2 s a 2 h, campo-isca `website`, teto de 5 envios por IP a cada 10 minutos por formulário e 300 por hora por organização, corpo de até 16 KB e consentimento obrigatório. A resposta não traz dados de leads; são no máximo 50 formulários por organização.

#### Scenario: Robô no campo-isca
- **WHEN** o campo `website` vem preenchido
- **THEN** a resposta é de sucesso e nada é guardado

#### Scenario: Limites
- **WHEN** o IP passa do teto, ou o corpo passa de 16 KB
- **THEN** a resposta é 429 no primeiro caso e 413 no segundo

### Requirement: Webhook de Lead Ads
O sistema MUST verificar `/api/crm/lead-ads/webhook` com `LEAD_ADS_VERIFY_TOKEN` (mínimo 16 caracteres) e a assinatura `X-Hub-Signature-256` com `META_APP_SECRET` (ou `LEAD_ADS_APP_SECRET`), e só guardar avisos com `CRM_LEAD_ADS_ENABLED=true` e `Organization.leadAdsEnabled`, sem repetir o `leadgen_id` na organização.

#### Scenario: Assinatura errada
- **WHEN** o POST chega com assinatura inválida
- **THEN** a resposta é 401

#### Scenario: Chave desligada
- **WHEN** a chave do servidor está desligada
- **THEN** a resposta é 200 e nada é guardado

### Requirement: Busca dos leads na Meta
O sistema SHALL processar os avisos em um laço a cada 15 segundos ou por `POST /api/crm/lead-ads/processar` (login ou `CRON_TOKEN`), lendo o lead com o token cifrado da Página, repetindo falhas passageiras com espera crescente até 5 tentativas. Cadastrar Página é só do dono e confere o token apenas com leitura.

#### Scenario: Página sem token
- **WHEN** o aviso é processado e a Página não tem token
- **THEN** o evento fica `failed` e o erro aparece na Página

### Requirement: Importação por planilha
O sistema SHALL importar CSV em `POST /api/crm/importar` (até 2 MB e 5000 linhas), devolvendo prévia sem gravar quando `commit` não é verdadeiro. E-mail e telefone de leads novos só são guardados se quem importa declarar autorização com a origem.

#### Scenario: Prévia
- **WHEN** o envio vem sem `commit: true`
- **THEN** a resposta mostra mapa de colunas, contagens (novo, atualizar, repetido, inválido) e nada é gravado

### Requirement: Relatórios
O sistema SHALL agrupar leads e vendas por campanha, conjunto, anúncio, post, automação ou origem, pelo primeiro ou último toque, em `GET /api/crm/relatorios` (com CSV), mostrando custo somente quando há gasto para o mesmo id e rotulando ligações indiretas como estimativa.

#### Scenario: UTM sem campanha correspondente
- **WHEN** a UTM traz um nome que não bate com campanha sincronizada
- **THEN** a linha aparece sem custo, com observação

### Requirement: CSV seguro
O sistema MUST prefixar com apóstrofo as células CSV que começam como fórmula.

#### Scenario: Nome começando com "="
- **WHEN** um lead exportado tem nome iniciado por `=`
- **THEN** a célula sai com apóstrofo na frente
