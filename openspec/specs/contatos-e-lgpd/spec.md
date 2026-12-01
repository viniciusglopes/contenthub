# Contatos e LGPD

## Purpose
Listar e editar os contatos vindos das automações e do CRM, registrar consentimento e atender pedidos de exclusão e de acesso/portabilidade de dados. Código em `src/app/api/contatos/*`, `src/app/api/crm/leads/[id]` (DELETE e `exportar`), `src/lib/automations/crud.ts`, `src/lib/crm/leads.ts` e no modelo `ConsentLog` de `src/models/Crm.ts`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Lista de contatos isolada por organização
O sistema SHALL listar em `GET /api/contatos` só os contatos da organização da sessão, com filtros `account`, `project`, `tag`, `q` (busca em @, e-mail e nome, até 60 caracteres, escapada) e `lead=1` (com e-mail ou telefone), ordenados pela última mensagem recebida, limitados a 500, junto com as etiquetas existentes (`listContacts`).

#### Scenario: Filtro com id inválido
- **WHEN** `account` ou `project` não é um id válido
- **THEN** a rota responde "não encontrado" (Conta/Projeto)

#### Scenario: Busca textual
- **WHEN** o usuário busca com caracteres especiais de expressão regular
- **THEN** os caracteres são escapados e a busca é literal, sem diferenciar maiúsculas

### Requirement: Dados públicos do contato
O sistema SHALL expor por `publicContact` apenas os campos de exibição (conta, @, nome, etiquetas, campos, e-mail, telefone, consentimento, `optOutAt`, origem, datas) e MUST esconder o `igsid` interno quando ele começa com `x:`, calculando `windowOpen` (última mensagem recebida há no máximo 24 h).

#### Scenario: Contato sem Instagram real
- **WHEN** o contato tem `igsid` iniciado por `x:`
- **THEN** o campo `igsid` é devolvido vazio

### Requirement: Exportação CSV protegida contra fórmula
O sistema SHALL devolver `GET /api/contatos?formato=csv` como anexo `contatos.csv` em UTF-8 com BOM e `no-store`, com colunas usuário, e-mail, telefone, etiquetas, data e versão do consentimento, data de parada e última mensagem, e MUST prefixar com apóstrofo células que comecem com `=`, `+`, `-` ou `@` (`contactsCsv`).

#### Scenario: Valor que parece fórmula
- **WHEN** um campo exportado começa com `=`
- **THEN** a célula sai prefixada com `'` para a planilha não executar fórmula

### Requirement: Edição de etiquetas, campos e parada
O sistema SHALL permitir `PUT /api/contatos/[id]` a qualquer usuário da organização para trocar etiquetas (até 30, cada uma até 30 caracteres), campos livres (até 20, chave `[a-z0-9_]{1,30}`, valor até 200 caracteres) e o estado "parou de receber" (`optOut`), que grava ou limpa `optOutAt` (`updateContactFields`).

#### Scenario: Nome de campo inválido
- **WHEN** um campo tem chave com maiúsculas ou espaço
- **THEN** a rota responde 400 indicando o nome inválido

#### Scenario: Marcar parada manual
- **WHEN** o usuário envia `optOut: true`
- **THEN** `optOutAt` recebe a data atual (ou mantém a anterior) e as automações deixam de enviar a esse contato

### Requirement: Consentimento obrigatório para e-mail e telefone
O sistema MUST guardar e-mail ou telefone de um lead somente com `consent.given` registrado; em cadastro manual, edição e importação exige a marcação de autorização e uma base com pelo menos 3 caracteres, e grava um `ConsentLog` com ação `given`, canal (`dm`, `meta_lead_form`, `landing`, `manual`, `import`), texto, versão e base (`upsertLead`, `createManualLead`, `updateLead`, `logConsent`).

#### Scenario: Editar e-mail sem consentimento
- **WHEN** um usuário informa e-mail novo num lead sem consentimento e sem `consent: true` e `consentBasis`
- **THEN** a rota responde 400 pedindo a autorização e o e-mail não é gravado

#### Scenario: Entrada sem consentimento
- **WHEN** um lead chega por uma porta com e-mail/telefone mas sem consentimento
- **THEN** e-mail e telefone são descartados e o resultado indica `droppedContact`

### Requirement: Exclusão a pedido (LGPD)
O sistema SHALL permitir só ao dono (`DELETE /api/contatos/[id]` e `DELETE /api/crm/leads/[id]`, acesso `owner`) apagar o contato e MUST, nessa ordem: anonimizar as execuções (`username`, `text` e `contact` vazios), apagar as travas do contato no `AutomationLedger`, a linha do tempo, as tarefas, visitantes e eventos de rastreamento, desligar o contato de avisos de Lead Ads, vendas e logs CAPI (venda fica com `matchedBy: "apagado"`), apagar o contato, criar `ConsentLog` `erased` sem dado pessoal e registrar auditoria `contato.excluido` (`eraseContact`).

#### Scenario: Dono apaga contato
- **WHEN** o dono confirma a exclusão de um contato
- **THEN** o contato some, as vendas permanecem sem ligação com a pessoa e fica um registro de consentimento `erased` com o id antigo

#### Scenario: Membro tenta apagar
- **WHEN** um usuário sem `canManage` chama o DELETE
- **THEN** o acesso é negado pela rota `owner`

### Requirement: Exportação dos dados da pessoa (acesso/portabilidade)
O sistema SHALL permitir só ao dono `GET /api/crm/leads/[id]/exportar`, que devolve um JSON anexo `dados-do-lead.json` com pessoa (sem `clickKey` e `pending`), linha do tempo, tarefas, consentimentos, execuções de automação, vendas e visitas do site, sem o campo `organization`, e MUST registrar um `ConsentLog` com ação `exported` (`exportLead`).

#### Scenario: Exportar lead
- **WHEN** o dono exporta os dados de um lead
- **THEN** recebe o arquivo JSON e o histórico de consentimentos passa a conter a ação `exported`

### Requirement: Registro de consentimento preservado
O sistema SHALL manter `ConsentLog` com ações `given`, `refused`, `revoked`, `erased` e `exported`, ligado ao id do contato mesmo depois da exclusão, e MUST mostrar até 50 registros no detalhe do lead (`leadDetail`) e transferi-los ao cadastro mantido ao mesclar (`mergeLeads`).

#### Scenario: Mesclar cadastros
- **WHEN** dois leads da mesma pessoa são mesclados
- **THEN** os `ConsentLog` do cadastro removido passam para o cadastro mantido
