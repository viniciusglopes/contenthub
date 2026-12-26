# Instagram: comentários

## Purpose
Cobre a leitura dos comentários do Instagram, a classificação automática, o estudo por post ou período e a resposta pública controlada por chaves. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Busca somente leitura
O sistema SHALL buscar comentários em `POST /api/instagram/comments/sync` para uma conta da organização: um post (`media`), um período ou, sem nada disso, os posts dos últimos 30 dias.

#### Scenario: Sem conta
- **WHEN** `account` não é informado
- **THEN** a resposta é 400

#### Scenario: Conta de outro cliente
- **WHEN** a conta não pertence à organização
- **THEN** a resposta é 404

### Requirement: Limites da busca
O sistema SHALL limitar a busca recente a 25 mídias e 80 chamadas, e a de período a 300 mídias e 400 chamadas, com tempo máximo de 200 segundos.

#### Scenario: Teto atingido
- **WHEN** um limite é alcançado
- **THEN** o que veio fica gravado e o resultado traz o motivo em `stopped`

### Requirement: Gravação sem duplicar
O sistema MUST gravar comentários e respostas por conta e id do Instagram, removendo os que sumiram somente quando a busca da mídia foi completa.

#### Scenario: Buscar de novo
- **WHEN** a mesma mídia é buscada outra vez
- **THEN** os registros são atualizados, sem duplicar

### Requirement: Permissão ausente
O sistema SHALL informar a falta da permissão de comentários do token em vez de tratar como ausência de comentários.

#### Scenario: Erro de permissão
- **WHEN** a Meta recusa por permissão
- **THEN** a rodada para e o erro fica registrado na mídia e no resultado

### Requirement: Classificação por regras
O sistema SHALL classificar cada comentário por regras em português (elogio, dúvida, objeção, preço, intenção, reclamação, marcação, spam, outro) com sentimento e indicação de pergunta; não há provedor de IA registrado para comentários.

#### Scenario: Sem classificação gravada
- **WHEN** um comentário é lido sem classificação guardada
- **THEN** ela é calculada na hora pelas regras

### Requirement: Estudo por post e período
O sistema SHALL montar, lendo só o banco, o painel de um post em `GET /api/instagram/comments` e o estudo de um período em `GET /api/instagram/comments/study`, com perguntas, sem resposta, tempo de resposta, ideias e relatório em texto plano.

#### Scenario: Diferença entre informado e entregue
- **WHEN** o Instagram informa mais comentários do que entregou
- **THEN** a resposta traz aviso com os dois números

#### Scenario: Post ainda não sincronizado
- **WHEN** o post do calendário não tem mídia correspondente
- **THEN** a resposta é `media: null` com o motivo

### Requirement: Resposta com duas chaves
O sistema MUST enviar resposta pública em `POST /api/instagram/comments/{id}/reply` somente com `IG_COMMENT_REPLY_ENABLED=true` e `commentReplyEnabled` na organização.

#### Scenario: Desligado
- **WHEN** alguma chave está desligada
- **THEN** a resposta é 403 e nada é enviado

#### Scenario: Sem confirmação
- **WHEN** falta `confirm: true`
- **THEN** a resposta é 409

#### Scenario: Texto e estado
- **WHEN** a mensagem está vazia ou passa de 1000 caracteres, ou o comentário está oculto
- **THEN** a resposta é 400 para o texto e 409 para o oculto

#### Scenario: Resposta a uma resposta
- **WHEN** o alvo é uma resposta
- **THEN** o envio vai ao comentário de primeiro nível, com autor registrado e auditoria sem o texto

### Requirement: Dados de terceiros
O sistema SHALL guardar do autor apenas o nome de usuário, o texto, datas e contadores, e apagar os comentários quando a conta é removida.

#### Scenario: Remover conta
- **WHEN** a conta do Instagram é apagada
- **THEN** seus comentários são excluídos
