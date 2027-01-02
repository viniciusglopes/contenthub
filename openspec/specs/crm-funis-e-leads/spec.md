# CRM: funis, leads, notas, tarefas, mesclar e exportar

## Purpose
Descreve o CRM de leads por organização: funis com etapas editáveis, o lead (que é o próprio `Contact` com campos de funil), a linha do tempo, notas, tarefas, a junção de cadastros repetidos, a exportação e a exclusão a pedido da pessoa (LGPD) e as opções usadas pelos filtros da tela (abas Funil/kanban e Lista). Lógica em `src/lib/crm/` (`pipelines.ts`, `leads.ts`, `options.ts`, `pure.ts`), modelos em `src/models/Crm.ts` e rotas em `src/app/api/crm/`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Funil padrão criado sob demanda
O sistema SHALL garantir que toda organização tenha um funil padrão, criando na primeira consulta um funil "Vendas" com as etapas Novo, Em conversa, Proposta (em andamento), Ganhou (ganho) e Perdeu (perda), sem duplicar em chamadas concorrentes.

#### Scenario: Primeira listagem de funis
- **WHEN** um membro chama `GET /api/crm/funis` numa organização sem funil
- **THEN** o funil "Vendas" é criado com `isDefault` verdadeiro e as cinco etapas padrão, e a lista o devolve primeiro

#### Scenario: Criação concorrente
- **WHEN** duas chamadas tentam criar o funil padrão ao mesmo tempo e a segunda recebe erro de chave duplicada
- **THEN** a segunda devolve o funil "Vendas" já existente em vez de falhar

### Requirement: Edição de funis restrita ao dono com limites
Criar, editar e apagar funis MUST exigir o papel de dono da organização (`route("owner")`), com no máximo 10 funis por organização, de 1 a 12 etapas por funil, nome único por organização e etapas do tipo `open`, `won` ou `lost`.

#### Scenario: Limite de funis
- **WHEN** o dono tenta criar o 11º funil
- **THEN** a resposta é 400 com a mensagem "No máximo 10 funis."

#### Scenario: Nome repetido
- **WHEN** o dono cria ou renomeia um funil com o nome de outro funil da mesma organização
- **THEN** a resposta é 400 "Já existe um funil com esse nome."

### Requirement: Remoção de etapa e de funil com leads
O sistema MUST impedir que leads fiquem órfãos: etapa removida que contém leads só sai quando a requisição informa o destino em `moveTo`, e funil com leads ou marcado como padrão não pode ser apagado.

#### Scenario: Etapa com leads sem destino
- **WHEN** o dono salva o funil sem uma etapa que tem leads e sem `moveTo` para ela
- **THEN** a resposta é 409 informando quantos leads a etapa tem, e nada é alterado

#### Scenario: Etapa com destino
- **WHEN** o dono remove a etapa e informa em `moveTo` uma etapa que continua no funil
- **THEN** os leads são movidos para a etapa destino com `stageAt` atualizado e o funil é salvo

#### Scenario: Apagar funil padrão
- **WHEN** o dono tenta apagar o funil padrão
- **THEN** a resposta é 400 pedindo para escolher outro funil como padrão antes

### Requirement: Entrada única de leads com consentimento para contato
Toda entrada de lead SHALL passar por `upsertLead`, que guarda e-mail e telefone somente quando há consentimento registrado (`consent.given`); sem consentimento, o lead entra sem esses dados e a resposta sinaliza `droppedContact`. Cada consentimento com dado de contato gera um registro em `ConsentLog`.

#### Scenario: Cadastro à mão sem autorização
- **WHEN** um membro chama `POST /api/crm/leads` com e-mail ou telefone e sem `consent: true`
- **THEN** a resposta é 400 pedindo para marcar que a pessoa autorizou e dizer como

#### Scenario: Cadastro à mão com autorização
- **WHEN** o cadastro traz `consent: true` e `consentBasis` com pelo menos 3 caracteres
- **THEN** o lead é criado (201) com canal de consentimento `manual` e um `ConsentLog` do tipo `given` é gravado

### Requirement: Deduplicação por e-mail e telefone dentro da organização
O sistema SHALL procurar o mesmo lead pelo e-mail normalizado e, em seguida, pela chave do telefone (`phoneKey`), sempre restrito à organização, atualizando o cadastro existente em vez de criar outro. Telefones do Brasil MUST ser normalizados para `+55DDNNNNNNNNN`, com o número antigo de 10 dígitos casando com o de 11.

#### Scenario: Mesmo e-mail
- **WHEN** chega um lead com um e-mail que já existe em um contato da organização
- **THEN** o contato existente é atualizado e a resposta indica `created: false` (status 200 no cadastro à mão)

#### Scenario: Outra organização
- **WHEN** o mesmo e-mail existe apenas em outra organização
- **THEN** um lead novo é criado na organização atual

