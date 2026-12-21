# CRM de leads

## Purpose
Reúne os leads de uma organização (contatos com `lead: true`) num ou mais funis com etapas, responsável, valor, etiquetas, campos, tarefas, notas e linha do tempo. Leads entram por cadastro à mão, automação do direct, formulário público de captura, importação de planilha CSV e formulários de cadastro da Meta (Lead Ads); toda entrada guarda origem e toques de atribuição e só guarda e-mail/telefone com consentimento registrado. Inclui mesclagem de repetidos, exportação LGPD e relatório de leads e vendas por campanha, conjunto, anúncio, post, automação ou origem.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Isolamento e permissões das rotas do CRM
O sistema MUST restringir todas as rotas `api/crm/*` à organização da sessão, permitindo a qualquer membro listar, cadastrar e editar leads, tarefas, notas, mesclar e importar, e reservando ao dono (ou administrador) criar, editar e apagar funis, apagar leads, exportar dados do lead, apagar formulários de captura e gerenciar Páginas do Lead Ads.

#### Scenario: Membro tenta apagar funil
- **WHEN** um membro sem gestão chama `DELETE /api/crm/funis/[id]`
- **THEN** a rota é recusada pela regra de acesso `owner`

#### Scenario: Lead de outra organização
- **WHEN** alguém pede `GET /api/crm/leads/[id]` com o id de um contato de outra organização
- **THEN** a resposta é 404 "Lead"

### Requirement: Funis e etapas
O sistema MUST criar sozinho o funil padrão "Vendas" (Novo, Em conversa, Proposta, Ganhou, Perdeu) na primeira consulta e permitir até 10 funis por organização, cada um com 1 a 12 etapas (nome até 30 caracteres, tipo `open`, `won` ou `lost`, cor `#rrggbb` opcional) e ao menos uma etapa em andamento; nome do funil com 2 a 60 caracteres e único.

#### Scenario: Remover etapa com leads
- **WHEN** o dono salva o funil sem uma etapa que ainda tem leads e sem informar `moveTo` para ela
- **THEN** a resposta é 409 com a contagem de leads e nada muda
- **AND** com `moveTo` apontando para uma etapa que continua, os leads são movidos e a etapa sai

#### Scenario: Apagar funil padrão ou com leads
- **WHEN** o dono tenta apagar o funil padrão
- **THEN** a resposta é 400 pedindo para escolher outro como padrão antes
- **AND** um funil não padrão com leads devolve 409 pedindo para mover os leads

### Requirement: Consentimento para guardar e-mail e telefone
O sistema MUST guardar e-mail e telefone de um lead somente quando houver consentimento registrado (`consent.given`), gravando canal, texto, versão e um `ConsentLog` com a ação `given`; sem consentimento, o dado é descartado (`droppedContact`) mas ainda serve para achar o lead repetido.

#### Scenario: Cadastro à mão sem autorização
- **WHEN** `POST /api/crm/leads` traz e-mail ou telefone sem `consent: true`
- **THEN** a resposta é 400 no campo `consent`
- **AND** com `consent: true` mas `consentBasis` com menos de 3 caracteres a resposta é 400 no campo `consentBasis`

#### Scenario: Edição acrescenta telefone em lead sem consentimento
- **WHEN** `PUT /api/crm/leads/[id]` inclui telefone novo para um lead sem consentimento e sem `consent`/`consentBasis`
- **THEN** a resposta é 400 e nada é gravado

### Requirement: Validação de contato e repetidos
O sistema MUST validar e-mail (até 254 caracteres, formato com domínio) e telefone (Brasil com DDD 11 a 99, 10 ou 11 dígitos, celular de 11 dígitos começando com 9, ou internacional com `+` e 8 a 15 dígitos) e tratar como o mesmo lead quem tiver o mesmo e-mail ou, depois, a mesma chave de telefone (o fixo antigo de 10 dígitos com 6-9 casa com o celular com 9).

#### Scenario: Mesmo e-mail cadastrado de novo
- **WHEN** um lead é cadastrado com o e-mail de um contato existente
- **THEN** o existente é atualizado (completa o que falta, soma etiquetas, atualiza o último toque) e a resposta traz `created: false` e `deduped: true` com status 200

