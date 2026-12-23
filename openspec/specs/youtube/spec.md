# YouTube

## Purpose
Planeja canais e vídeos do YouTube por projeto, com etapas geradas por IA (nicho, concorrente, identidade, palavras-chave, calendário, títulos, gancho, roteiro e thumbnail) e checklist de monetização. Liga um canal real a cada projeto pelo Google OAuth, mostra os números do canal e envia vídeos prontos em envio retomável, sempre como privado. A conexão só existe para clientes com a chave `youtubeConnectEnabled` ligada pelo administrador e com o cliente OAuth do Google cadastrado.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Canais em planejamento por projeto
O sistema SHALL listar e criar canais em planejamento por projeto (`GET/POST /api/youtube/canais`), com no máximo 10 canais por projeto, e permitir editar a ficha a qualquer membro e apagar o canal só ao dono.

#### Scenario: Limite de canais
- **WHEN** o projeto já tem 10 canais e alguém cria outro
- **THEN** o sistema responde 400 "Este projeto já tem 10 canais em planejamento."

#### Scenario: Apagar canal
- **WHEN** o dono apaga um canal (`DELETE /api/youtube/canais/[id]`)
- **THEN** os vídeos do canal são apagados e as thumbnails do concorrente deixam de ser mantidas, sendo removidas pela limpeza de órfãos em 24 h

### Requirement: Validação da ficha do canal
O sistema MUST validar a ficha: nota do nicho de 0 a 50 e frequência de 1 a 7 vídeos por semana.

#### Scenario: Nota fora da faixa
- **WHEN** a nota do nicho enviada é maior que 50
- **THEN** o sistema responde 400 "A nota do nicho vai de 0 a 50."

#### Scenario: Frequência inválida
- **WHEN** a frequência é 0 ou maior que 7
- **THEN** o sistema responde 400 "A frequência vai de 1 a 7 vídeos por semana."

### Requirement: Etapas do canal geradas por IA
O sistema SHALL gerar as etapas do canal em `POST /api/youtube/canais/[id]/gerar` com `etapa` em nicho, concorrente, identidade, palavras ou calendario, usando a cadeia de texto do Hub de IA com área `youtube`, e MUST exigir a ordem das etapas.

#### Scenario: Nicho curto demais
- **WHEN** a etapa nicho chega com o nicho com menos de 8 caracteres
- **THEN** o sistema responde 400 pedindo assunto e público

#### Scenario: Mais de três nichos
- **WHEN** já há 3 nichos na comparação
- **THEN** o sistema responde 400 "Já são 3 nichos na comparação. Tire um para avaliar outro."

#### Scenario: Concorrente sem vídeos
- **WHEN** a etapa concorrente é pedida sem nome do concorrente ou com menos de 3 vídeos
- **THEN** o sistema responde 400 pedindo os vídeos mais vistos do concorrente

#### Scenario: Etapa sem nicho
- **WHEN** identidade, palavras ou calendário são pedidos sem nicho escolhido
- **THEN** o sistema responde 400 "Escolha o nicho primeiro (passo 1)."

#### Scenario: Etapa desconhecida
- **WHEN** `etapa` não é reconhecida
- **THEN** o sistema responde 400 "Etapa desconhecida."

### Requirement: Confirmação de custo e segunda chance
O sistema MUST estimar o custo antes de gerar e, acima do valor de confirmação, responder 409 com `needsConfirm`, `message`, `estimateUsd` e `estimateBrl`, gerando só com `confirm: true`; se a resposta da IA vier fora do formato, SHALL repetir uma vez no mesmo provedor dizendo o que faltou, desde que a nova reserva caiba no limite.

#### Scenario: Geração cara
- **WHEN** a estimativa passa do valor de confirmação e o pedido veio sem `confirm`
- **THEN** a rota responde 409 com o pedido de confirmação e nada é gerado

#### Scenario: Mesmo pedido usado pelo Radar
- **WHEN** o Radar de Virais gera a hipótese ou o roteiro de um vídeo
- **THEN** usa este mesmo pedido de texto (`ask`), com confirmação de custo e segunda chance, mas escolhendo o provedor pela área da rede do vídeo em vez da área `youtube` (acrescentado em 21/12/2026 a partir do commit db1f39e)

#### Scenario: Provedor registrado
- **WHEN** a geração dá certo
- **THEN** a resposta informa o provedor e modelo usados, com "(chave da casa)" quando for o caso

### Requirement: Vídeos do calendário e etapas do vídeo
O sistema SHALL manter vídeos por canal (no máximo 60), criar à mão com título provisório de ao menos 4 caracteres e dia de 1 a 30, e gerar por IA as etapas titulos, gancho, roteiro e thumbnail em `POST /api/youtube/videos/[id]/gerar`, guardando até 20 versões de cada texto.

#### Scenario: Limite de vídeos
- **WHEN** o canal já tem 60 vídeos e alguém cria outro
- **THEN** o sistema responde 400 "Este canal já tem 60 vídeos."

