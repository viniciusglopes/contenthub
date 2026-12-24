# Módulo YouTube

## Purpose
Planejamento de canais do YouTube por projeto (ficha, nicho, concorrente, identidade, palavras-chave, calendário), quadro de vídeos por etapas com geração por IA, conexão do canal real via Google OAuth, números do canal e envio retomável de vídeo sempre privado.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Canais em planejamento por projeto
O sistema SHALL listar e criar canais em planejamento apenas dentro de um projeto da própria organização (`/api/youtube/canais`), limitado a 10 canais por projeto, com as regras padrão (`DEFAULT_RULES`) gravadas na criação. Apagar canal (`DELETE /api/youtube/canais/[id]`) MUST exigir dono da organização (rota `owner`) e apaga também os vídeos do canal, soltando as thumbnails enviadas para a limpeza de órfãos.

#### Scenario: Décimo primeiro canal
- **WHEN** o projeto já tem 10 canais e o usuário cria outro
- **THEN** o sistema responde 400 "Este projeto já tem 10 canais em planejamento."

#### Scenario: Canal de outra organização
- **WHEN** o id do canal não pertence à organização da sessão
- **THEN** o sistema responde como não encontrado

### Requirement: Validação da ficha do canal
O sistema SHALL salvar a ficha em um único PUT (`/api/youtube/canais/[id]`) validando: nota do nicho entre 0 e 50, frequência inteira de 1 a 7 vídeos por semana, dias apenas entre seg..dom, até 3 tons, até 5 palavras-chave e data inicial no formato AAAA-MM-DD. Edições à mão dos textos das etapas MUST guardar o texto anterior no histórico (até 20 versões).

#### Scenario: Frequência inválida
- **WHEN** o usuário envia `perWeek` igual a 8
- **THEN** o sistema responde 400 "A frequência vai de 1 a 7 vídeos por semana."

#### Scenario: Texto de etapa editado
- **WHEN** o usuário altera o texto de identidade à mão
- **THEN** o texto anterior vai para `versions` e o novo fica com origem "manual"

### Requirement: Concorrente pela API ou à mão
O sistema SHALL buscar os 10 vídeos mais vistos do concorrente pela YouTube Data API v3 (`POST /api/youtube/canais/[id]/concorrente`) somente se houver chave do YouTube (da conta ou da casa); sem chave MUST responder 400 orientando colar a lista à mão. A lista manual aceita até 10 linhas e só aceita thumbnail de `https://i.ytimg.com/` ou arquivo de imagem da própria organização.

#### Scenario: Sem chave do YouTube
- **WHEN** não há chave do YouTube cadastrada
- **THEN** o sistema responde 400 pedindo para colar a lista dos 10 vídeos e enviar as thumbnails

### Requirement: Geração por IA das etapas do canal
O sistema SHALL gerar as etapas `nicho`, `concorrente`, `identidade`, `palavras` e `calendario` (`POST /api/youtube/canais/[id]/gerar`) usando a cadeia de provedores de texto do Estúdio, com teto mensal e confirmação de custo: acima do valor de confirmação responde 409 `needsConfirm` e só gera com `confirm: true`. Regras: nicho com ao menos 8 caracteres e no máximo 3 nichos em comparação; `concorrente` exige nome e ao menos 3 vídeos; `identidade`, `palavras` e `calendario` MUST exigir nicho escolhido. Resposta fora do formato ganha uma segunda tentativa no mesmo provedor.

#### Scenario: Quarto nicho
- **WHEN** já há 3 nichos candidatos diferentes e o usuário avalia outro
- **THEN** o sistema responde 400 "Já são 3 nichos na comparação. Tire um para avaliar outro."

#### Scenario: Custo acima do limite de confirmação
- **WHEN** a estimativa passa do valor configurado e `confirm` não é `true`
- **THEN** o sistema responde 409 com `needsConfirm`, mensagem e estimativa em USD e BRL, sem gerar

### Requirement: Calendário vira cartões sem apagar trabalho
O sistema SHALL transformar o calendário gerado em vídeos com status "ideia", apagando antes só os vídeos em "ideia" sem texto em nenhuma etapa; vídeos já trabalhados MUST ser mantidos. O total de vídeos por canal é limitado a 60.

#### Scenario: Recalcular calendário
- **WHEN** o canal tem um vídeo em "roteiro" e outros em "ideia" vazios e o calendário é gerado de novo
- **THEN** o vídeo em "roteiro" continua e os vazios são substituídos pelas novas linhas

