# CRM

## Purpose
O CRM organiza os leads de cada organização em funis com etapas, com linha do tempo, notas, tarefas, consentimento (LGPD), mescla de cadastros repetidos, exportação, importação de planilha, formulários de captura públicos, entrada pelos formulários de cadastro da Meta (Lead Ads) e relatório de leads e vendas por campanha. Rotas em `src/app/api/crm/**` e `src/app/api/captura/**`, regras em `src/lib/crm/**`, modelos em `src/models/Crm.ts` (leads são documentos `Contact` com `lead: true`). Toda consulta é filtrada pela organização da sessão. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Funis e etapas
O sistema SHALL manter funis por organização, criando sozinho o funil padrão "Vendas" com as etapas Novo, Em conversa, Proposta (em andamento), Ganhou (ganho) e Perdeu (perda) na primeira leitura. `GET /api/crm/funis` é aberto a membros; `POST /api/crm/funis`, `PUT` e `DELETE /api/crm/funis/[id]` exigem o dono (papel `owner`). Limites: até 10 funis, até 12 etapas, nome de etapa até 30 caracteres, nome do funil com 2 a 60 caracteres, pelo menos uma etapa do tipo `open`.

#### Scenario: Remover etapa com leads sem destino
- **WHEN** o dono salva um funil sem uma etapa que ainda tem leads e não informa `moveTo` com uma etapa de destino válida
- **THEN** a resposta é 409 com a quantidade de leads na etapa e nada é alterado

#### Scenario: Apagar funil padrão ou com leads
- **WHEN** o dono tenta apagar o funil marcado como padrão
- **THEN** a resposta é 400 pedindo para escolher outro padrão antes
- **WHEN** o funil não padrão ainda tem leads
- **THEN** a resposta é 409 pedindo para mover os leads antes

#### Scenario: Nome de funil repetido
- **WHEN** o dono cria ou renomeia um funil com nome já usado na organização
- **THEN** a resposta é 400 "Já existe um funil com esse nome."

### Requirement: Lista, filtros e exportação CSV de leads
O sistema SHALL listar em `GET /api/crm/leads` os leads de um funil (padrão quando `funil` não é informado), aceitando os filtros `etapa`, `responsavel` (`eu`, `ninguem` ou id), `origem`, `campanha`, `etiqueta`, período e busca `q` (nome, @, e-mail e, com 4 ou mais dígitos, telefone), com no máximo 1000 linhas (`capped: true` ao atingir), contagem e soma de valor por etapa e tarefas abertas por lead. Com `?formato=csv` o sistema MUST devolver o arquivo `leads.csv` (UTF-8 com BOM) e prefixar com apóstrofo células que começam com `=`, `+`, `-`, `@`, tab ou CR.

#### Scenario: Exportar lista filtrada
- **WHEN** um membro chama `GET /api/crm/leads?formato=csv&etapa=proposta`
- **THEN** recebe `text/csv` como anexo `leads.csv` só com os leads daquela etapa e organização

### Requirement: Cadastro manual e deduplicação
O sistema SHALL criar leads à mão em `POST /api/crm/leads` exigindo pelo menos nome, @, e-mail ou telefone. E-mail e telefone MUST só ser aceitos com `consent: true` e `consentBasis` de pelo menos 3 caracteres. Um lead com o mesmo e-mail ou a mesma chave de telefone na organização SHALL ser atualizado em vez de duplicado (resposta 200 com `deduped: true`); lead novo responde 201.

#### Scenario: E-mail sem autorização
- **WHEN** o cadastro manual traz e-mail sem `consent: true`
- **THEN** a resposta é 400 no campo `consent` e nada é gravado

#### Scenario: Telefone já existente
- **WHEN** o cadastro manual traz um telefone cuja chave normalizada já pertence a um contato da organização
- **THEN** o contato existente é completado (nome, campos e valor só se estavam vazios; etiquetas somadas) e a resposta é 200 com `created: false`