#### Scenario: Telefone inválido
- **WHEN** o telefone informado tem DDD menor que 11
- **THEN** a resposta é 400 no campo `phone`

### Requirement: Atribuição por toques
O sistema MUST registrar em cada entrada um toque (tipo, rótulo, campanha, conjunto, anúncio, formulário, post, captura e UTMs) mantendo o primeiro toque (`firstTouch`) como o mais antigo e o último (`lastTouch`) como o mais recente, e definir a origem (`origin.kind`) só se o contato ainda não tiver uma.

#### Scenario: Lead volta por outra campanha
- **WHEN** um lead existente entra de novo por um formulário de outra campanha
- **THEN** `firstTouch` continua o original, `lastTouch` passa a ser o novo e a linha do tempo ganha "Entrou de novo"

### Requirement: Lista, filtros e exportação CSV de leads
O sistema MUST listar até 1000 leads do funil escolhido (padrão quando `funil` vazio) com filtros `etapa`, `responsavel` (id, `eu` ou `ninguem`), `origem`, `campanha`, `etiqueta`, período e busca `q` (nome, @, e-mail e, com 4+ dígitos, telefone), devolvendo totais por etapa, tarefas abertas por lead e `capped` quando atingir o teto; `?formato=csv` exporta `leads.csv` com BOM UTF-8 e células de fórmula neutralizadas com apóstrofo.

#### Scenario: Exportar leads
- **WHEN** `GET /api/crm/leads?formato=csv`
- **THEN** sai `leads.csv` com colunas de nome, contato, etapa, responsável, valor, origem, ids de campanha/anúncio/post, UTMs, etiquetas, data de entrada e consentimento

### Requirement: Edição do lead e mudança de etapa
O sistema MUST permitir editar nome (até 120), e-mail, telefone, etiquetas (até 30, cada uma até 30 caracteres de letras, números, espaço, `_`, `.`, `-`), campos (até 30, valor até 300), valor em reais, responsável (usuário ativo da organização), motivo de perda (até 200) e etapa, registrando cada mudança na linha do tempo; ao entrar em etapa `won`/`lost` grava `wonAt`/`lostAt`.

#### Scenario: Etapa inexistente
- **WHEN** a edição pede uma etapa que não existe no funil
- **THEN** a resposta é 400 "Etapa não existe neste funil."

#### Scenario: Tirar do funil
- **WHEN** a edição envia `lead: false`
- **THEN** o contato sai do funil mas continua nos contatos, com evento "Saiu do funil"

#### Scenario: Responsável de fora
- **WHEN** o responsável informado não é usuário ativo da organização
- **THEN** a resposta é 400 "Responsável não encontrado nesta conta."

### Requirement: Notas e tarefas
O sistema MUST aceitar notas de até 2000 caracteres e tarefas com título até 200 caracteres, data opcional e responsável (padrão: quem criou), listando em `GET /api/crm/tarefas` até 300 tarefas abertas (ou concluídas com `feitas=1`, só as minhas com `minhas=1`) e marcando atrasadas; concluir tarefa grava `doneAt` e evento na linha do tempo.

#### Scenario: Nota vazia
- **WHEN** `POST /api/crm/leads/[id]/notas` chega sem texto
- **THEN** a resposta é 400 "Escreva a nota."

#### Scenario: Data de lembrete inválida
- **WHEN** a tarefa traz `dueAt` que não é data
- **THEN** a resposta é 400 no campo `dueAt`

### Requirement: Mesclar cadastros repetidos
O sistema MUST juntar dois cadastros em `POST /api/crm/leads/[id]/mesclar` mantendo o contato do Instagram (se houver um) ou o atual, completando campos vazios, unindo etiquetas e campos, mantendo o primeiro toque mais antigo e o último mais recente, movendo linha do tempo, tarefas, consentimentos, execuções e avisos do Lead Ads e apagando o outro.

#### Scenario: Dois contatos do Instagram na mesma conta
- **WHEN** os dois cadastros têm IGSID real da mesma conta
- **THEN** a resposta é 400 e nada é juntado

#### Scenario: Mesmo cadastro
- **WHEN** `other` é o próprio lead
- **THEN** a resposta é 400 "Escolha dois cadastros diferentes."