### Requirement: Quadro de etapas do vídeo
O sistema SHALL manter cada vídeo nas situações ideia → titulos → gancho → roteiro → thumbnail → checklist → pronto, avançando automaticamente (nunca recuando) quando uma etapa ganha texto, à mão ou por IA (`POST /api/youtube/videos/[id]/gerar`). Vídeo criado à mão MUST ter ideia/título com ao menos 4 caracteres.

#### Scenario: Gerar gancho
- **WHEN** um vídeo em "titulos" tem o gancho gerado por IA
- **THEN** o texto é salvo com a versão do prompt e o status passa a "gancho"

### Requirement: Pronto só com checklist inteiro e roteiro
O sistema SHALL recusar com 409 a marcação "pronto" enquanto faltar algum dos 8 itens do checklist de monetização ou o roteiro não estiver escrito. Desmarcar um item de um vídeo "pronto" MUST devolvê-lo para "checklist".

#### Scenario: Checklist incompleto
- **WHEN** o usuário marca "pronto" com itens desmarcados
- **THEN** o sistema responde 409 "Ainda não dá para marcar Pronto. Falta: ..." listando até 3 pendências

### Requirement: Cliente OAuth do Google cadastrado pelo administrador
O sistema SHALL permitir só ao administrador da plataforma (`/api/admin/integracoes/google`, rota `admin`) salvar, testar e apagar o cliente OAuth único (serviço `google_oauth`), aceitando o JSON baixado do Google (tipo Aplicativo da Web, com a URI de retorno `APP_URL` + `/api/youtube/conexao/callback`) ou o par ID + segredo. O segredo MUST ficar criptografado e nunca volta para a tela. Trocar ou apagar o cliente MUST ser recusado (409) enquanto houver canal ligado.

#### Scenario: JSON de conta de serviço
- **WHEN** o administrador cola um JSON com `type: service_account`
- **THEN** o sistema responde 400 pedindo o ID do cliente OAuth do tipo Aplicativo da Web

#### Scenario: Apagar com canais ligados
- **WHEN** existe ao menos uma conexão e o administrador pede "apagar"
- **THEN** o sistema responde 409 pedindo para desconectar antes

#### Scenario: Teste do cadastro
- **WHEN** o administrador salva ou testa o cliente
- **THEN** o sistema troca um código falso no Google e considera o cadastro certo se a recusa for `invalid_grant`

### Requirement: Interruptor youtubeConnectEnabled por conta
O sistema SHALL liberar a conexão e o envio apenas para organizações ativas com `youtubeConnectEnabled: true` (desligado por padrão). Iniciar conexão, confirmar, criar envio e abrir nova sessão de envio MUST conferir o interruptor; desligado, responde 403 "A ligação com o YouTube ainda não está disponível nesta conta".

#### Scenario: Conta sem interruptor
- **WHEN** o dono de uma conta com o interruptor desligado clica em Conectar com Google
- **THEN** o sistema responde 403 com a mensagem de indisponível

### Requirement: Conexão do canal com Google OAuth por projeto
O sistema SHALL ligar no máximo um canal por projeto e um projeto por canal na organização. O início (`POST /api/youtube/conexao`) MUST ser feito pelo dono, exigir `aceite: true` da Política de Privacidade e Termos, e usar `state` assinado (10 min), PKCE e nonce em cookie httpOnly. A volta (`/api/youtube/conexao/callback`) é de uso único, presa a conta, usuário, sessão e navegador, e só grava a conexão depois que o dono confirma "é este canal" (`/api/youtube/conexao/confirmar`, válido por 15 min). Sem escopo de leitura, sem canal ou sem refresh token a autorização é descartada e revogada quando nada depende dela.

#### Scenario: Volta repetida
- **WHEN** o mesmo link de retorno do Google é usado duas vezes
- **THEN** a segunda volta recebe o resultado "estado" e nada é gravado

#### Scenario: Usuário que não é dono
- **WHEN** um membro sem permissão de gestão chega à volta do Google
- **THEN** o sistema redireciona com o resultado "dono"

#### Scenario: Canal já ligado a outro projeto
- **WHEN** o dono confirma um canal que já está ligado a outro projeto da organização
- **THEN** o sistema responde 409 pedindo para desconectar lá antes

### Requirement: Token renovado no servidor e conexão caída
O sistema SHALL renovar o token de acesso no servidor quando faltar menos de 5 minutos para vencer e repetir uma vez após 401. Se o Google responder `invalid_grant`, a conexão MUST virar "caida", apagando token e números na hora. A rotina horária apaga conexões caídas há mais de 7 dias, derruba as sem confirmação do Google há 29 dias e limpa números com mais de 29 dias.

