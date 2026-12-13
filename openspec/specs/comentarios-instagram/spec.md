# Comentários do Instagram

## Purpose
Descreve como o ContentHub busca (só leitura) e guarda os comentários dos posts das contas do Instagram de cada organização, como classifica cada comentário (regras em português, com cadeia de IA preparada mas sem provedor ativo), como monta o estudo de um post ou de um período e o relatório em texto plano, e como responde publicamente a um comentário, ação que fica atrás de duas chaves desligadas por padrão. Rotas em `src/app/api/instagram/comments/**`, lógica em `src/lib/instagram/comments.ts` e `src/lib/comments/**`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Busca de comentários só leitura
O sistema SHALL buscar comentários em `POST /api/instagram/comments/sync` para UMA conta da organização da sessão, exigindo `account` (400 "Escolha a conta para buscar os comentários." sem ela) e respondendo 404 para conta de outra organização. O escopo SHALL ser: `{ account, media }` para um post; `{ account, periodo | dias | de + ate }` para os posts publicados no período; ou só `{ account }` para os posts dos últimos 30 dias. A busca MUST NOT escrever nada no Instagram.

#### Scenario: Busca sem conta
- **WHEN** o corpo não traz `account`
- **THEN** a resposta é 400 no campo `account`

#### Scenario: Conta de outro cliente
- **WHEN** `account` é o id de uma conta de outra organização
- **THEN** a resposta é 404 e nenhuma chamada à Meta é feita

### Requirement: Gravação idempotente e espelho do Instagram
O sistema SHALL gravar cada comentário de primeiro nível e cada resposta por `(organização, conta, igId)` com upsert, sem duplicar ao rodar de novo, marcar como respondido o comentário que tiver resposta da própria conta (com a data da primeira resposta) e, quando a busca da mídia vier completa, apagar do banco os comentários que não vieram mais (apagados no Instagram). Cada mídia SHALL guardar o resumo da última busca: data, quantidade informada pelo Instagram, quantidade trazida, se veio completa e o erro.

#### Scenario: Rodar a busca duas vezes
- **WHEN** a mesma mídia é sincronizada duas vezes sem comentários novos
- **THEN** o número de comentários guardados não muda e `added` é 0 na segunda rodada

#### Scenario: Comentário apagado no Instagram
- **WHEN** uma busca completa não traz mais um comentário guardado
- **THEN** ele é removido do banco e contado em `removed`

### Requirement: Tetos de segurança da busca
O sistema SHALL limitar a busca recente a 25 mídias e 80 chamadas, a busca por período a 300 mídias e 400 chamadas, e qualquer rodada a 200 segundos. Ao bater um teto, SHALL guardar o que já veio e informar em `stopped` onde parou.

#### Scenario: Teto de chamadas
- **WHEN** a busca do período atinge 400 chamadas à Meta
- **THEN** a rodada para, mantém o que foi gravado e `stopped` diz "teto de segurança de 400 chamadas por rodada"

### Requirement: Token sem permissão de comentários
O sistema SHALL, quando a Meta recusar por falta de permissão, devolver 400 no campo `token` com a mensagem de que o token não tem a permissão `instagram_business_manage_comments` e que é preciso gerar e colar um token novo.

#### Scenario: Permissão ausente
- **WHEN** a leitura de comentários falha com erro de permissão
- **THEN** a resposta é 400 explicando a permissão `instagram_business_manage_comments` que falta

### Requirement: Painel de comentários de um post
O sistema SHALL devolver em `GET /api/instagram/comments` o painel de UM post, lendo só o banco, a partir de `?post=<id do post do calendário>` ou `?media=<id da mídia no Instagram>` (5 a 40 dígitos; fora disso 404). A resposta SHALL incluir a mídia com métricas e situação da última busca, a conta, a diferença entre comentários informados e trazidos (com aviso quando informados > trazidos), os comentários com respostas, o estudo, o relatório em texto, os rótulos das categorias, a situação da chave de resposta e o indicador `demo`.

#### Scenario: Post ainda não encontrado no Instagram
- **WHEN** `?post=` aponta para post do calendário sem mídia correspondente sincronizada
- **THEN** a resposta é 200 com `media: null` e o motivo "Esse post ainda não foi encontrado no Instagram..."

#### Scenario: Id de mídia inválido
- **WHEN** `?media=abc` é enviado
- **THEN** a resposta é 404

### Requirement: Estudo de comentários por período
O sistema SHALL devolver em `GET /api/instagram/comments/study` o estudo dos comentários dos posts publicados no período (mesmo seletor `periodo`, `dias`, `de`/`ate`, padrão 30 dias), para a conta pedida em `account` ou a primeira conta conectada (filtrável por `project`), lendo só o banco. Sem conta conectada SHALL responder com `account: null` e `study: null`.

#### Scenario: Organização sem conta
- **WHEN** a organização não tem conta conectada
- **THEN** a resposta traz `account: null`, `study: null`, `posts: []` e `report` vazio

