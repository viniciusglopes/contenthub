# Instagram: contas e métricas

## Purpose
Cobre a conexão de contas do Instagram por token colado ou OAuth, a renovação do token, a sincronização de métricas, o painel por período e os relatórios em texto. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Conexão por token colado
O sistema SHALL validar na Meta o token enviado a `POST /api/instagram/connect` e gravá-lo cifrado, ligado a um projeto da organização, respondendo 201.

#### Scenario: Token do login do Instagram
- **WHEN** o token não começa com `EAA`
- **THEN** a conta é lida em `/me` e, com `IG_APP_SECRET`, o sistema tenta trocá-lo por um longo; sem troca, presume 60 dias

#### Scenario: Token do login unificado
- **WHEN** o token começa com `EAA` e enxerga mais de uma conta do Instagram sem `igUserId`
- **THEN** a resposta é 200 com `choose`, a lista de contas sem o token

#### Scenario: Conta não profissional
- **WHEN** o tipo informado não é empresa nem criador
- **THEN** a conexão é recusada

#### Scenario: Reconexão
- **WHEN** a mesma conta já existe no projeto
- **THEN** ela é atualizada em vez de duplicada

### Requirement: Conexão por OAuth
O sistema SHALL oferecer `GET /api/instagram/oauth/start` e `/callback` somente com `IG_OAUTH_ENABLED=true`, `IG_APP_ID`, `IG_APP_SECRET` e URL de retorno (`IG_OAUTH_REDIRECT_URI` ou `APP_URL`).

#### Scenario: Desligado
- **WHEN** falta a chave ou a configuração
- **THEN** o início responde 403 orientando usar o token

#### Scenario: State conferido
- **WHEN** o retorno traz `state` vencido (10 minutos), de outro usuário, organização ou navegador
- **THEN** nada é conectado e a tela recebe `ig_erro`

#### Scenario: Escopos
- **WHEN** `IG_OAUTH_SCOPES` não está definida
- **THEN** pede os escopos básico e de insights, mais o de publicação se `IG_PUBLISH_ENABLED=true`

### Requirement: Segredos fora das respostas
O sistema MUST cifrar o token com `CONTENTHUB_ENC_KEY` e nunca devolvê-lo nas rotas de contas, informando apenas se o campo está preenchido.

#### Scenario: Consulta de contas
- **WHEN** o usuário chama `GET /api/social-accounts`
- **THEN** recebe `credentialsFilled`, validade e estado do token, sem o valor

### Requirement: Gestão das contas
O sistema SHALL permitir a usuários da organização criar, editar, testar e remover contas em `/api/social-accounts` e `/api/instagram/accounts/{id}/test`.

#### Scenario: Credencial em branco
- **WHEN** a edição envia campo de credencial vazio
- **THEN** o valor gravado é mantido

#### Scenario: Remoção
- **WHEN** a conta é apagada
- **THEN** os comentários guardados dela também são apagados

### Requirement: Renovação do token
O sistema SHALL renovar o token do login do Instagram na sincronização quando faltam 15 dias ou a validade é presumida, só com mais de 24 horas de idade.

#### Scenario: Renovação manual cedo demais
- **WHEN** `POST /api/instagram/accounts/{id}/renew` é chamado com token de menos de 24 horas
- **THEN** a resposta é 409

#### Scenario: Login unificado
- **WHEN** a conta usa token `EAA`
- **THEN** o sistema não o renova

### Requirement: Sincronização de métricas
O sistema SHALL sincronizar em `POST /api/instagram/sync` perfil, seguidores, alcance e views diários, mídias com métricas e, fora do histórico, comentários recentes.

#### Scenario: Com login
- **WHEN** um usuário chama a rota
- **THEN** só as contas ativas da sua organização são sincronizadas (ou a de `project` ou `account`)

#### Scenario: Cron
- **WHEN** a chamada usa o token de rotina
- **THEN** percorre todas as organizações ativas e nunca busca histórico

#### Scenario: Falha em uma conta
- **WHEN** o token venceu ou a Meta recusa
- **THEN** o erro fica em `lastSyncError` e as demais contas seguem

### Requirement: Histórico com limites
O sistema SHALL buscar histórico na primeira sincronização ou com `historico: true`: posts de até 365 dias e métricas da conta de até 90 dias, com teto de 1000 mídias, 1500 chamadas e 240 segundos por rodada.

#### Scenario: Histórico sem conta
- **WHEN** `historico: true` vem sem `account`
- **THEN** a resposta é 400

#### Scenario: Parada antes do fim
- **WHEN** um teto ou limite da Meta é atingido
- **THEN** o que veio fica gravado e o resultado informa o motivo

### Requirement: Métricas nos posts do calendário
O sistema SHALL copiar as métricas da mídia para o post do mesmo projeto cujo `externalIds.instagram` é o id da mídia.

#### Scenario: Post publicado
- **WHEN** a sincronização encontra a mídia correspondente
- **THEN** views, likes, comentários, compartilhamentos e salvamentos do post são atualizados

### Requirement: Período e painel
O sistema SHALL montar em `GET /api/instagram/dashboard`, lendo só o banco, o painel de uma conta em dias de Brasília, comparado ao período anterior de mesmo tamanho (padrão 30 dias).

#### Scenario: Período inválido
- **WHEN** as datas são futuras, invertidas ou o intervalo passa de 366 dias
- **THEN** a resposta é 400 com o campo

#### Scenario: Precedência
- **WHEN** vêm `de`/`ate`, `dias` e `periodo`
- **THEN** valem as datas, depois `dias`, depois `periodo`

### Requirement: Relatórios em texto
O sistema SHALL devolver em `GET /api/instagram/report` relatórios em texto plano (`segunda` por padrão, `raiox`, `comentarios` ou o do período), sem chamar a Meta.

#### Scenario: Uso pelo cron
- **WHEN** a chamada usa o token de rotina
- **THEN** vêm relatórios das contas ativas de todas as organizações ativas