### Requirement: Exportação e exclusão a pedido (LGPD)
O sistema MUST permitir só ao dono exportar em `GET /api/crm/leads/[id]/exportar` um JSON `dados-do-lead.json` com pessoa (sem `clickKey` e `pending`), linha do tempo, tarefas, consentimentos, execuções de automação, vendas e visitas do site, registrando um `ConsentLog` `exported`; e excluir o lead em `DELETE /api/crm/leads/[id]` com a mesma limpeza da exclusão de contato.

#### Scenario: Exportação registrada
- **WHEN** o dono exporta os dados de um lead
- **THEN** o arquivo é baixado e fica um registro de consentimento com ação `exported` e base "exportação a pedido (LGPD)"

### Requirement: Opções do CRM
O sistema MUST devolver em `GET /api/crm/opcoes` numa chamada só os funis, a equipe ativa, as etiquetas e origens usadas pelos leads, todas as origens conhecidas, as campanhas (dos leads e do Tráfego), a contagem das minhas tarefas atrasadas, `canManage` e o estado das chaves do Lead Ads.

#### Scenario: Abrir a tela do CRM
- **WHEN** um membro abre o CRM
- **THEN** recebe as opções apenas da própria organização, com rótulos em português para cada origem

### Requirement: Formulários públicos de captura
O sistema MUST permitir até 50 formulários de captura por organização (nome 2 a 80, pede `email`, `phone` ou `both`, consentimento até 600 caracteres, página de obrigado `http(s)`, post opcional), cada um com código aleatório de 64 bits e HTML pronto para colar, e expor `GET/POST /api/captura/[org]/[code]` com CORS aberto, `no-store` e `noindex`, nunca devolvendo dado do cliente.

#### Scenario: Ficha anti-robô
- **WHEN** a página chama o GET de um formulário ativo
- **THEN** recebe um token assinado com `AUTH_SECRET`, o tipo de pedido e o texto de consentimento
- **AND** formulário inativo ou código fora de `^[\w-]{8,20}$` devolve 404

#### Scenario: Envio válido
- **WHEN** o POST traz token emitido entre 2 s e 2 h antes, consentimento marcado e o contato pedido
- **THEN** o lead é criado ou atualizado com origem `landing` (ou toque `link` se houver post), consentimento de canal `landing` com versão do texto, UTMs do corpo ou da página, e a resposta é `ok` com o endereço de obrigado (formulário HTML comum recebe 303)

#### Scenario: Defesas
- **WHEN** o campo-isca `website` vem preenchido
- **THEN** a resposta finge sucesso e nada é guardado
- **AND** token rápido demais ou vencido dá 400 no campo `_t`, sem consentimento dá 400 no campo `consent`, corpo acima de 16 KB dá 413 e mais de 5 envios por IP em 10 min por formulário ou 300 por hora por organização dá 429

### Requirement: Importação de planilha CSV
O sistema MUST importar CSV de até 2 MB e 5000 linhas (delimitador vírgula, ponto e vírgula ou tab detectado no cabeçalho), sugerindo o destino de cada coluna pelo nome, exigindo coluna de nome, e-mail, telefone ou @, sem duas colunas no mesmo destino, e mostrando uma prévia (até 300 linhas) com `new`, `update`, `dup_file` e `invalid`; só grava com `commit: true`.

#### Scenario: Prévia
- **WHEN** `POST /api/crm/importar` chega sem `commit`
- **THEN** devolve mapa, contagens e prévia com `committed: false` e nada é gravado

#### Scenario: Sem autorização declarada
- **WHEN** a importação é confirmada sem `consent: true`
- **THEN** as linhas entram (nome, @, etiquetas, campos) sem e-mail e telefone, contadas em `droppedContact`
- **AND** com `consent: true` e `consentBasis` menor que 3 caracteres a resposta é 400

#### Scenario: Linhas problemáticas
- **WHEN** uma linha repete e-mail ou telefone de outra do arquivo, ou tem valor, e-mail ou telefone inválido
- **THEN** a repetida vira `dup_file` (só a primeira entra) e a inválida vira `invalid` com o motivo; etapa desconhecida cai na etapa padrão

### Requirement: Lead Ads da Meta com duas chaves
O sistema MUST só receber e processar formulários de cadastro da Meta quando `CRM_LEAD_ADS_ENABLED` for `true` E a organização tiver `leadAdsEnabled`; o webhook `api/crm/lead-ads/webhook` verifica o challenge com `LEAD_ADS_VERIFY_TOKEN` (16+ caracteres) e confere `X-Hub-Signature-256` com `META_APP_SECRET` (ou `LEAD_ADS_APP_SECRET`) no corpo cru de até 256 KB.