#### Scenario: Calendário gerado de novo
- **WHEN** o calendário é gerado de novo
- **THEN** só são substituídos os vídeos em "ideia" sem nenhum texto de etapa; os trabalhados ficam

### Requirement: Situação e checklist de monetização
O sistema MUST seguir as situações ideia, titulos, gancho, roteiro, thumbnail, checklist e pronto, e só aceitar "pronto" com os 8 itens do checklist de monetização marcados e o roteiro escrito.

#### Scenario: Pronto incompleto
- **WHEN** alguém marca "pronto" com item faltando
- **THEN** o sistema responde 409 "Ainda não dá para marcar Pronto. Falta: ..."

#### Scenario: Desmarcar item
- **WHEN** um item do checklist é desmarcado num vídeo pronto
- **THEN** o vídeo volta para "checklist"

### Requirement: Vídeos do concorrente pela API
O sistema SHALL buscar os 10 vídeos mais vistos do concorrente pela YouTube Data API v3 (`POST /api/youtube/canais/[id]/concorrente`, com @canal, link ou id) usando a chave do serviço youtube da conta.

#### Scenario: Sem chave do YouTube
- **WHEN** a conta não tem chave do serviço youtube
- **THEN** o sistema responde 400 orientando a colar a lista dos 10 vídeos à mão

### Requirement: Chave por cliente para conectar
O sistema MUST permitir conectar canal e enviar vídeo só quando a organização está ativa e com `youtubeConnectEnabled` ligado (Admin › Clientes, auditado como `cliente.youtube_google_ligado`/`desligado`) e há cliente OAuth do Google cadastrado e `APP_URL` definido.

#### Scenario: Chave desligada
- **WHEN** um cliente sem `youtubeConnectEnabled` tenta conectar
- **THEN** o sistema responde 403 "A ligação com o YouTube ainda não está disponível nesta conta. Fale com o suporte do ContentHub."

#### Scenario: Estado da conexão
- **WHEN** um membro chama `GET /api/youtube/conexao?project=`
- **THEN** recebe `available`, a conexão pública (sem tokens) e a autorização esperando confirmação, se houver

### Requirement: Cadastro do cliente OAuth do Google
O sistema SHALL permitir só ao administrador salvar (JSON baixado ou ID e segredo), testar e apagar o cliente OAuth em `PUT /api/admin/integracoes/google`, guardando o segredo sem nunca devolvê-lo, e MUST validar que é cliente do tipo Aplicativo da Web com a URI de retorno `<APP_URL>/api/youtube/conexao/callback`.

#### Scenario: Arquivo de conta de serviço
- **WHEN** o administrador cola o JSON de uma conta de serviço
- **THEN** o sistema responde 400 pedindo o ID do cliente OAuth do tipo Aplicativo da Web

#### Scenario: Falta a URI de retorno
- **WHEN** o JSON não lista a URI de retorno do sistema
- **THEN** o sistema responde 400 dizendo qual URI acrescentar

#### Scenario: Apagar com canais ligados
- **WHEN** o administrador tenta apagar ou trocar o cliente com canais ligados a ele
- **THEN** o sistema responde 409 pedindo para desconectar antes

### Requirement: Conectar com Google
O sistema MUST iniciar a conexão só pelo dono, com aceite explícito da Política de Privacidade e dos Termos do YouTube (`aceite: true`), usando `state` assinado de uso único preso a conta, projeto, usuário e sessão, nonce em cookie httpOnly (`ch_yt_oauth`, 10 minutos), PKCE S256, acesso offline e os escopos de leitura do canal, relatórios (yt-analytics) e envio.

#### Scenario: Sem aceite
- **WHEN** o dono pede a conexão sem `aceite: true`
- **THEN** o sistema responde 400 pedindo que leia e aceite a Política de Privacidade e os Termos do YouTube

#### Scenario: Volta com estado inválido
- **WHEN** a volta do Google traz `state` vencido, já usado, de outro usuário, sessão ou navegador
- **THEN** o usuário é redirecionado para `/?view=youtube&aba=conexao` com `yt=estado`, e no link vai só o código do resultado

#### Scenario: Membro na volta
- **WHEN** quem volta do Google não é dono
- **THEN** o resultado é `dono` e nada é ligado

#### Scenario: Faltou permissão de leitura ou sem canal
- **WHEN** a pessoa não marcou a permissão de ver o canal ou a conta não tem canal
- **THEN** o resultado é `permissao` ou `sem_canal` e a autorização é revogada no Google se nenhuma conexão depende dela

### Requirement: Confirmar o canal antes de gravar
O sistema MUST guardar a autorização como pendente por até 15 minutos e só gravar a conexão quando o dono confirma "é este canal" (`POST /api/youtube/conexao/confirmar` com `aceitar: true`); recusar revoga e descarta. Cada projeto liga um só canal e cada canal um só projeto da conta.

#### Scenario: Projeto já ligado a outro canal
- **WHEN** o projeto já está ligado a um canal diferente
- **THEN** o sistema responde 409 pedindo para desconectar esse canal antes

