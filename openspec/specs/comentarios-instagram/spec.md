# Comentários do Instagram

## Purpose
Busca (só leitura) os comentários dos posts das contas conectadas, guarda-os por organização, classifica cada um (regras em português; IA com fallback ainda sem provedor ligado), monta o estudo por post e por período com relatório em texto plano, e permite responder publicamente um comentário atrás de duas chaves desligadas por padrão.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Buscar comentários sob demanda
O sistema SHALL aceitar `POST /api/instagram/comments/sync` (acesso `org`, `maxDuration` 300 s) com `account` obrigatório e escopo: `media` (um post), `periodo`/`dias`/`de`+`ate` (posts publicados no período, até 300) ou nada (posts dos últimos 30 dias, até 25). A busca MUST ser só leitura no Instagram e a conta MUST ser da organização da sessão (senão 404).

#### Scenario: Sem conta
- **WHEN** o corpo não traz `account`
- **THEN** a resposta é 400 no campo `account`

#### Scenario: Conta de outro cliente
- **WHEN** `account` é de outra organização
- **THEN** a resposta é 404

### Requirement: Tetos de chamadas e tempo
O sistema MUST limitar cada rodada de comentários a 80 chamadas no escopo recente e 400 no escopo de período ou post, e a 200 segundos; ao bater o teto, MUST guardar o que veio e informar o motivo em `stopped`. Mídia cujo `comments_count` informado seja 0 MUST ser marcada como conferida sem gastar chamada (e os comentários guardados dela saem).

#### Scenario: Teto de chamadas atingido
- **WHEN** a busca de período chega a 400 chamadas
- **THEN** a rodada para com `stopped` indicando o teto e o que já veio fica gravado

### Requirement: Gravação idempotente e sincronizada
O sistema MUST gravar comentários e respostas por `igId` (rodar de novo não duplica), marcar como `own` os da própria conta, marcar o comentário de primeiro nível como `answered` (com `answeredAt` da primeira resposta da conta) e, quando a busca da mídia for completa, apagar os comentários que não vieram mais. O registro MUST guardar só nome de usuário, texto, data, curtidas e se está oculto, sem id de usuário nem foto do autor.

#### Scenario: Comentário apagado no Instagram
- **WHEN** uma busca completa da mídia não traz mais um comentário guardado
- **THEN** o comentário é removido do banco

### Requirement: Erros na busca de comentários
O sistema MUST, em erro de uma mídia só (parâmetro ou desconhecido), registrar o erro em `commentsSync` e seguir para a próxima; erro de permissão MUST parar a rodada com a mensagem de que falta `instagram_business_manage_comments`; outros erros MUST parar a rodada com `ok: false` e `error`.

#### Scenario: Token sem permissão de comentários
- **WHEN** a Meta devolve erro de permissão ao listar comentários
- **THEN** o resultado traz `ok: false` e a mensagem pedindo token novo com a permissão de comentários

### Requirement: Comentários na sincronização diária
O sistema SHALL buscar os comentários dos posts recentes no fim de cada sincronização normal da conta, sem buscar na sincronização de histórico; falha nessa etapa MUST virar aviso e não derrubar a sincronização.

#### Scenario: Comentários falham na sincronização
- **WHEN** a busca de comentários dá erro durante a sincronização diária
- **THEN** a sincronização termina com `ok: true` e o aviso "Comentários não vieram"

### Requirement: Diferença entre informado e entregue
O sistema MUST calcular, por mídia conferida, quantos comentários o Instagram informou e quantos entregou, e quando o informado for maior MUST mostrar o aviso de que, enquanto o aplicativo não for aprovado pela Meta, só aparecem comentários de contas de teste. Mídias com comentário informado e ainda não buscadas MUST ser contadas em `pendingMedia`.

#### Scenario: Instagram entrega menos do que informa
- **WHEN** a mídia informa 40 comentários e só 0 foram entregues
- **THEN** o painel recebe `gap.show: true` com a mensagem explicativa e o relatório começa com "ATENÇÃO"

### Requirement: Classificação dos comentários
O sistema SHALL classificar cada comentário em uma das categorias `elogio`, `duvida`, `objecao`, `preco`, `intencao`, `reclamacao`, `marcacao`, `spam` ou `outro`, com sentimento (`positivo`, `neutro`, `negativo`) e se é pergunta. Uma classificação guardada válida MUST prevalecer; sem ela, MUST valer a classificação por regras `regras-v1` (léxico em português, sem custo e sem chamada externa), em que spam vem antes de tudo e ironia simples vira reclamação.

#### Scenario: Pedido de preço
- **WHEN** o comentário é "Qual o valor da consulta?"
- **THEN** a categoria é `preco`, sentimento `neutro` e `isQuestion: true`