#### Scenario: Chave do servidor desligada
- **WHEN** chega aviso `leadgen` válido com `CRM_LEAD_ADS_ENABLED` desligada
- **THEN** a rota responde 200 com `switchedOff` e nada é guardado

#### Scenario: Assinatura inválida
- **WHEN** a assinatura não confere
- **THEN** a resposta é 401 e o contador diário `leadads:` soma `badSignature`
- **AND** sem segredo configurado a resposta é 503

#### Scenario: Aviso guardado
- **WHEN** chega um aviso de Página cadastrada e ativa numa organização ligada
- **THEN** o aviso é guardado uma vez por `leadgen_id` e organização (repetidos contam como `duplicate`; Página desconhecida como `unknownPage`)

### Requirement: Processamento dos avisos do Lead Ads
O sistema MUST buscar cada lead na Meta com o token criptografado da Página, mapear `field_data` (mapa da Página ou padrão), completar campanha e conjunto pelo anúncio sincronizado, criar ou atualizar o lead com origem `meta_lead_ads` e consentimento de canal `meta_lead_form`, repetir erros passageiros com espera exponencial (até 60 min) até 5 tentativas e rodar no laço do servidor a cada 15 s ou em `POST /api/crm/lead-ads/processar`.

#### Scenario: E-mail inválido no formulário
- **WHEN** o e-mail vindo da Meta não passa na validação
- **THEN** o lead é criado mesmo assim e o valor vai para o campo `email_informado`

#### Scenario: Processar pela tela com chave desligada
- **WHEN** um usuário logado chama o processar com a chave do cliente desligada
- **THEN** a resposta é `enabled: false` com a mensagem e nada é processado
- **AND** com `CRON_TOKEN` a rotina percorre todas as organizações ligadas

#### Scenario: Lead já processado
- **WHEN** o `leadgen_id` já está na origem de um contato
- **THEN** o aviso é concluído com "Lead já estava no CRM." sem chamar a Meta

### Requirement: Páginas do Lead Ads
O sistema MUST permitir só ao dono cadastrar uma Página (id numérico com 5+ dígitos, token com 20+ caracteres), conferindo o token apenas com leitura (`GET /{page-id}?fields=id,name`) e guardando-o criptografado, sem nunca escrever na Meta; mapa de campos aceita até 40 entradas com destinos `name`, `first_name`, `last_name`, `email`, `phone`, `ignore` ou `field:<chave>`.

#### Scenario: Token de outra Página
- **WHEN** o token devolve um id diferente do informado
- **THEN** a resposta é 400 "Esse token não é desta Página."

#### Scenario: Página repetida
- **WHEN** a mesma Página é cadastrada de novo na organização
- **THEN** a resposta é 400 "Esta Página já está cadastrada."

#### Scenario: Apagar Página
- **WHEN** o dono apaga uma Página
- **THEN** os avisos ainda não concluídos dela são apagados junto

### Requirement: Relatório de atribuição de leads e vendas
O sistema MUST gerar em `GET /api/crm/relatorios` o relatório da coorte de leads que entraram no período, agrupado por `campanha`, `conjunto`, `anuncio`, `post`, `automacao` ou `origem` (padrão `campanha`) pelo primeiro toque ou pelo último (`toque=ultimo`), com ganhos no funil, vendas pagas, receita e reembolsos dos webhooks de venda, e custo, custo por lead, CPA e ROAS só quando o id bate com o gasto do Tráfego no período.

#### Scenario: Agrupamento inválido
- **WHEN** `agrupar` não é um dos valores aceitos
- **THEN** a resposta é 400 no campo `agrupar`

#### Scenario: Custo por estimativa
- **WHEN** o agrupamento é por post, ou a campanha foi ligada pelo nome na UTM
- **THEN** a linha traz `basis: "estimativa"` com a observação; UTM que não casa com campanha sincronizada fica sem custo

#### Scenario: Exportar relatório
- **WHEN** `formato=csv`
- **THEN** sai `relatorio-leads-<grupo>.csv` com as colunas do relatório