### Requirement: Consentimento para dados de contato em toda entrada
O sistema MUST guardar e-mail e telefone de um lead somente quando houver consentimento registrado (`consent.given`); sem ele, os dados são descartados (`droppedContact`) mas ainda servem para achar o lead repetido. Cada consentimento dado, exportação e exclusão SHALL ser registrado em `ConsentLog` com canal, campos e base.

#### Scenario: Edição de e-mail em lead sem consentimento
- **WHEN** `PUT /api/crm/leads/[id]` informa um e-mail novo para um lead sem consentimento e sem `consent: true` com `consentBasis`
- **THEN** a resposta é 400 no campo `consent`

### Requirement: Detalhe, edição e mudança de etapa do lead
O sistema SHALL devolver em `GET /api/crm/leads/[id]` o lead, até 200 eventos da linha do tempo, as tarefas, até 50 registros de consentimento e possíveis repetidos (mesmo e-mail, telefone ou @). `PUT` SHALL aceitar nome, e-mail, telefone, etiquetas (até 30), campos (até 30, valor até 300 caracteres), valor em reais, responsável (usuário ativo da organização), motivo de perda, saída do funil (`lead: false`) e etapa; mudar para etapa de ganho grava `wonAt`, para perda grava `lostAt` e o motivo (até 200 caracteres), e cada mudança entra na linha do tempo.

#### Scenario: Etapa inexistente
- **WHEN** o `PUT` envia uma `stage` que não existe no funil
- **THEN** a resposta é 400 "Etapa não existe neste funil."

#### Scenario: Lead de outra organização
- **WHEN** o id do lead não pertence à organização da sessão
- **THEN** a resposta é 404

### Requirement: Notas e tarefas
O sistema SHALL registrar notas em `POST /api/crm/leads/[id]/notas` (texto obrigatório, até 2000 caracteres) e tarefas em `POST /api/crm/leads/[id]/tarefas` (título até 200 caracteres, data opcional, responsável padrão = quem criou). `GET /api/crm/tarefas` SHALL listar até 300 tarefas abertas da equipe, com `?minhas=1` só as do usuário e `?feitas=1` as concluídas; `PUT`/`DELETE /api/crm/tarefas/[id]` editam, concluem (gravando `doneAt` e evento na linha do tempo) ou apagam.

#### Scenario: Data inválida no lembrete
- **WHEN** a tarefa é criada com `dueAt` que não é uma data válida
- **THEN** a resposta é 400 no campo `dueAt`

### Requirement: Mesclar cadastros repetidos
O sistema SHALL juntar dois cadastros em `POST /api/crm/leads/[id]/mesclar` com `{ other }`, mantendo o contato do Instagram quando houver um, senão o do `id`; os campos vazios do que fica são completados pelo outro, etiquetas são unidas, o primeiro toque mais antigo e o último mais recente são preservados, e linha do tempo, tarefas, consentimentos, execuções de automação e avisos de Lead Ads passam para o que fica. O outro cadastro é apagado.

#### Scenario: Dois contatos reais do Instagram
- **WHEN** os dois cadastros são contatos reais do Instagram da mesma conta
- **THEN** a resposta é 400 e nada é mesclado

#### Scenario: Mesmo cadastro
- **WHEN** `other` é igual ao `id`
- **THEN** a resposta é 400 "Escolha dois cadastros diferentes."

### Requirement: Direitos do titular (LGPD)
O sistema SHALL permitir só ao dono exportar tudo sobre a pessoa em `GET /api/crm/leads/[id]/exportar` (arquivo `dados-do-lead.json` com pessoa, linha do tempo, tarefas, consentimentos, execuções de automação, vendas e visitas do site, sem o campo da organização) registrando a exportação, e excluir o lead em `DELETE /api/crm/leads/[id]`.

#### Scenario: Membro tenta exportar
- **WHEN** um usuário sem permissão de dono chama a exportação ou a exclusão
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