#### Scenario: Autorização vencida
- **WHEN** a confirmação chega depois de 15 minutos
- **THEN** o sistema responde 404 "Autorização não encontrada. Ela vale 15 minutos..."

### Requirement: Token e queda da conexão
O sistema SHALL renovar o token de acesso no servidor (com 5 minutos de folga), repetir uma vez após 401, e MUST marcar a conexão como "caida" quando o Google responde `invalid_grant`, apagando tokens e números na hora e mantendo nome e @ por até 7 dias.

#### Scenario: Conexão revogada
- **WHEN** a renovação do token recebe `invalid_grant`
- **THEN** a conexão vira "caida" e o sistema responde 409 pedindo ao dono que clique em Reconectar

### Requirement: Números do canal
O sistema SHALL atualizar os números do canal ligado em `POST /api/youtube/conexao/numeros` (inscritos, visualizações, vídeos, até 25 vídeos recentes e relatórios do período quando há o escopo de relatórios), devolvendo os guardados quando a última leitura tem menos de 10 minutos.

#### Scenario: Google devolve outro canal
- **WHEN** a leitura retorna canal diferente do ligado
- **THEN** o sistema responde 409 "O Google devolveu outro canal. Desconecte e ligue o canal certo."

#### Scenario: Conexão caída
- **WHEN** a conexão não está ativa
- **THEN** o sistema responde 409 com a mensagem de reconectar

### Requirement: Rotina de manutenção da conexão
O sistema SHALL, de hora em hora, apagar autorizações pendentes vencidas, esquecer conexões caídas há mais de 7 dias, marcar como caída a conexão sem confirmação do Google há 29 dias, reconfirmar diariamente cada autorização ativa e apagar números e nome do canal com mais de 29 dias.

#### Scenario: Números velhos
- **WHEN** os números guardados têm mais de 29 dias
- **THEN** números, título, @ e foto do canal são apagados

### Requirement: Desconectar
O sistema SHALL permitir ao dono desconectar (`DELETE /api/youtube/conexao?project=`), revogando no Google e apagando token, canal e números; envios em fila ou enviando são cancelados e dos envios fica só o que a pessoa escreveu.

#### Scenario: Google não confirma a revogação
- **WHEN** a revogação falha e não foi pedido `so_aqui=1`
- **THEN** o sistema responde 502 e não apaga; com `so_aqui=1` apaga daqui mesmo assim

#### Scenario: Último pedaço a caminho
- **WHEN** um vídeo está enviando o último pedaço
- **THEN** o sistema responde 409 "Um vídeo está terminando de subir. Espere um minuto e desconecte."

### Requirement: Envio sempre privado
O sistema MUST enviar ao YouTube só pelo dono (`POST /api/youtube/envios`), só vídeo com situação "pronto", com canal ativo e escopo de envio, e SHALL fixar `privacyStatus: "private"` no envio, com `selfDeclaredMadeForKids` e `containsSyntheticMedia` respondidos pela pessoa e confirmação explícita do canal (`confirm: true` e `channelId` igual ao ligado).

#### Scenario: Vídeo não pronto
- **WHEN** o cartão não está em "pronto"
- **THEN** o sistema responde 409 "Só vídeo marcado Pronto pode ser enviado. Complete o checklist primeiro."

#### Scenario: Limites do YouTube
- **WHEN** o título passa de 100 caracteres, a descrição de 5.000 bytes, as tags de 500 caracteres, ou há `<`/`>`
- **THEN** o sistema responde 400 apontando o campo

#### Scenario: Sem confirmação
- **WHEN** falta `confirm: true` ou o `channelId` não é o do canal ligado
- **THEN** o sistema responde 400 "Confirme o canal e o envio como privado."

#### Scenario: YouTube informa que não ficou privado
- **WHEN** o envio termina e o YouTube informa privacidade diferente de "private"
- **THEN** o envio fica registrado com aviso de ATENÇÃO para conferir

#### Scenario: Envio duplicado
- **WHEN** o cartão já tem envio em andamento ou concluído e não veio `again` com o id dele
- **THEN** o sistema responde 409 sem criar outro envio

### Requirement: Envio retomável em fila
O sistema SHALL enviar em pedaços de 8 MB (arquivo de até 1 GB) por uma fila processada pelo servidor a cada 15 segundos, um envio por vez, com até 8 tentativas e espera crescente de até 15 minutos em falha de rede; o dono pode retomar (`acao: "continuar"`, só envio em "falhou" e cartão ainda pronto) ou cancelar (`acao: "cancelar"`, só antes do último pedaço) em `PUT /api/youtube/envios/[id]`.

#### Scenario: Cancelar tarde demais
- **WHEN** o dono cancela depois do último pedaço ter saído
- **THEN** o sistema responde 409 "Este envio não dá mais para cancelar."

#### Scenario: Falha não retomada
- **WHEN** um envio fica em "falhou" por 7 dias sem ser retomado
- **THEN** a rotina o encerra e solta o arquivo da biblioteca