### Requirement: Classificação dos comentários
O sistema SHALL classificar cada comentário em uma das categorias `elogio`, `duvida`, `objecao`, `preco`, `intencao`, `reclamacao`, `marcacao`, `spam` e `outro`, com sentimento `positivo`, `neutro` ou `negativo` e indicação de pergunta. A classificação padrão SHALL ser feita pelas regras `regras-v1` (léxico em português informal, sem custo e sem chamada externa), em ordem: spam, só emoji, ironia (vira reclamação), preço, reclamação, objeção, intenção, marcação, dúvida e elogio. Classificação de IA guardada no comentário SHALL prevalecer; sem ela, as regras são calculadas na hora. As categorias `duvida`, `preco`, `intencao`, `reclamacao` e `objecao` SHALL ser tratadas como as que pedem resposta.

#### Scenario: Pergunta de preço
- **WHEN** o comentário é "quanto custa?"
- **THEN** a categoria é `preco`, o sentimento é `neutro` e `isQuestion` é verdadeiro

#### Scenario: Link de divulgação
- **WHEN** o comentário contém um link `https://` ou "segue de volta"
- **THEN** a categoria é `spam`

#### Scenario: Elogio irônico
- **WHEN** o comentário traz "lindo, só que não"
- **THEN** a categoria é `reclamacao` com sentimento `negativo`

### Requirement: Cadeia de IA preparada e inativa
O sistema SHALL manter a cadeia de provedores de IA com fallback (tempo limite de 20 segundos, lotes de 40 comentários, saída conferida contra o schema e a lista pedida), em que o primeiro provedor válido vence e, se todos falharem, as regras são usadas. Nesta versão a lista de adaptadores HTTP MUST estar vazia, de modo que nenhuma chamada a provedor de IA sai do sistema.

#### Scenario: Provedor devolve saída inválida
- **WHEN** um provedor responde fora do schema ou com itens faltando
- **THEN** a tentativa é descartada e o próximo provedor (ou as regras) classifica

### Requirement: Estudo e relatório em texto plano
O sistema SHALL calcular o estudo só a partir do que está guardado, separando os comentários do público dos da própria conta, e trazer: total, primeiro nível, respostas da conta, pessoas distintas, distribuição por categoria e sentimento, perguntas agrupadas por tema, termos e comentaristas mais frequentes, não respondidos (total, importantes, mais antigo), taxa e tempo médio e mediano de resposta, distribuição por hora e dia da semana em horário de Brasília, melhores horários e ideias de post. O relatório SHALL ser texto plano, sem markdown e sem asterisco.

#### Scenario: Comentários da própria conta
- **WHEN** o post tem respostas feitas pela própria conta
- **THEN** elas contam em `ownReplies` e na taxa de resposta, mas não no total do público

### Requirement: Resposta pública atrás de duas chaves
O sistema SHALL enviar resposta pública em `POST /api/instagram/comments/[id]/reply` somente quando `IG_COMMENT_REPLY_ENABLED` for `true` E a organização tiver `commentReplyEnabled === true`. A chave MUST ser conferida antes de qualquer leitura: desligada, a resposta é 403 com a mensagem de que responder está desligado e "Nada foi enviado.".

#### Scenario: Chave do cliente desligada
- **WHEN** a chave geral está ligada mas a organização não tem `commentReplyEnabled`
- **THEN** a resposta é 403 e nada é lido nem enviado ao Instagram

### Requirement: Validação e registro da resposta
O sistema SHALL, com as chaves ligadas, exigir comentário da organização (404 se não existir), mensagem não vazia (400 "Escreva a resposta.") de até 1.000 caracteres (400), `confirm: true` (409 "Confirme o envio: a resposta é pública e aparece no Instagram na hora.") e comentário não oculto (409), e conta ativa. A resposta a uma resposta SHALL ir para o comentário pai, pois o Instagram só aceita resposta a primeiro nível. Após o envio, SHALL gravar a resposta como comentário próprio com quem enviou, marcar o comentário alvo como respondido, registrar `comentario.respondido` no AuditLog sem o texto e responder 201 com `_id`, `igId` e `sentByName`.

#### Scenario: Envio sem confirmação
- **WHEN** a mensagem é válida mas `confirm` não é `true`
- **THEN** a resposta é 409 no campo `confirm` e nada é enviado

#### Scenario: Resposta enviada
- **WHEN** as chaves estão ligadas e o pedido é válido e confirmado
- **THEN** a resposta é publicada no Instagram, o comentário alvo fica `answered` e o AuditLog guarda os ids sem o texto

### Requirement: Isolamento e limpeza dos comentários
O sistema MUST filtrar toda leitura, gravação e exclusão de comentários pela organização da sessão, e SHALL apagar os comentários guardados de uma conta quando ela é desconectada.

#### Scenario: Comentário de outra organização
- **WHEN** alguém tenta responder com o id de um comentário de outra organização (com as chaves ligadas)
- **THEN** a resposta é 404 "Comentário" e nada é enviado
