# Instagram: métricas, relatórios e comentários

## Purpose
Descreve como o ContentHub conecta contas do Instagram de um cliente (organização), sincroniza métricas e posts, monta painel e relatórios por período, e lê, estuda e (atrás de duas chaves) responde comentários.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes principais: `src/lib/instagram/*`, `src/lib/comments/*`, `src/app/api/instagram/*`, `src/app/api/social-accounts/*`, `src/models/{SocialAccount,InstagramMedia,InstagramComment}.ts`.

## Requirements

### Requirement: Isolamento por organização e sigilo do token
O sistema SHALL filtrar toda leitura e escrita de contas, mídias e comentários pela organização da sessão, e MUST gravar o token criptografado e nunca devolvê-lo para a tela (`publicAccount` não inclui o token; `social-accounts` grava credenciais com `sealCredentials`).

#### Scenario: Conta de outro cliente
- **WHEN** uma rota como `POST /api/instagram/accounts/[id]/test` ou `POST /api/instagram/comments/sync` recebe o id de uma conta de outra organização
- **THEN** a resposta é 404 ("Conta" não encontrada) e nada é lido na Meta

#### Scenario: Campo de credencial em branco na edição
- **WHEN** `PUT /api/social-accounts/[id]` recebe credencial vazia
- **THEN** o valor já gravado é mantido

#### Scenario: Desconectar a conta
- **WHEN** `DELETE /api/social-accounts/[id]` apaga a conta
- **THEN** os comentários guardados daquela conta também são apagados (`purgeComments`) e a resposta informa `commentsDeleted`

### Requirement: Conectar colando o token
O sistema SHALL conectar uma conta via `POST /api/instagram/connect` validando o token na Meta, exigindo projeto da própria organização e conta profissional, e MUST recusar token com menos de 20 caracteres (após remover espaços e o prefixo "Bearer").

#### Scenario: Token do login do Instagram
- **WHEN** o token não começa com `EAA`
- **THEN** o sistema lê `/me` em `graph.instagram.com`, tenta trocar por token longo se `IG_APP_SECRET` existir e, se a Meta recusar a troca, guarda o token colado presumindo 60 dias (`tokenExpiryEstimated=true`)

#### Scenario: Conta pessoal
- **WHEN** a Meta informa um tipo de conta fora de BUSINESS, MEDIA_CREATOR ou CREATOR
- **THEN** a conexão é recusada (erro `conta_nao_profissional`); se a Meta não informar o tipo, não bloqueia

#### Scenario: Mesma conta no mesmo projeto
- **WHEN** a conta do Instagram (mesmo `accountId`) já existe no projeto
- **THEN** o registro existente é atualizado em vez de duplicado

### Requirement: Login unificado (token EAA)
O sistema SHALL tratar token iniciado por `EAA` como login unificado (`tokenKind=facebook_login`, host `graph.facebook.com`), listando as contas do Instagram das Páginas que o token enxerga, e MUST pedir a escolha quando houver mais de uma.

#### Scenario: Token enxerga várias contas
- **WHEN** o token lista mais de uma conta e não veio `igUserId`
- **THEN** a rota responde 200 com `choose` (lista sem token) e a tela reenvia com `igUserId`

#### Scenario: Token não enxerga nenhuma conta
- **WHEN** a lista vem vazia
- **THEN** a resposta é 400 orientando atribuir a Página ao usuário do sistema no Portfólio Empresarial

#### Scenario: igUserId fora da lista
- **WHEN** o `igUserId` enviado não aparece para aquele token
- **THEN** a resposta é 400 no campo `igUserId`

### Requirement: Login pelo Instagram (OAuth) atrás de chave
O sistema SHALL oferecer `GET /api/instagram/oauth/start` e `/callback` somente quando `IG_OAUTH_ENABLED=true` e existirem `IG_APP_ID`, `IG_APP_SECRET` e `APP_URL` (ou `IG_OAUTH_REDIRECT_URI`); o `state` MUST ser assinado, valer 10 minutos e estar amarrado a usuário, organização, projeto e a um nonce em cookie httpOnly (`ch_ig_oauth`).

#### Scenario: Chave desligada
- **WHEN** o OAuth não está disponível
- **THEN** o start responde 403 ("ainda não está liberado. Use o token") e o callback redireciona para a tela do Instagram com `ig_erro`

#### Scenario: State de outro navegador ou vencido
- **WHEN** o usuário, a organização ou o nonce do cookie não batem, ou o state venceu
- **THEN** a conexão é recusada e a pessoa é mandada clicar em Conectar de novo

#### Scenario: Pessoa cancela na Meta
- **WHEN** o callback volta com `error` e `error_reason=user_denied`
- **THEN** redireciona com aviso de que nada foi conectado

