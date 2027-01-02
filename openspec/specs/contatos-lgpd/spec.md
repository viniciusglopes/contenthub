# Contatos das automações e LGPD

## Purpose
Descreve os contatos criados pelas automações do direct (pessoas que comentaram ou mandaram mensagem): listagem, filtros, exportação CSV, edição de etiquetas, campos e "parou de receber", e a exclusão a pedido da pessoa (LGPD). Código principal: `src/lib/automations/crud.ts` (contatos), `src/models/Automation.ts` (`Contact`), rotas `src/app/api/contatos` e `src/app/api/contatos/[id]`, e a tela `src/components/automacoes/ContactsPanel.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Listagem por organização com filtros
`GET /api/contatos` SHALL listar até 500 contatos da organização da sessão, ordenados pela última mensagem recebida, com filtros por `account`, `project`, `tag`, busca `q` (usuário, e-mail ou nome, com caracteres especiais escapados) e `lead=1` (só quem tem e-mail ou telefone), devolvendo também as etiquetas existentes.

#### Scenario: Conta inválida no filtro
- **WHEN** `account` não é um id válido
- **THEN** a rota responde 404

#### Scenario: Só leads
- **WHEN** o pedido traz `lead=1`
- **THEN** só vêm contatos com e-mail ou telefone preenchido

### Requirement: Visão pública do contato
A resposta SHALL trazer usuário, etiquetas, campos, e-mail, telefone, consentimento (dado, data, versão, texto, recusa), `optOutAt`, origem e se a janela de 24h está aberta, e MUST esconder o `igsid` sintético (`x:`) de lead sem Instagram.

#### Scenario: Lead sem Instagram
- **WHEN** o contato tem `igsid` começando com `x:`
- **THEN** o campo `igsid` vem vazio

### Requirement: Exportação CSV segura para planilha
Com `formato=csv`, a rota SHALL devolver `contatos.csv` em UTF-8 com BOM, separado por vírgulas, com as colunas usuario, email, telefone, etiquetas, consentimento_em, versao_do_texto, parou_em e ultima_mensagem, e MUST prefixar com apóstrofo toda célula iniciada por `=`, `+`, `-` ou `@` para a planilha não executar fórmula.

#### Scenario: Usuário começando com sinal de igual
- **WHEN** um valor começa com `=`
- **THEN** a célula sai precedida de apóstrofo

### Requirement: Edição de etiquetas, campos e parada
`PUT /api/contatos/[id]` SHALL atualizar etiquetas (até 30, de até 30 caracteres), campos (até 20, nomes em minúsculas, números e `_` de até 30 caracteres, valores de até 200) e `optOut` (marca ou limpa `optOutAt`), só para contatos da organização.

#### Scenario: Nome de campo inválido
- **WHEN** um campo tem nome com maiúscula ou espaço
- **THEN** a rota responde 400 no campo `fields`

#### Scenario: Marcar parou de receber
- **WHEN** a pessoa envia `optOut: true`
- **THEN** `optOutAt` passa a ter data e o contato não recebe mais mensagens automáticas

### Requirement: Exclusão a pedido (LGPD) só pelo dono
`DELETE /api/contatos/[id]` MUST ser permitido só ao dono da organização e SHALL apagar o contato, as travas de envio dele, a linha do tempo e as tarefas do CRM, o visitante e os eventos do rastreamento, e tirar o nome e o texto das execuções, desligando o contato de vendas, eventos de Lead Ads e registros da API de Conversões sem apagá-los.

#### Scenario: Membro tenta excluir
- **WHEN** um membro pede a exclusão de um contato
- **THEN** a rota recusa por falta de permissão

#### Scenario: Dono exclui a pedido
- **WHEN** o dono exclui um contato
- **THEN** o contato some, as execuções ficam sem usuário e texto, e as vendas ficam sem ligação com a pessoa

### Requirement: Registro da exclusão sem dado pessoal
Ao excluir, o sistema MUST criar um registro de consentimento com ação `erased` e base "exclusão a pedido (LGPD)" e uma auditoria `contato.excluido`, ambos sem o dado pessoal do contato.

#### Scenario: Trilha da exclusão
- **WHEN** o contato é excluído
- **THEN** existe um `ConsentLog` `erased` e um registro de auditoria com o id do contato e o IP de quem excluiu