#### Scenario: Autorização revogada pelo usuário no Google
- **WHEN** a renovação do token recebe `invalid_grant`
- **THEN** a conexão passa a "caida" e o usuário vê que precisa clicar em Reconectar

### Requirement: Desconectar revoga no Google
O sistema SHALL, ao desconectar (`DELETE /api/youtube/conexao`, dono), revogar o token no Google, apagar a conexão e cancelar envios em fila ou enviando. Se o Google não confirmar a revogação, MUST recusar com 502, salvo com `?so_aqui=1`. Desconectar MUST ser recusado enquanto o último pedaço de um vídeo estiver a caminho.

#### Scenario: Google fora do ar
- **WHEN** a revogação falha e `so_aqui` não foi enviado
- **THEN** o sistema responde 502 e mantém a conexão

### Requirement: Números do canal com cache de 10 minutos
O sistema SHALL atualizar os números do canal ligado (`POST /api/youtube/conexao/numeros`) só se a conexão estiver "ativa" e a última tentativa tiver mais de 10 minutos; antes disso MUST devolver os números guardados com `cached: true`. Retenção e tempo assistido (YouTube Analytics, últimos 28 dias e por vídeo) só são consultados com o escopo de relatórios; se falharem, os demais números são gravados com aviso. Em falha, nova tentativa é liberada após 1 minuto.

#### Scenario: Dois pedidos seguidos
- **WHEN** o usuário pede atualização duas vezes em menos de 10 minutos
- **THEN** só o primeiro consulta o Google e o segundo recebe os números guardados

### Requirement: Envio retomável sempre privado
O sistema SHALL enviar vídeo ao YouTube (`POST /api/youtube/envios`, dono) apenas para cartão em "pronto", com canal ativo e escopo de envio, exigindo título (até 100 caracteres, sem `<` `>`), descrição até 5.000 bytes, tags até 500 caracteres, respostas explícitas de "feito para crianças" e "conteúdo sintético", e `confirm: true` com o `channelId` do canal ligado. O `privacyStatus` MUST ser sempre `private` e `notifySubscribers=false`. Um envio ativo por cartão (índice único); reenviar exige `again` com o id do envio anterior. A fila processa um envio por vez na plataforma, em pedaços de 8 MB, retoma pela posição informada pelo YouTube, tenta até 8 vezes com espera crescente e, se a sessão sumir depois do último pedaço sem achar o vídeo no canal, para em "conferir" em vez de reenviar.

#### Scenario: Cartão fora de Pronto
- **WHEN** o dono pede envio de um vídeo em "roteiro"
- **THEN** o sistema responde 409 "Só vídeo marcado Pronto pode ser enviado."

#### Scenario: YouTube informa que não ficou privado
- **WHEN** o envio termina e o YouTube devolve privacidade diferente de `private`
- **THEN** o envio fica "enviado" com o aviso para conferir no YouTube Studio

#### Scenario: Cancelar após o último pedaço
- **WHEN** o dono tenta cancelar um envio cujo último pedaço já saiu
- **THEN** o sistema responde 409 "Este envio não dá mais para cancelar."

#### Scenario: Servidor reinicia no meio de um envio
- **WHEN** um envio ficou "enviando" com trava parada há mais de 12 minutos
- **THEN** o laço do servidor o retoma perguntando ao YouTube quanto já chegou

### Requirement: Laço do servidor nunca cria envio
O sistema SHALL, ao subir (`src/instrumentation.ts`, salvo `STUDIO_LOOP=0` ou sem `MONGODB_URI`), retomar a fila de envios a cada 15 s e rodar a rotina de autorizações de hora em hora, sem nunca criar envio por conta própria. Envio "falhou" não retomado em 7 dias MUST ser encerrado e o arquivo solto. Os endereços do Google MUST ser os oficiais, salvo fora de produção (`NODE_ENV` diferente de `production`) com `GOOGLE_FAKE_URL` no formato `http://127.0.0.1:<porta>`, que aponta para o simulador local; a IA de demonstração (`YT_DEMO_AI=1`) também fica desligada em produção.

#### Scenario: Variável do simulador em produção
- **WHEN** `GOOGLE_FAKE_URL` está definida e `NODE_ENV` é `production`
- **THEN** OAuth, Data API, upload e Analytics usam os endereços oficiais do Google

#### Scenario: Envio falhado esquecido
- **WHEN** um envio está "falhou" há mais de 7 dias sem retomada
- **THEN** a rotina libera o cartão para novo envio e solta o arquivo para a limpeza
