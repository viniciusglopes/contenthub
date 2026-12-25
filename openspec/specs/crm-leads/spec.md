# CRM de leads

## Purpose
CRM por organização em que o lead é o próprio `Contact` (src/models/Automation.ts) com campos de funil, cercado por funis/etapas, linha do tempo, tarefas, consentimento (LGPD), formulários de captura, Lead Ads da Meta, importação de planilha e relatórios por campanha.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes: src/lib/crm/*, src/app/api/crm/*, src/app/api/captura/[org]/[code], src/models/Crm.ts.

## Requirements

### Requirement: Isolamento por organização e permissões das rotas
O sistema SHALL restringir toda leitura e escrita do CRM à organização da sessão (filtro `organization` em todas as consultas) e SHALL exigir o acesso `owner` (dono da conta ou administrador, `session.canManage`) para criar/editar/apagar funis (`/api/crm/funis`, `/api/crm/funis/[id]`), apagar formulário de captura (`DELETE /api/crm/capturas/[id]`), cadastrar/editar/apagar Páginas de Lead Ads (`/api/crm/lead-ads/paginas*`), exportar os dados de um lead (`GET /api/crm/leads/[id]/exportar`) e excluir lead (`DELETE /api/crm/leads/[id]`). As demais rotas de `/api/crm/*` MUST aceitar qualquer usuário logado da organização.

#### Scenario: Usuário comum tenta editar funil
- **WHEN** um usuário logado sem `canManage` chama `PUT /api/crm/funis/[id]`
- **THEN** a resposta é 403 com "Só o dono da conta pode fazer isso."

#### Scenario: Id de outra organização
- **WHEN** um usuário pede `GET /api/crm/leads/[id]` com o id de um contato de outra organização
- **THEN** o contato não é encontrado (erro de "Lead" não encontrado)

### Requirement: Funil padrão e limites de funis/etapas
O sistema SHALL criar sozinho, na primeira consulta, um funil padrão "Vendas" com as etapas Novo, Em conversa, Proposta (em andamento), Ganhou (`won`) e Perdeu (`lost`), sem duplicar em corrida. O sistema MUST limitar a 10 funis por organização, 12 etapas por funil, nome de etapa com até 30 caracteres, nome de funil com pelo menos 2 caracteres e único na organização, e MUST exigir ao menos uma etapa do tipo `open`.

#### Scenario: Funil sem etapa em andamento
- **WHEN** o dono salva um funil cujas etapas são todas `won` ou `lost`
- **THEN** a resposta é 400 pedindo para deixar pelo menos uma etapa em andamento

#### Scenario: Décimo primeiro funil
- **WHEN** a organização já tem 10 funis e o dono cria outro
- **THEN** a resposta é 400 "No máximo 10 funis."

### Requirement: Remoção de etapa e de funil com leads
O sistema SHALL recusar com 409 a remoção de uma etapa que ainda tem leads, a menos que o corpo traga `moveTo` com uma etapa de destino que continue no funil; nesse caso os leads MUST ser movidos para o destino. O funil padrão MUST NOT ser apagado, e um funil com leads MUST NOT ser apagado (409).

#### Scenario: Etapa removida com destino
- **WHEN** o dono remove a etapa "Proposta" com 3 leads e envia `moveTo: { proposta: "em-conversa" }`
- **THEN** os 3 leads passam para "em-conversa" e o funil é salvo

#### Scenario: Apagar funil padrão
- **WHEN** o dono chama `DELETE /api/crm/funis/[id]` do funil padrão
- **THEN** a resposta é 400 pedindo para escolher outro padrão antes

### Requirement: Entrada única de lead com deduplicação
Toda entrada de lead (cadastro à mão, captura, planilha, Lead Ads, venda) SHALL passar por `upsertLead` (src/lib/crm/leads.ts), que MUST procurar duplicado dentro da organização primeiro pelo e-mail normalizado e depois pela chave do telefone (`phoneKey`), escolhendo o cadastro mais antigo. Achado o duplicado, o sistema SHALL atualizar o existente apenas completando campos vazios (nome, @, campos, valor, responsável, origem), somando etiquetas e registrando o evento na linha do tempo, em vez de criar outro.

#### Scenario: Mesmo e-mail entra de novo
- **WHEN** chega um lead com e-mail já cadastrado na organização
- **THEN** o lead existente é atualizado, a resposta indica `created: false` e `deduped: true`, e a linha do tempo recebe "Entrou de novo: ..."

#### Scenario: Telefone antigo de 10 dígitos
- **WHEN** chega o telefone brasileiro de 10 dígitos de um celular que já existe com o 9 na frente
- **THEN** `normPhone` gera a mesma chave (com o 9) e o lead é tratado como duplicado

### Requirement: E-mail e telefone só com consentimento
O sistema SHALL guardar e-mail e telefone do lead somente quando houver consentimento registrado (`consent.given === true`); sem ele, os dados MUST ser descartados (`droppedContact: true`), embora ainda sejam usados para achar duplicado. Ao guardar com consentimento, o sistema SHALL gravar um `ConsentLog` com ação `given`, canal e campos autorizados. No cadastro à mão e na edição, e-mail/telefone novos MUST exigir `consent: true` e uma base (`consentBasis`) com pelo menos 3 caracteres, quando o lead ainda não tem consentimento.

#### Scenario: Cadastro à mão sem autorização
- **WHEN** `POST /api/crm/leads` traz telefone sem `consent: true`
- **THEN** a resposta é 400 no campo `consent`

#### Scenario: Cadastro sem nenhum identificador
- **WHEN** o corpo não traz nome, @, e-mail nem telefone
- **THEN** a resposta é 400 "Diga pelo menos o nome, o @, o e-mail ou o telefone."

### Requirement: Atribuição de primeiro e último toque
O sistema SHALL manter em cada lead `firstTouch` (nunca substituído por toque mais recente; só por um mais antigo) e `lastTouch` (sempre o mais recente), com tipo, rótulo, ids de campanha/conjunto/anúncio/formulário/post e UTMs (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, cada uma cortada em 120 caracteres).

#### Scenario: Lead volta por outra campanha
- **WHEN** um lead criado por formulário da Meta envia depois uma página de captura
- **THEN** `firstTouch` continua sendo o do formulário e `lastTouch` passa a ser o da captura

### Requirement: Etapas, ganho e perda
O sistema SHALL validar que a etapa existe no funil ao mudar de etapa, SHALL registrar `wonAt` ao entrar em etapa `won` e `lostAt` (com `lostReason` de até 200 caracteres) ao entrar em etapa `lost`, limpando o que não se aplica, e SHALL escrever a mudança na linha do tempo (`LeadEvent` tipo `stage`). Enviar `lead: false` MUST tirar o contato do funil sem apagá-lo.

#### Scenario: Lead marcado como perdido
- **WHEN** `PUT /api/crm/leads/[id]` envia `stage: "perdeu"` e `lostReason: "preço"`
- **THEN** o lead fica com `lostAt` preenchido, `wonAt` nulo e a linha do tempo mostra "... → Perdeu (motivo: preço)"

#### Scenario: Etapa inexistente
- **WHEN** a etapa enviada não existe no funil
- **THEN** a resposta é 400 "Etapa não existe neste funil."

### Requirement: Notas, tarefas e lista de leads
O sistema SHALL aceitar notas de 1 a 2000 caracteres (registradas na linha do tempo) e tarefas com título de 1 a 200 caracteres, data opcional e responsável da organização (sem responsável = quem criou). Concluir uma tarefa MUST registrar `doneAt` e um evento na linha do tempo. A lista/kanban (`GET /api/crm/leads`) SHALL filtrar por funil, etapa, responsável (`eu`, `ninguem` ou id), origem, campanha, etiqueta, período e busca, limitada a 1000 leads (`capped`), e `?formato=csv` SHALL exportar CSV com BOM e células iniciadas por `= + - @` neutralizadas.

#### Scenario: Tarefa vencida
- **WHEN** uma tarefa aberta tem `dueAt` no passado
- **THEN** ela é devolvida com `overdue: true` e conta em `overdueMine` de `/api/crm/opcoes` para o responsável

#### Scenario: Nota longa
- **WHEN** a nota tem mais de 2000 caracteres
- **THEN** a resposta é 400

### Requirement: Juntar cadastros repetidos
O sistema SHALL, em `POST /api/crm/leads/[id]/mesclar` com `{ other }`, manter o cadastro que tem IGSID real do Instagram (senão o da rota), completar campos vazios com os do outro, unir etiquetas e campos, manter o toque mais antigo como primeiro e o mais recente como último, mover linha do tempo, tarefas, consentimentos, execuções de automação e eventos de Lead Ads para o que fica e apagar o outro. O sistema MUST recusar juntar um cadastro consigo mesmo e dois contatos com IGSID real da mesma conta do Instagram.

#### Scenario: Dois contatos do Instagram da mesma conta
- **WHEN** os dois cadastros têm IGSID real na mesma conta
- **THEN** a resposta é 400 dizendo que não dá para juntar

### Requirement: Direitos LGPD (exportar e excluir)
O sistema SHALL permitir ao dono exportar em JSON tudo o que existe sobre o lead (dados, linha do tempo, tarefas, consentimentos, execuções, vendas e visitas do site), registrando `ConsentLog` com ação `exported`. A exclusão (`DELETE /api/crm/leads/[id]`) SHALL apagar o contato, a linha do tempo, as tarefas, visitantes e eventos do site, desligar vendas e logs CAPI da pessoa, e MUST manter um `ConsentLog` `erased` sem dado pessoal (só o id antigo), além de auditoria `contato.excluido`.

#### Scenario: Exclusão a pedido
- **WHEN** o dono exclui um lead que tem vendas
- **THEN** as vendas ficam com `contact: null` e `matchedBy: "apagado"`, e um `ConsentLog` "erased" é criado

### Requirement: Página de captura pública
O sistema SHALL expor `/api/captura/[org]/[code]` sem login (CORS aberto, `noindex`, sem devolver dado do cliente): GET devolve uma ficha assinada (HMAC com `AUTH_SECRET`) e o texto de consentimento; POST aceita JSON ou formulário HTML de até 16 KB. O POST MUST recusar ficha ausente/inválida, enviada com menos de 2 s ou mais de 2 h; MUST fingir sucesso sem gravar quando o campo-isca `website` vem preenchido; MUST limitar a 5 envios por IP (só hash) a cada 10 min por formulário e 300 por hora por organização (429); MUST exigir a marcação de consentimento e o e-mail/telefone conforme `ask` (`email`, `phone`, `both`). Só formulários `active` de organizações ativas respondem; cada organização tem no máximo 50 formulários, com código sorteado de 64 bits.

#### Scenario: Robô preenche o campo-isca
- **WHEN** o POST traz `website` preenchido
- **THEN** a resposta é 200 (ou redireciona) e nada é gravado

#### Scenario: Formulário HTML enviado com sucesso
- **WHEN** um formulário `application/x-www-form-urlencoded` válido é enviado e a captura tem `redirectUrl`
- **THEN** o lead é criado com origem `landing` e consentimento do canal `landing`, o contador `submissions` sobe e a resposta é 303 para a página de obrigado

#### Scenario: Envios demais do mesmo IP
- **WHEN** o mesmo IP envia o 6º formulário em 10 minutos
- **THEN** a resposta é 429

### Requirement: Lead Ads da Meta com duas chaves
O sistema SHALL só guardar e processar avisos de formulários da Meta quando a variável `CRM_LEAD_ADS_ENABLED` for `true` E `Organization.leadAdsEnabled` for `true` (as duas desligadas por padrão). O webhook `/api/crm/lead-ads/webhook` SHALL responder ao GET de verificação só com `LEAD_ADS_VERIFY_TOKEN` correto (mínimo 16 caracteres, comparação em tempo constante) e, no POST, MUST responder 503 sem segredo configurado (`META_APP_SECRET` ou `LEAD_ADS_APP_SECRET`), 413 acima de 256 KB e 401 com assinatura `X-Hub-Signature-256` inválida (conferida no corpo cru). Com a chave geral desligada, o POST MUST responder 200 sem guardar nada.

#### Scenario: Chave geral desligada
- **WHEN** a Meta envia um aviso leadgen válido e `CRM_LEAD_ADS_ENABLED` não é `true`
- **THEN** a resposta é 200 com `switchedOff` igual ao número de avisos e nada é guardado

#### Scenario: Organização com a chave desligada
- **WHEN** a Página está cadastrada, mas a organização tem `leadAdsEnabled` falso
- **THEN** o aviso conta como `switchedOff` e não vira `LeadAdsEvent`

#### Scenario: Assinatura errada
- **WHEN** o POST chega com assinatura que não bate
- **THEN** a resposta é 401 e o contador diário `badSignature` sobe

### Requirement: Processamento idempotente de Lead Ads
O sistema SHALL guardar cada aviso como `LeadAdsEvent` único por (`organization`, `leadgenId`) e processá-lo buscando o lead na Graph API com o token criptografado da Página, criando o lead com origem `meta_lead_ads` e consentimento do canal `meta_lead_form`. Um lead cujo `origin.leadgenId` já existe MUST NOT ser criado de novo. Erros passageiros da Meta (limite, temporário, rede) SHALL ser reagendados com espera exponencial (até 60 min) por até 5 tentativas; os demais MUST marcar o aviso como `failed` e gravar `lastError` na Página. O processamento roda em laço do servidor a cada 15 s, pela rotina (`CRON_TOKEN`) ou por `POST /api/crm/lead-ads/processar` (com login, só a própria organização e só com as duas chaves ligadas). O cadastro de Página MUST conferir o token apenas com leitura (`GET /{page-id}`), exigir que o id devolvido seja o da Página e nunca escrever na Meta.

#### Scenario: Aviso repetido
- **WHEN** a Meta reenvia o mesmo `leadgen_id`
- **THEN** o segundo aviso conta como `duplicate` e não gera outro lead

#### Scenario: E-mail inválido no formulário
- **WHEN** o formulário da Meta traz um e-mail que não passa na validação
- **THEN** o lead é criado mesmo assim e o valor vai para o campo `email_informado`

### Requirement: Importação de planilha com prévia
O sistema SHALL importar CSV (`POST /api/crm/importar`) de até 2 MB e 5000 linhas, detectando `,`, `;` ou tab, sugerindo o mapa de colunas pelo cabeçalho e validando que cada destino é permitido, que nenhum campo recebe duas colunas e que há coluna de nome, e-mail, telefone ou @. Sem `commit: true` o sistema MUST só devolver a prévia (até 300 linhas, com status `new`, `update`, `dup_file` ou `invalid`) sem gravar nada. E-mail/telefone MUST entrar só com `consent: true` e base de pelo menos 3 caracteres; sem isso as linhas entram sem esses dados. Linhas repetidas no arquivo entram só na primeira ocorrência; etapa desconhecida cai na etapa padrão.

#### Scenario: Prévia
- **WHEN** a planilha é enviada sem `commit`
- **THEN** a resposta traz `committed: false`, contagens e prévia, e nenhum lead é criado

#### Scenario: Linha repetida no arquivo
- **WHEN** duas linhas têm o mesmo e-mail
- **THEN** a segunda fica como `dup_file` com "repetida no arquivo: só a primeira entra"

### Requirement: Relatório de leads e vendas por campanha
O sistema SHALL montar em `GET /api/crm/relatorios` o relatório da coorte de leads que entraram no período, agrupado por `campanha`, `conjunto`, `anuncio`, `post`, `automacao` ou `origem` (outro valor = 400), pelo primeiro toque ou pelo último (`toque=ultimo`), com ganhos no funil, vendas pagas/receita/reembolsos dos webhooks de venda no período, gasto do Tráfego, custo por lead, custo por ganho, CPA e ROAS = (receita − reembolsos) / gasto. O custo MUST aparecer só quando o id do toque é o mesmo id do gasto (`basis: "real"`); por post ou por nome de campanha na UTM MUST ser rotulado `estimativa`; UTM com nome que não bate MUST ficar sem custo. `?formato=csv` SHALL exportar o mesmo relatório em CSV.

#### Scenario: Campanha com gasto e sem lead
- **WHEN** uma campanha teve gasto no período e nenhum lead
- **THEN** ela aparece no relatório com 0 leads e o gasto

#### Scenario: Moedas diferentes
- **WHEN** a organização tem contas de anúncio em moedas diferentes
- **THEN** `currency` é "mista" e há uma nota avisando que os gastos foram somados sem conversão