### Requirement: Importação de planilha CSV
O sistema SHALL importar CSV em `POST /api/crm/importar` com até 2 MB e 5000 linhas, detectando o separador (vírgula, ponto e vírgula ou tab) e sugerindo o mapa de colunas pelo cabeçalho. Sem `commit: true` SHALL devolver só a prévia (até 300 linhas, situação `new`, `update`, `dup_file` ou `invalid`) sem gravar nada. O mapa MUST apontar pelo menos uma coluna para nome, e-mail, telefone ou @, e duas colunas não podem ir para o mesmo campo. E-mail/telefone só são gravados com `consent: true` e `consentBasis` de 3+ caracteres.

#### Scenario: Prévia sem gravar
- **WHEN** a planilha é enviada sem `commit`
- **THEN** a resposta traz `committed: false`, as contagens e a prévia, e nenhum lead é criado

#### Scenario: Linha repetida no arquivo
- **WHEN** duas linhas trazem o mesmo e-mail
- **THEN** só a primeira entra e a segunda aparece como `dup_file`

### Requirement: Formulários de captura (cadastro)
O sistema SHALL listar, criar (`/api/crm/capturas`, membros), editar (`PUT /api/crm/capturas/[id]`, membros) e apagar (`DELETE`, só o dono) formulários de captura, até 50 por organização, cada um com código aleatório de 64 bits, funil/etapa, responsável, etiquetas, o que pedir (`email`, `phone` ou `both`), texto de consentimento (até 600 caracteres), endereço de obrigado https e post opcional. A resposta SHALL incluir a URL pública e o HTML pronto para colar.

#### Scenario: Endereço de obrigado inválido
- **WHEN** `redirectUrl` não é um endereço http(s) válido
- **THEN** a resposta é 400 no campo `redirectUrl`

### Requirement: Envio público de captura
O sistema SHALL expor `/api/captura/[org]/[code]` sem login, com CORS aberto e `X-Robots-Tag: noindex`: `GET` devolve a ficha assinada (HMAC com `AUTH_SECRET`), o que pedir e o texto de consentimento; `POST` aceita JSON ou formulário HTML até 16 KB. O envio MUST ser rejeitado quando a ficha falta ou é inválida, tem menos de 2 s ou mais de 2 h, quando não há consentimento, ou quando passa de 5 envios por IP a cada 10 min por formulário ou 300 por hora na organização. Campo-isca `website` preenchido SHALL fingir sucesso sem gravar. A resposta nunca devolve dados do lead.

#### Scenario: Envio rápido demais
- **WHEN** o POST chega menos de 2 segundos depois da emissão da ficha
- **THEN** a resposta é 400 no campo `_t`

#### Scenario: Limite por IP
- **WHEN** o mesmo IP envia o sexto formulário em 10 minutos
- **THEN** a resposta é 429

#### Scenario: Formulário HTML com página de obrigado
- **WHEN** um formulário `application/x-www-form-urlencoded` válido é enviado e a captura tem `redirectUrl`
- **THEN** o sistema cria ou atualiza o lead com origem `landing` e responde 303 para o endereço de obrigado

#### Scenario: Corpo grande ou código inexistente
- **WHEN** o corpo passa de 16 KB
- **THEN** a resposta é 413
- **WHEN** o código não existe, está inativo ou a organização está inativa
- **THEN** a resposta é 404

### Requirement: Lead Ads da Meta: chaves e Páginas
O sistema SHALL ligar a entrada de leads dos formulários da Meta só com as duas chaves: variável `CRM_LEAD_ADS_ENABLED=true` e `leadAdsEnabled` na organização. O dono SHALL cadastrar Páginas em `POST /api/crm/lead-ads/paginas` (id numérico de 5+ dígitos, token de 20+ caracteres conferido só com leitura `GET /{page-id}?fields=id,name`, guardado cifrado), editar e apagar em `/api/crm/lead-ads/paginas/[id]` (apagar remove os avisos não concluídos). `GET /api/crm/lead-ads` mostra chaves, Páginas e os últimos 50 avisos.