#### Scenario: Elogio irônico
- **WHEN** o comentário é "Ótimo atendimento, só que não"
- **THEN** a categoria é `reclamacao` com sentimento `negativo`

### Requirement: Cadeia de IA com fallback para regras
O sistema SHALL manter um classificador por IA que tenta os provedores em ordem, em lotes de 40, com tempo máximo de 20 segundos por tentativa, aceitando só saída que bata com o schema e a lista pedida, e caindo nas regras quando todos falharem. Os comentários MUST ser enviados como dado (só id e texto até 600 caracteres, sem o nome de usuário). Hoje nenhum adaptador de provedor está registrado (`LLM_ADAPTERS` vazio), então nenhuma chamada de IA sai.

#### Scenario: Provedor devolve saída fora do schema
- **WHEN** o primeiro provedor devolve quantidade de itens diferente da pedida
- **THEN** a tentativa conta como falha e o próximo provedor (ou as regras) é usado

### Requirement: Estudo dos comentários
O sistema SHALL montar o estudo considerando só o público (fora a própria conta): totais, pessoas, contagem e percentual por categoria, sentimento, perguntas agrupadas por tema, termos mais citados, quem mais comenta, horários e dias (em Brasília), ideias de post, e respostas da conta. "Sem resposta" e tempo de resposta MUST considerar só comentários de primeiro nível fora de spam, e os importantes são os de dúvida, preço, intenção, reclamação e objeção.

#### Scenario: Comentário de spam sem resposta
- **WHEN** um comentário de primeiro nível classificado como `spam` não tem resposta
- **THEN** ele não entra na contagem de "sem resposta"

### Requirement: Painel de um post
O sistema SHALL servir `GET /api/instagram/comments` (acesso `org`, só lê o banco) com `media` (id numérico do Instagram de 5 a 40 dígitos) ou `post` (id do post do calendário), devolvendo mídia, métricas, comentários com respostas, estudo, diferença informado x entregue, relatório em texto, rótulos, estado da chave de resposta e `demo`. Post do calendário ainda não encontrado no Instagram MUST voltar `media: null` com o motivo.

#### Scenario: Post ainda não sincronizado
- **WHEN** `post` aponta para post sem mídia correspondente gravada
- **THEN** a resposta traz `media: null` e orienta sincronizar depois de publicado

#### Scenario: Id de mídia malformado
- **WHEN** `media` não é numérico
- **THEN** a resposta é 404

### Requirement: Estudo por período e relatório
O sistema SHALL servir `GET /api/instagram/comments/study` (acesso `org`, só lê o banco) com os mesmos parâmetros de período do painel do Instagram e `project`/`account`, estudando os comentários dos posts publicados no período (até 300 posts) e devolvendo, por post, comentários informados e entregues, sem resposta e perguntas. O relatório em texto plano MUST sair sem markdown e terminar dizendo se a classificação foi automática simples ou por IA.

#### Scenario: Organização sem conta conectada
- **WHEN** não há conta do Instagram com token
- **THEN** a resposta traz `account: null`, `study: null` e `report` vazio

### Requirement: Resposta pública atrás de duas chaves
O sistema MUST enviar resposta a comentário por `POST /api/instagram/comments/[id]/reply` só com `IG_COMMENT_REPLY_ENABLED` igual a `true` e `commentReplyEnabled` da organização ligado (só o administrador da plataforma altera); a chave MUST ser conferida antes de qualquer leitura, e desligada a resposta é 403 sem nada enviado. Também MUST exigir texto não vazio de até 1000 caracteres, `confirm: true` (senão 409), comentário da organização não oculto e conta ativa.

#### Scenario: Chave desligada
- **WHEN** qualquer uma das duas chaves está desligada
- **THEN** a resposta é 403 e nada é enviado ao Instagram

#### Scenario: Sem confirmação
- **WHEN** as chaves estão ligadas e o corpo não traz `confirm: true`
- **THEN** a resposta é 409 no campo `confirm` lembrando que a resposta é pública

#### Scenario: Responder uma resposta
- **WHEN** o comentário escolhido é uma resposta (tem `parentIgId`)
- **THEN** a resposta é enviada ao comentário pai, o pai fica `answered` e a auditoria `comentario.respondido` registra ids sem o texto

### Requirement: Comentários saem com a conta
O sistema MUST apagar os comentários guardados de uma conta quando ela for desconectada (`DELETE /api/social-accounts/[id]`), informando quantos saíram.

#### Scenario: Desconectar conta
- **WHEN** a conta é apagada pela organização dona
- **THEN** os comentários dela são removidos e a resposta traz `commentsDeleted`
