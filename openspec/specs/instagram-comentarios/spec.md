# Instagram: comentários e estudo de comentários

## Purpose
Descreve a busca (só leitura) dos comentários das mídias do Instagram, o que fica guardado, o painel de um post, o estudo dos comentários por post ou por período, o aviso de comentários retidos pela Meta e a resposta pública a comentários, que fica atrás de duas chaves desligadas. Código principal: `src/lib/instagram/comments.ts`, `src/lib/comments/**`, `src/models/InstagramComment.ts`, rotas `src/app/api/instagram/comments`, `comments/sync`, `comments/study` e `comments/[id]/reply`, e as telas `src/components/instagram/PostComments.tsx` e `CommentStudy.tsx`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Busca de comentários só leitura e por escopo
`POST /api/instagram/comments/sync` MUST exigir `account` da organização da sessão e SHALL buscar os comentários (com respostas) de um post (`media`), dos posts publicados num período (`periodo`, `dias` ou `de`/`ate`) ou, sem escopo, dos posts dos últimos 30 dias; a busca MUST não escrever nada no Instagram.

#### Scenario: Sem conta
- **WHEN** o pedido não traz `account`
- **THEN** a rota responde 400 no campo `account`

#### Scenario: Conta de outro cliente
- **WHEN** a conta informada não pertence à organização
- **THEN** a rota responde 404

### Requirement: Tetos de chamadas e tempo na busca
A busca SHALL respeitar teto de chamadas (80 na sincronização normal, limitada a 25 mídias; 400 na busca por período, até 300 mídias) e de 200 segundos por rodada, guardando o que veio e informando onde parou; mídia com zero comentários informados MUST ser marcada como conferida sem gastar chamada.

#### Scenario: Post sem comentários
- **WHEN** a mídia tem `comments` igual a 0 nas métricas
- **THEN** a mídia é marcada como conferida e completa, sem chamada à Meta, e comentários guardados antes dela são apagados

#### Scenario: Teto atingido
- **WHEN** o teto de chamadas acaba no meio
- **THEN** o resultado traz `stopped` com o motivo e os comentários já lidos ficam guardados

### Requirement: Falha de comentários não derruba a sincronização de métricas
Na sincronização diária de métricas (fora do histórico), o sistema SHALL buscar os comentários dos posts recentes e MUST transformar qualquer falha dessa etapa em aviso, sem marcar a sincronização como falha.

#### Scenario: Token sem permissão de comentários
- **WHEN** a Meta recusa a leitura de comentários por permissão
- **THEN** a sincronização termina com sucesso e traz o aviso "Comentários não vieram"

### Requirement: Dados mínimos de terceiros
O sistema MUST guardar de cada comentário apenas o @ do autor, texto, data, curtidas, se é resposta e de qual comentário, se está oculto, se é da própria conta e se já foi respondido, e MUST não guardar id de usuário, foto ou perfil do autor.

#### Scenario: Comentário guardado
- **WHEN** um comentário é lido da Meta
- **THEN** o documento `InstagramComment` tem `username` e `text`, sem identificador do usuário autor

### Requirement: Painel de um post
`GET /api/instagram/comments` SHALL devolver, a partir de `media` (id numérico do Instagram) ou `post` (post do calendário da organização), a mídia com métricas, os comentários guardados, o estudo e o relatório do post, lendo só o banco.

#### Scenario: Post do calendário ainda não encontrado
- **WHEN** o post do calendário não tem mídia correspondente sincronizada
- **THEN** a resposta traz `media` nulo e o motivo, pedindo para sincronizar depois de publicado

#### Scenario: Id de mídia inválido
- **WHEN** `media` não é numérico de 5 a 40 dígitos
- **THEN** a rota responde 404

### Requirement: Aviso de comentários retidos pela Meta
O sistema SHALL comparar o total de comentários informado pelo Instagram com o total entregue e, quando o informado for maior, MUST exibir o aviso "O Instagram informou N comentários, mas só liberou M" explicando que só aparecem comentários de contas de teste enquanto o aplicativo não é aprovado.

#### Scenario: Acesso padrão da Meta
- **WHEN** o post informa 40 comentários e só 2 foram entregues
- **THEN** a resposta traz `gap.show` verdadeiro e a mensagem do aviso

### Requirement: Estudo dos comentários calculado sem chamada externa
O estudo SHALL ser calculado a partir dos comentários guardados, sem chamar ninguém, com total do público (excluídos os da própria conta), categorias, sentimento, perguntas agrupadas, termos, quem mais comenta, não respondidos, taxa e tempo de resposta, horários e dias da semana; `GET /api/instagram/comments/study` SHALL fazer isso para os posts publicados no período.

#### Scenario: Estudo do período
- **WHEN** a pessoa pede o estudo de 30 dias de uma conta
- **THEN** a resposta traz o estudo, a lista de posts do período com não respondidos e perguntas por post, e o relatório em texto

### Requirement: Classificação por regras com contrato de IA preparado
A classificação SHALL usar as categorias elogio, dúvida, objeção, preço, intenção, reclamação, marcação, spam e outro, calculadas por regras em português (`regras-v1`) na leitura quando não houver classificação de IA guardada; a cadeia de provedores de IA MUST existir só como contrato, sem adaptador HTTP registrado, portanto sem chamada externa.

#### Scenario: Comentário pedindo preço
- **WHEN** o texto é "quanto custa?"
- **THEN** a categoria calculada é `preco`

#### Scenario: Classificação de IA guardada
- **WHEN** o comentário tem `cls` válido guardado
- **THEN** essa classificação é usada no lugar das regras

### Requirement: Resposta pública atrás de duas chaves
`POST /api/instagram/comments/[id]/reply` MUST verificar primeiro `IG_COMMENT_REPLY_ENABLED=true` e a chave da organização (`commentReplyEnabled`), respondendo 403 sem ler nem enviar nada quando qualquer uma estiver desligada; com as chaves ligadas, MUST exigir texto de até 1.000 caracteres e `confirm: true` (409 sem confirmação) e MUST recusar comentário oculto.

#### Scenario: Chave desligada
- **WHEN** qualquer das duas chaves está desligada
- **THEN** a rota responde 403 e nada é enviado ao Instagram

#### Scenario: Sem confirmação
- **WHEN** as chaves estão ligadas e o pedido não traz `confirm: true`
- **THEN** a rota responde 409 no campo `confirm`

### Requirement: Registro da resposta enviada
Ao responder, o sistema SHALL mandar a resposta ao comentário de primeiro nível (resposta a uma resposta vai para o comentário pai), gravar a resposta como da própria conta com quem enviou, marcar o comentário como respondido e MUST registrar auditoria `comentario.respondido` sem o texto.

#### Scenario: Resposta enviada
- **WHEN** a resposta é aceita pela Meta
- **THEN** a rota devolve 201 com o id da resposta e o nome de quem respondeu, e o comentário alvo fica com `answered` verdadeiro