### Requirement: Atribuição por primeiro e último toque
O sistema SHALL manter `firstTouch` como o toque mais antigo (nunca substituído por um mais recente) e `lastTouch` como o mais recente, com origem, campanha, conjunto, anúncio, formulário, post e UTMs.

#### Scenario: Novo toque posterior
- **WHEN** um lead existente recebe um toque com data posterior ao primeiro
- **THEN** só `lastTouch` (e `utm`, se houver) é atualizado

### Requirement: Lista, kanban e CSV com filtros
`GET /api/crm/leads` SHALL listar até 1000 leads de um funil (o padrão quando não informado), filtráveis por `etapa`, `responsavel` (`eu`, `ninguem` ou id), `origem`, `campanha`, `etiqueta`, período e busca `q` por nome, @, e-mail ou dígitos do telefone, com totais por etapa e tarefas abertas; com `formato=csv` MUST devolver um CSV UTF-8 com BOM em que células iniciadas por `=`, `+`, `-` ou `@` são neutralizadas.

#### Scenario: Filtro "meus leads"
- **WHEN** a lista é pedida com `responsavel=eu`
- **THEN** só vêm os leads cujo responsável é o usuário da sessão

#### Scenario: Exportar a lista
- **WHEN** a lista é pedida com `formato=csv`
- **THEN** a resposta é um anexo `leads.csv` com as colunas de nome, contato, etapa, responsável, valor, origem, ids de campanha/anúncio/post, UTMs, etiquetas e consentimento

### Requirement: Edição do lead e mudança de etapa na linha do tempo
A edição do lead (`PUT /api/crm/leads/<id>`) SHALL validar etapa no funil, responsável da própria organização, valor, etiquetas e até 30 campos; a mudança de etapa MUST marcar `wonAt`/`lostAt` conforme o tipo da etapa, guardar o motivo da perda e registrar um `LeadEvent` do tipo `stage`. Novo e-mail ou telefone em lead sem consentimento exige `consent: true` e a base informada.

#### Scenario: Mover para etapa de ganho
- **WHEN** um membro move o lead para uma etapa do tipo `won`
- **THEN** `wonAt` recebe a data atual, `lostAt` fica nulo e a linha do tempo registra "origem → destino"

#### Scenario: Etapa inexistente
- **WHEN** a etapa enviada não existe no funil
- **THEN** a resposta é 400 "Etapa não existe neste funil."

### Requirement: Notas e tarefas do lead
O sistema SHALL permitir notas de até 2000 caracteres e tarefas (lembretes) de até 200 caracteres com data opcional e responsável; sem responsável informado, a tarefa fica com quem a criou. `GET /api/crm/tarefas` lista até 300 tarefas abertas (ou concluídas com `feitas=1`, só as minhas com `minhas=1`).

#### Scenario: Nota vazia
- **WHEN** um membro envia uma nota sem texto
- **THEN** a resposta é 400 "Escreva a nota."

#### Scenario: Tarefas atrasadas nas opções
- **WHEN** a tela chama `GET /api/crm/opcoes`
- **THEN** a resposta inclui `overdueMine` com a contagem de tarefas abertas vencidas do usuário, além de funis, equipe, etiquetas, origens, campanhas e a situação das chaves de Lead Ads

### Requirement: Juntar cadastros repetidos
`POST /api/crm/leads/<id>/mesclar` SHALL juntar dois cadastros da mesma organização mantendo o contato do Instagram quando houver um, completando campos vazios com os do outro, somando etiquetas, escolhendo o primeiro toque mais antigo e o último mais recente, e transferindo linha do tempo, tarefas, consentimentos, execuções de automação e avisos de Lead Ads antes de apagar o cadastro que sai. MUST recusar juntar dois contatos reais do Instagram da mesma conta.

#### Scenario: Dois contatos do Instagram
- **WHEN** os dois cadastros têm `igsid` real na mesma conta
- **THEN** a resposta é 400 dizendo que são contatos diferentes do Instagram

#### Scenario: Junção bem-sucedida
- **WHEN** um membro junta um lead de planilha com um contato do direct
- **THEN** fica o contato do direct, o outro é apagado, seu id vai para `mergedFrom` e a linha do tempo registra um evento `merge`

### Requirement: Exportação e exclusão a pedido da pessoa (LGPD)
Exportar (`GET /api/crm/leads/<id>/exportar`) e excluir (`DELETE /api/crm/leads/<id>`) um lead MUST ser restritos ao dono da organização. A exportação SHALL devolver um JSON com a pessoa, linha do tempo, tarefas, consentimentos, execuções de automação, vendas e visitas do site, sem o id da organização, e registrar um `ConsentLog` do tipo `exported`.

#### Scenario: Membro tenta exportar
- **WHEN** um membro que não é dono chama a exportação
- **THEN** o acesso é negado pela camada de rota

#### Scenario: Dono exporta
- **WHEN** o dono chama a exportação
- **THEN** recebe o anexo `dados-do-lead.json` e a exportação fica registrada no histórico de consentimento