#### Scenario: Token de outra Página
- **WHEN** a Meta responde com id diferente do `pageId` informado
- **THEN** a resposta é 400 "Esse token não é desta Página."

#### Scenario: Página repetida
- **WHEN** a Página já está cadastrada na organização
- **THEN** a resposta é 400 no campo `pageId`

### Requirement: Webhook leadgen da Meta
O sistema SHALL expor `/api/crm/lead-ads/webhook` público. `GET` MUST devolver `hub.challenge` só com `hub.mode=subscribe` e `hub.verify_token` igual a `LEAD_ADS_VERIFY_TOKEN` (16+ caracteres), senão 403. `POST` MUST responder 503 sem segredo configurado (`META_APP_SECRET` ou `LEAD_ADS_APP_SECRET`), 413 acima de 256 KB, 401 com `X-Hub-Signature-256` inválida (contada) e 400 com JSON inválido; com `CRM_LEAD_ADS_ENABLED` desligada responde 200 sem guardar. Avisos válidos são guardados uma vez por organização com a Página ativa e a chave ligada.

#### Scenario: Assinatura inválida
- **WHEN** o POST chega com assinatura que não confere com o corpo cru
- **THEN** a resposta é 401 e nada é guardado

#### Scenario: Aviso repetido
- **WHEN** o mesmo `leadgen_id` chega de novo para a mesma organização
- **THEN** o aviso é contado como `duplicate` e não é guardado de novo

### Requirement: Processamento dos avisos de Lead Ads
O sistema SHALL processar os avisos pendentes em `POST /api/crm/lead-ads/processar` (login = só a própria organização, com a chave da conta ligada; `CRON_TOKEN` = todas as organizações com a chave), e também num laço do servidor a cada 15 s quando a chave geral está ligada, até 50 avisos por organização por rodada. Cada aviso busca o lead na Meta com o token da Página, mapeia os campos (mapa da Página ou padrão), completa campanha/conjunto pelo anúncio sincronizado e cria ou atualiza o lead com origem `meta_lead_ads`. Erro passageiro da Meta (limite, temporário, rede) SHALL ser reagendado com espera crescente até 60 min, em até 5 tentativas; os demais erros marcam `failed` e gravam `lastError` na Página.

#### Scenario: Chave da conta desligada
- **WHEN** um usuário logado chama o processamento com a chave da organização desligada
- **THEN** a resposta traz `enabled: false`, a mensagem e `processed: 0`

#### Scenario: Lead já no CRM
- **WHEN** já existe contato com o mesmo `origin.leadgenId`
- **THEN** o aviso é concluído com a nota "Lead já estava no CRM." sem nova chamada à Meta

### Requirement: Opções e relatório de leads e vendas
O sistema SHALL devolver em `GET /api/crm/opcoes` funis, equipe ativa, etiquetas, origens, campanhas, tarefas atrasadas do usuário e a situação das chaves de Lead Ads. `GET /api/crm/relatorios` SHALL agrupar leads que entraram no período por `agrupar` = `campanha`, `conjunto`, `anuncio`, `post`, `automacao` ou `origem` (primeiro toque, ou último com `toque=ultimo`), somando ganhos no funil, vendas pagas, receita e reembolsos dos webhooks de venda, e mostrando gasto, custo por lead, CPA e ROAS só quando o id bate com o gasto do Tráfego (por post ou pelo nome da campanha na UTM, rotulado como estimativa). `?formato=csv` devolve `relatorio-leads-<grupo>.csv`.

#### Scenario: Agrupamento inválido
- **WHEN** `agrupar` não é um dos valores aceitos
- **THEN** a resposta é 400 no campo `agrupar`

#### Scenario: UTM com nome desconhecido
- **WHEN** o lead só tem `utm_campaign` com nome que não bate com nenhuma campanha sincronizada
- **THEN** a linha aparece como `utm_campaign: <nome>` sem gasto, com observação explicando