#### Scenario: Escopos padrão
- **WHEN** `IG_OAUTH_SCOPES` não está definido
- **THEN** os escopos pedidos são `instagram_business_basic` e `instagram_business_manage_insights`, mais `instagram_business_content_publish` se `IG_PUBLISH_ENABLED=true`

### Requirement: Renovar e testar o token
O sistema SHALL classificar o token (`planTokenAction`) e MUST respeitar a regra da Meta de só renovar token com mais de 24h de idade; token do login unificado nunca é renovado pelo sistema.

#### Scenario: Renovar antes de 24h
- **WHEN** `POST /api/instagram/accounts/[id]/renew` é chamado com token obtido há menos de 24h
- **THEN** a resposta é 409 explicando que a renovação ocorrerá na próxima sincronização

#### Scenario: Token do login unificado
- **WHEN** a conta é `facebook_login`
- **THEN** a renovação devolve a conta sem chamar a Meta; sem validade o estado é `nao_expira`, com validade vencida é `vencido`

#### Scenario: Faixa de renovação
- **WHEN** faltam 15 dias ou menos para vencer, ou a validade é presumida, e o token tem 24h ou mais
- **THEN** o estado é `renovar` (com menos de 24h, `aguardar_24h`)

#### Scenario: Testar
- **WHEN** `POST /api/instagram/accounts/[id]/test` é chamado
- **THEN** o sistema lê o perfil na Meta e atualiza usuário, tipo, seguidores e foto

### Requirement: Sincronização de métricas
O sistema SHALL sincronizar via `POST /api/instagram/sync` apenas contas ativas do Instagram com token, uma por vez, renovando o token quando o estado for `renovar`, e MUST parar a conta com erro amigável quando o token estiver vencido, gravando `lastSyncError`.

#### Scenario: Sincronização diária
- **WHEN** a conta já foi sincronizada antes e não foi pedido histórico
- **THEN** busca perfil e seguidores do dia, alcance/views dos últimos 30 dias que faltam (sempre rebuscando os 3 mais recentes), até 200 posts dos últimos 90 dias e os comentários dos posts recentes

#### Scenario: Falha ao renovar
- **WHEN** a renovação do token falha durante a sincronização
- **THEN** vira aviso em `warnings` e a sincronização continua

#### Scenario: Post do calendário encontrado
- **WHEN** uma mídia tem o mesmo id gravado em `externalIds.instagram` de um Post do projeto
- **THEN** as métricas do Post (views, likes, comments, shares, saves) são atualizadas

### Requirement: Histórico de 12 meses com tetos de segurança
O sistema SHALL buscar histórico (até 365 dias de posts e até 90 dias de métricas da conta) na primeira sincronização da conta ou quando o corpo traz `{ account, historico: true }`, e MUST limitar a rodada a 1000 mídias, 1500 chamadas e 240 s, nunca "encolhendo" `mediaHistorySince`.

#### Scenario: Histórico sem conta
- **WHEN** `historico: true` vem sem `account`
- **THEN** a resposta é 400 no campo `account`

#### Scenario: Teto atingido
- **WHEN** o teto de chamadas/tempo/mídias é atingido ou a Meta limita
- **THEN** o que veio fica gravado, `stopped` e `historyNote` dizem onde parou e o aviso pede para buscar de novo

#### Scenario: Cron nunca busca histórico
- **WHEN** a chamada vem com o token de rotina
- **THEN** o corpo é ignorado e não há busca de histórico (exceto a primeira sincronização automática de conta nova)

#### Scenario: Comentários no histórico
- **WHEN** a rodada é de histórico
- **THEN** os comentários não são buscados

### Requirement: Rotina com CRON_TOKEN
O sistema SHALL aceitar em `POST /api/instagram/sync` e `GET /api/instagram/report` (acesso `org+cron`) o cabeçalho `Authorization: Bearer <CRON_TOKEN>` e, nesse caso, MUST percorrer todas as organizações ativas; com login, só a organização da sessão.

#### Scenario: Relatório pela rotina
- **WHEN** a rotina chama o relatório com o token
- **THEN** o filtro `project` é ignorado e vêm relatórios de todas as contas ativas de todas as organizações ativas

### Requirement: Períodos e painel
O sistema SHALL resolver o período em dias de Brasília com precedência `de`/`ate` > `dias` > `periodo` > padrão 30 dias, comparando sempre com o período anterior de mesmo tamanho, e MUST recusar com 400 (indicando o campo) entrada inválida, datas futuras, fim antes do início ou intervalo acima de 366 dias.

#### Scenario: Presets
- **WHEN** `periodo` é `7d`, `30d`, `90d`, `mes` ou `mes-passado`
- **THEN** o período é montado até hoje (ou o mês anterior inteiro); outro valor dá 400 no campo `periodo`

