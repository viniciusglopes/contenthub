# Publicação agendada no Instagram

## Purpose
Descreve como os posts aprovados saem sozinhos no Instagram: as duas chaves de liga/desliga, o agendador chamado por cron (`publish-due`), o "publicar agora", o ensaio (dry run), a trava contra publicação dupla, a retomada após queda, o limite de publicações, as novas tentativas, a falha e o "perdeu o horário". Código principal: `src/lib/instagram/scheduler.ts`, `src/lib/instagram/publish.ts`, `src/lib/workflow.ts`, rotas `src/app/api/instagram/publish` e `src/app/api/instagram/publish-due`, e a seção "Publicar sozinho" do README. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Duas chaves de publicação
O sistema SHALL publicar automaticamente somente quando a variável de ambiente `IG_PUBLISH_ENABLED` for exatamente `true` E a organização tiver `publishEnabled` ligado (Admin > Clientes); com qualquer uma desligada, posts MUST poder ser criados, aprovados e agendados, mas nada é publicado.

#### Scenario: Chave da organização desligada
- **WHEN** a chave geral está ligada e a da organização não
- **THEN** a tela recebe a mensagem "Publicação automática desligada para esta conta..." e o agendador pula essa organização

#### Scenario: Chave geral desligada
- **WHEN** `IG_PUBLISH_ENABLED` não é `true` e o agendador roda
- **THEN** responde `{ enabled: false }` com "Publicação automática desligada (IG_PUBLISH_ENABLED). Nada foi publicado." sem tocar em nenhum post

### Requirement: Agendador protegido por token de cron
O sistema SHALL expor o agendador em `POST /api/instagram/publish-due`, aceitando só `Authorization: Bearer` com o valor de `CRON_TOKEN` (login de usuário não entra), e MUST percorrer as organizações ativas com a publicação ligada, devolvendo o relatório de publicados, com falha, que perderam o horário e aguardando.

#### Scenario: Rodada do cron
- **WHEN** o cron chama a rota com o token correto
- **THEN** o sistema processa até 10 posts vencidos por organização e responde `ok: true` se nenhum falhou

### Requirement: Quais posts estão vencidos
O sistema SHALL considerar vencido o post em `scheduled`, com `approval.at` preenchido, `publishAt` até agora e sem `publish.nextAttemptAt` no futuro, e MUST retomar também posts em `publishing` cuja trava esteja parada há mais de 10 minutos.

#### Scenario: Post sem registro de aprovação
- **WHEN** um post está `scheduled` mas sem `approval.at`
- **THEN** o agendador não o publica

### Requirement: Nunca publicar duas vezes
O sistema SHALL tomar cada post com uma troca atômica de `scheduled` para `publishing` com uma trava própria, e MUST exigir essa mesma trava em toda gravação seguinte; se outro processo tomou a trava, o processo atual para sem publicar.

#### Scenario: Duas rodadas ao mesmo tempo
- **WHEN** duas rodadas tentam pegar o mesmo post
- **THEN** só uma consegue a trava; a outra não processa o post (ou registra "Outro processo assumiu este post.")

### Requirement: Publicação passo a passo com retomada
O sistema SHALL criar o container (imagem, reel ou, no carrossel, um por item e depois o do conjunto), gravar o id do container antes do passo seguinte, esperar o container ficar `FINISHED` e gravar o horário da chamada de publicação antes de publicar; ao retomar um post com container existente, MUST perguntar ao Instagram o estado em vez de criar outro.

#### Scenario: Queda depois da publicação
- **WHEN** o container de um post retomado está `PUBLISHED`
- **THEN** o sistema procura entre as mídias recentes da conta uma com a mesma legenda e marca o post como publicado; se não encontrar, marca falha com `publish.uncertain = true` pedindo conferência no perfil

#### Scenario: Reel ainda processando
- **WHEN** o container não fica pronto nas consultas da rodada
- **THEN** o post volta para `scheduled` com nova tentativa em 1 minuto; passando de 30 minutos de processamento, falha

#### Scenario: Container vencido
- **WHEN** o container está `EXPIRED`
- **THEN** o sistema descarta o container e prepara a mídia de novo

### Requirement: Publicado
O sistema SHALL, ao publicar, gravar o status `posted`, o id da mídia em `externalIds.instagram`, o link em `externalIds.instagramPermalink` quando disponível e `publish.publishedAt`, com entrada "publicado" no histórico e `post.publicado` no `AuditLog`.