#### Scenario: Só a data inicial
- **WHEN** vem `de` sem `ate`
- **THEN** o fim é hoje

#### Scenario: Painel sem conta
- **WHEN** `GET /api/instagram/dashboard` não acha conta conectada
- **THEN** devolve `account: null` e `dashboard: null`, sem erro; com conta, lê só o banco (não chama a Meta)

### Requirement: Relatórios em texto plano
O sistema SHALL devolver em `GET /api/instagram/report` relatórios em texto plano (sem markdown e sem travessão) lidos só do banco, com tipos `segunda` (padrão), `raiox`, `periodo` (quando há parâmetro de período, ignorando `tipo`) e `comentarios` (estudo dos comentários; sem período, 30 dias).

#### Scenario: Pedido com período
- **WHEN** a URL traz `periodo`, `dias`, `de` ou `ate` sem `tipo=comentarios`
- **THEN** o relatório gerado é o do período

### Requirement: Busca de comentários só leitura com tetos
O sistema SHALL buscar comentários via `POST /api/instagram/comments/sync` sem escrever nada no Instagram, de forma idempotente, e MUST limitar a rodada (recentes: 30 dias, 25 posts, 80 chamadas; período: 300 posts, 400 chamadas; 200 s em ambos).

#### Scenario: Post sem comentários informados
- **WHEN** a Meta informa 0 comentários na mídia
- **THEN** registra a conferência sem gastar chamada e apaga comentários guardados antes

#### Scenario: Busca completa
- **WHEN** a busca de uma mídia termina sem corte
- **THEN** comentários que não vieram mais (apagados no Instagram) são removidos do banco

#### Scenario: Token sem permissão
- **WHEN** a Meta responde erro de permissão
- **THEN** a rodada para com mensagem pedindo token com `instagram_business_manage_comments`; erro de parâmetro/desconhecido de uma mídia só pula para a próxima

#### Scenario: Diferença informada x entregue
- **WHEN** o Instagram informa mais comentários do que entregou
- **THEN** a tela e o relatório mostram o aviso de que, sem a aprovação do app pela Meta, só aparecem comentários de contas de teste

### Requirement: Estudo e classificação de comentários
O sistema SHALL classificar cada comentário em uma categoria (elogio, dúvida, objeção, preço, intenção, reclamação, marcação, spam, outro), sentimento e "é pergunta", usando a classificação de IA guardada quando válida e, senão, as regras léxicas `regras-v1`, e MUST calcular o estudo (`buildStudy`) só a partir do banco, ignorando comentários da própria conta.

#### Scenario: Sem resposta
- **WHEN** o estudo conta comentários sem resposta
- **THEN** considera só comentários de primeiro nível, não respondidos e que não são spam; "importantes" são dúvida, preço, intenção, reclamação e objeção

#### Scenario: Ironia simples
- **WHEN** o texto traz marca de ironia ou de espera ("só que não", "até agora nada")
- **THEN** a regra classifica como reclamação negativa

#### Scenario: IA sem adaptador
- **WHEN** não há adaptador de provedor registrado (`LLM_ADAPTERS` vazio em `src/lib/comments/llm.ts`)
- **THEN** nenhuma chamada de IA sai e vale a classificação por regras

### Requirement: Resposta pública a comentário com duas chaves
O sistema SHALL enviar resposta pública via `POST /api/instagram/comments/[id]/reply` somente com `IG_COMMENT_REPLY_ENABLED=true` no servidor E `Organization.commentReplyEnabled` ligado (só o administrador liga, em Admin › Clientes), e MUST conferir as chaves antes de ler ou enviar qualquer coisa.

#### Scenario: Chave desligada
- **WHEN** qualquer uma das chaves está desligada
- **THEN** a resposta é 403 e nada é enviado ao Instagram

#### Scenario: Validações
- **WHEN** a mensagem está vazia, passa de 1000 caracteres, falta `confirm: true` ou o comentário está oculto
- **THEN** a resposta é 400 (texto), 409 (confirmação) ou 409 (oculto), sem envio

#### Scenario: Resposta a uma resposta
- **WHEN** o comentário alvo é uma resposta
- **THEN** a resposta vai para o comentário pai; o original é marcado como respondido e a auditoria `comentario.respondido` guarda quem e onde, sem o texto

### Requirement: Modo demonstração
O sistema SHALL responder no lugar da Meta com dados de exemplo quando `IG_MOCK=1`, sem sair para a internet, e MUST sinalizar `demo: true` nas respostas de painel e comentários.

#### Scenario: OAuth em demonstração
- **WHEN** `IG_MOCK=1` e o OAuth está liberado
- **THEN** o start volta direto ao callback com um código de demonstração