#### Scenario: Publicação bem-sucedida
- **WHEN** a Meta devolve o id da mídia publicada
- **THEN** o post fica `posted` e a trava é liberada; falha ao buscar o link não impede a marcação

### Requirement: Limite de publicações em 24 horas
O sistema SHALL ler o limite de publicações da conta na própria API antes de criar o container e MUST, com o limite atingido, reagendar a tentativa para 30 minutos depois, ou marcar "perdeu o horário" se já passou da tolerância.

#### Scenario: Limite atingido
- **WHEN** a conta já usou todas as publicações das últimas 24 horas
- **THEN** o post volta para `scheduled` com `publish.waitNote` dizendo o horário da próxima tentativa

### Requirement: Perdeu o horário
O sistema MUST NOT publicar sozinho um post quando já passaram mais de `IG_PUBLISH_TOLERANCE_MIN` minutos (padrão 60) de `publish.dueAt`; nesse caso SHALL marcar o post como `missed`, com a mensagem pedindo para publicar agora ou marcar outro horário, e registrar `post.perdeu_horario` no `AuditLog`.

#### Scenario: Servidor fora do ar no horário
- **WHEN** o agendador pega um post cujo horário passou há mais que a tolerância
- **THEN** o post vai para `missed` sem chamada de publicação

### Requirement: Erros da Meta, novas tentativas e falha
O sistema SHALL traduzir os subcódigos de erro de publicação da Meta para mensagens em português e MUST falhar na hora nos erros permanentes, esperar 1 minuto quando a mídia ainda está sendo preparada e fazer no máximo 2 novas tentativas (2 e 10 minutos depois) nos erros temporários, internos ou de rede; esgotadas as tentativas, o post vai para `failed`.

#### Scenario: Erro permanente
- **WHEN** a Meta recusa a proporção da imagem (subcódigo 2207009)
- **THEN** o post vai para `failed` com a mensagem traduzida e o código, e o `AuditLog` recebe `post.falhou`

#### Scenario: Tentativas esgotadas após chamada de publicação
- **WHEN** um erro temporário persiste depois de a chamada de publicar ter sido feita
- **THEN** o post vai para `failed` com `publish.uncertain = true` e a orientação de conferir no Instagram

#### Scenario: Retomadas demais
- **WHEN** o post já foi retomado mais de 3 vezes após queda
- **THEN** o sistema marca falha pedindo conferência no Instagram

### Requirement: Validação do plano de publicação
O sistema SHALL recusar a publicação de post que não esteja marcado para o Instagram, que já tenha `externalIds.instagram`, sem mídia em https, com legenda acima de 2.200 caracteres ou 30 hashtags, ou em formato diferente de post, carrossel (2 a 10 mídias) e reel; as hashtags do post que não estão na legenda MUST ser acrescentadas ao final da legenda.

#### Scenario: Formato story
- **WHEN** um post `story` chega ao publicador
- **THEN** a publicação falha com "O formato "story" ainda não é publicado pelo ContentHub (só post, carrossel e reel)."

### Requirement: Tentar de novo
O sistema SHALL permitir ao dono mandar publicar de novo (`retry`) um post `failed` ou `missed` que tenha aprovação registrada, após nova conferência (sem exigir data futura), voltando-o para `scheduled` com vencimento imediato; quando a publicação está incerta, MUST exigir confirmação explícita (`confirm: true`).

#### Scenario: Publicação incerta sem confirmação
- **WHEN** o dono envia `retry` para um post com `publish.uncertain` sem `confirm`
- **THEN** o sistema responde 409 pedindo para conferir no perfil antes

### Requirement: Publicar agora e ensaio
O sistema SHALL oferecer em `POST /api/instagram/publish` o ensaio (`dryRun: true`), que devolve o plano, a conferência e o estado das chaves sem publicar, e o "publicar agora", que MUST exigir dono, as duas chaves ligadas e post `scheduled` com aprovação registrada, passando pelo mesmo agendador e pela mesma trava.

#### Scenario: Ensaio
- **WHEN** qualquer usuário da organização envia `{ postId, dryRun: true }`
- **THEN** recebe o plano ou os erros e nada é enviado à Meta pelo publicador

#### Scenario: Publicar agora com chave desligada
- **WHEN** o dono pede publicar agora com alguma chave desligada
- **THEN** o sistema responde 403 com a mensagem da chave e "Nada foi publicado."

#### Scenario: Post já em outra rodada
- **WHEN** o post é tomado por outra rodada no mesmo instante
- **THEN** o sistema responde 409 "Esse post já está sendo publicado por outra rodada."
