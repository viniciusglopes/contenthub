# Estúdio de conteúdo

## Purpose
Descreve o Estúdio do ContentHub: roteiro por IA ou à mão, carrossel, Reel montado, Reel com vídeo de IA e Reel com cenas (biblioteca própria e Pexels, motor `estudio/cenas.py` com ffmpeg), kit de marca, padrões de vídeo, fila de trabalhos com worker, prévia de slide, vozes (catálogo, prévias, edge-tts, Azure/Google com reserva no edge-tts, "usar no canal") e destino (redes).
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes principais: `src/lib/studio/{studio,jobs,cenas,cenas-spec,engine,kit,script,tts-cloud,vozes,vozes-server}.ts`, `src/app/api/estudio/*`, `src/app/api/admin/{estudio,vozes}`, `src/models/{StudioJob,BrandKit,VideoTemplate,MediaAsset}.ts`, `src/components/studio`.

## Requirements

### Requirement: Acesso por organização
O sistema SHALL exigir sessão de organização (acesso `org`) em todas as rotas `/api/estudio/*` do Estúdio, exceto o worker, e MUST filtrar trabalhos, cenas, padrões, kits e arquivos pela organização da sessão. As redes escolhidas no conteúdo (`redes`, componente `Destino.tsx`) são as áreas que decidem quais chaves de IA podem ser usadas; conteúdo sem rede conta como `sem_rede`.

#### Scenario: Trabalho de outra organização
- **WHEN** um usuário consulta `GET /api/estudio/trabalhos/<id>` de um trabalho que não é da sua organização
- **THEN** a resposta é "Trabalho" não encontrado

#### Scenario: Reel sem rede escolhida
- **WHEN** um Reel é criado sem `redes`
- **THEN** as chamadas de IA do trabalho só usam chaves liberadas para "sem rede definida"

### Requirement: Roteiro por IA com confirmação de custo
O sistema SHALL gerar roteiros (`POST /api/estudio/roteiro`, `tipo` em `temas`, `carrossel` ou `reel`) pela cadeia de IA de texto; quando o custo estimado passa do valor de confirmação, MUST responder 409 com `needsConfirm` e só gerar com `confirm: true`. Sem chave de texto responde 400 indicando onde cadastrar, e o roteiro à mão continua funcionando.

#### Scenario: Tipo inválido
- **WHEN** o corpo traz `tipo` fora de `temas|carrossel|reel`
- **THEN** a resposta é 400 "Diga o que gerar."

#### Scenario: Tema curto
- **WHEN** o `tipo` não é `temas` e o tema tem menos de 4 caracteres
- **THEN** a resposta é 400 "Diga o tema do post."

#### Scenario: Roteiro fora das regras
- **WHEN** o roteiro não passa na conferência de schema e regras do setor
- **THEN** a resposta é 422 "O roteiro precisa de ajuste: ..." com até 6 problemas

### Requirement: Carrossel sem IA e salvo como rascunho
O sistema SHALL, em `POST /api/estudio/carrossel` com `acao` "gerar", conferir o roteiro e desenhar os slides pelo motor Python (`estudio/render.py`, processo filho que recebe um JSON pela entrada padrão, sem texto do usuário em argumento), sem chamar IA; com `acao` "salvar" MUST criar o post em RASCUNHO com as mídias na ordem e as redes escolhidas, recusando quando o número de mídias difere do número de slides.

#### Scenario: Slides mudaram antes de salvar
- **WHEN** `assets` tem quantidade diferente dos slides do roteiro
- **THEN** a resposta é 409 "Gere a arte de novo antes de salvar: os slides mudaram."

### Requirement: Prévia de slide sem gravar nada
O sistema SHALL devolver em `POST /api/estudio/previa` um PNG de UM slide com o kit da tela (ainda não salvo) e o modelo visual (padrão `editorial`), com `Cache-Control: no-store` e sem guardar arquivo; o slide enviado pelo usuário MUST passar pela mesma conferência do roteiro (limites e termos vetados do setor).

#### Scenario: Slide do usuário com problema
- **WHEN** o slide enviado viola uma regra do roteiro
- **THEN** a resposta é erro de roteiro só com os problemas daquele slide

### Requirement: Kit de marca e arquivos do Estúdio
O sistema SHALL manter um kit de marca por projeto (`BrandKit`, `GET/PUT /api/estudio/kit`), devolvendo um kit em branco com o nome do projeto quando não há kit salvo; o envio de logo ou trilha (`POST /api/estudio/arquivo?tipo=logo|trilha`) MUST limitar o arquivo a 8 MB, conferir o tipo pelo conteúdo (sharp/ffprobe) e respeitar a cota de armazenamento da organização.

#### Scenario: Arquivo grande demais
- **WHEN** o arquivo enviado tem mais de 8 MB
- **THEN** a resposta é 413 "O arquivo é grande demais (limite de 8 MB)."

#### Scenario: Trilha inválida
- **WHEN** a trilha não é MP3 nem M4A
- **THEN** a resposta é 415 "A trilha precisa ser MP3 ou M4A."; áudio com vídeo, abaixo de 1 s ou acima de 10 minutos é recusado com 400

#### Scenario: Troca de logo
- **WHEN** um novo logo é enviado para um projeto que já tinha logo
- **THEN** o logo é convertido em PNG de até 900x450, gravado no kit e o logo anterior é apagado

### Requirement: Reel montado e Reel com vídeo de IA com estimativa antes
O sistema SHALL calcular o custo estimado antes de criar um trabalho `reel_montado` ou `reel_ia` (`POST /api/estudio/trabalhos`), barrar pelo teto mensal e pelos limites por IA e por área (`checkBudget` + `assertPlanFits`), e MUST exigir confirmação explícita (`confirm: true`) sempre para `reel_ia` e para os demais quando a estimativa passa do valor de confirmação; com estimativa maior que zero, a conferência final e a criação acontecem dentro da trava de limites.

#### Scenario: Reel com vídeo de IA sem confirmar
- **WHEN** o pedido de `reel_ia` vem sem `confirm: true`
- **THEN** a resposta traz `needsConfirm: true` e a estimativa, e nenhum trabalho é criado

#### Scenario: Simulação
- **WHEN** o pedido traz `simular: true`
- **THEN** a resposta traz a estimativa sem criar trabalho

#### Scenario: Cena sem descrição do visual
- **WHEN** um `reel_ia` tem cena sem `prompt_visual`
- **THEN** a resposta é 400 "No Reel com vídeo de IA cada cena precisa da descrição do visual."

### Requirement: Imagem e vídeo de IA desligados por setor
O sistema SHALL bloquear imagem e vídeo gerados por IA nos setores cujo `aiImagesAllowed` é falso, a menos que o administrador tenha ligado `studio.aiVisuals` para a organização.

#### Scenario: Setor sensível sem liberação
- **WHEN** o kit é de um setor sem `aiImagesAllowed` e a conta não tem `studio.aiVisuals`
- **THEN** o pedido com visual de IA é recusado explicando o risco de o rosto/sorriso gerado parecer resultado de tratamento

### Requirement: Reel com cenas sem IA paga
O sistema SHALL criar trabalhos `reel_cenas` com estimativa zero e até 2 tentativas, usando cenas da biblioteca, o padrão de vídeo e o motor `estudio/cenas.py`; o kit de marca MUST ter nome e deve haver cena ativa nas categorias escolhidas. `simular: true` devolve duração e tempo previstos sem criar trabalho.

#### Scenario: Kit sem nome
- **WHEN** o kit do projeto não tem nome
- **THEN** a resposta é 400 "Preencha o nome no Kit de marca antes de gerar."

#### Scenario: Sem chave de texto no modo tema
- **WHEN** `POST /api/estudio/cenas/roteiro` vem com `modo: "tema"` e não há chave de texto
- **THEN** a resposta é 400 orientando escrever à mão ou usar o pedido livre; no `modo: "prompt"` sem IA, o texto vira o roteiro (uma frase por cena, mínimo duas frases)

### Requirement: Biblioteca de cenas com licença obrigatória
O sistema SHALL aceitar clipes próprios (`POST /api/estudio/cenas`) só em MP4/MOV de até 300 MB, com categoria e licença obrigatórias, fonte `https://` obrigatória (salvo gravação própria, que exige autor), e MUST converter para 1080x1920 sem áudio com duração de 3 a 20 s; textos com `< > { } \` são recusados.

#### Scenario: Clipe sem licença
- **WHEN** o envio não informa `licenca`
- **THEN** a resposta é 400 "Diga a licença da cena. Sem licença o clipe não entra na biblioteca."

#### Scenario: Envio incompleto
- **WHEN** os bytes recebidos diferem do `content-length` declarado
- **THEN** a resposta é 400 "O envio chegou incompleto..."

### Requirement: Pexels só com chave da casa
O sistema SHALL buscar e importar vídeos do Pexels apenas com a chave da casa do serviço `pexels`; sem ela, a busca MUST responder `enabled: false` e a importação 400. A importação aceita só arquivos `https` de `pexels.com`, recusa vídeo já importado (409) e grava licença e origem.

#### Scenario: Chave do Pexels recusada
- **WHEN** o Pexels responde 401/403
- **THEN** a resposta é 502 "O Pexels recusou a chave da plataforma. Avise o administrador."

#### Scenario: Limite de buscas
- **WHEN** o Pexels responde 429
- **THEN** a resposta é 429 "Limite de buscas do Pexels atingido por agora..."

### Requirement: Padrões de vídeo por projeto
O sistema SHALL manter padrões de vídeo (`VideoTemplate`) por projeto com nome único no projeto (mínimo 2 caracteres, sem `< > { } \`) e configurações sempre validadas (`validateSettings`); ao apagar o padrão principal, MUST promover o mais antigo restante a principal.

#### Scenario: Nome repetido
- **WHEN** se cria ou renomeia um padrão com nome já usado no projeto
- **THEN** a resposta é 409 "Já existe um padrão com esse nome neste projeto."

### Requirement: Fila de trabalhos persistente com limites
O sistema SHALL processar trabalhos (`StudioJob`, estados `queued`, `running`, `waiting`, `done`, `failed`, `canceled`) por trava atômica no banco, renovada durante a execução, retomando trabalhos com trava parada há mais de 90 s; MUST respeitar `maxJobsGlobal` (padrão 2), `maxJobsPerOrg` (padrão 1) e `jobMaxMinutes` (padrão 30), e o laço interno confere a fila a cada 10 s. A rota `POST /api/estudio/worker` só aceita `Authorization: Bearer` com `CRON_TOKEN`.

#### Scenario: Falha passageira
- **WHEN** um trabalho falha por erro não permanente e ainda tem tentativas
- **THEN** volta para `queued` com espera de 5 s vezes o número de tentativas, mantendo o que já foi pago

#### Scenario: Passou do tempo máximo
- **WHEN** o trabalho passa de `deadlineAt`
- **THEN** é encerrado como `failed` com "O trabalho passou do tempo máximo e foi encerrado..."

#### Scenario: Vídeo de IA assíncrono
- **WHEN** o provedor de vídeo ainda não entregou todas as cenas
- **THEN** o trabalho fica `waiting` e volta à fila para consultar de novo

#### Scenario: Cancelar trabalho já terminado
- **WHEN** chamam `DELETE /api/estudio/trabalhos/<id>` de trabalho fora de `queued|running|waiting`
- **THEN** a resposta é 409 "Esse trabalho já terminou."; o que já foi gasto com IA não volta

### Requirement: Resultado vira rascunho, nunca publicação
O sistema SHALL guardar o MP4 final como mídia da organização e criar um post em RASCUNHO com legenda, hashtags e conteúdo das cenas; MUST NOT publicar nada sem aprovação, e se a criação do rascunho falhar a mídia é removida.

#### Scenario: Reel pronto
- **WHEN** o trabalho termina
- **THEN** o estado vira `done` com o passo "Pronto: o Reel está nos rascunhos" e o id do post

### Requirement: Narração com voz da nuvem e reserva no edge-tts
O sistema SHALL narrar o Reel com cenas pela voz da nuvem (Azure ou Google) quando o padrão tem voz da nuvem e há chave utilizável (própria, ou da casa só com `studio.houseVoice`); sem chave ou com a cota grátis do mês esgotada, MUST usar a voz edge-tts equivalente (mesmo idioma e gênero, `edgeFallback`) e registrar o motivo. Se a chave da voz do padrão não estiver liberada para as redes do conteúdo, o trabalho MUST parar com aviso em vez de trocar a voz escondido.

#### Scenario: Cota grátis esgotada
- **WHEN** a cota da voz da nuvem do mês está esgotada
- **THEN** a narração sai no edge-tts e a nota do rascunho informa o motivo

#### Scenario: edge-tts não respondeu
- **WHEN** a narração pelo edge-tts falha
- **THEN** o trabalho falha com "A narração não foi gerada: o serviço de voz da Microsoft (edge-tts) não respondeu..."

### Requirement: Vozes, prévias e "usar no canal"
O sistema SHALL informar em `GET /api/estudio/vozes`, por provedor (Azure e Google), se há chave, se é da casa, a região e a cota do mês; as prévias (`GET /api/estudio/vozes/previa/<slug>`) são arquivos já gerados, servidos sem chamar o provedor, e o nome MUST estar no catálogo. "Usar no canal" (`POST /api/estudio/vozes/usar`) grava a voz no padrão escolhido, ou no principal, ou cria "Padrão do canal" como principal.

#### Scenario: Prévia inexistente
- **WHEN** o slug não está no catálogo ou o arquivo não existe
- **THEN** a resposta é 404 "Prévia não encontrada."

#### Scenario: Regerar prévias sem chave da casa
- **WHEN** um administrador chama `POST /api/admin/vozes` (só acesso `admin`; provedor `azure` ou `google`; até 200 ids; auditoria `estudio.vozes_previas`) e não há chave da casa ativa do provedor liberada para `sem_rede`
- **THEN** a resposta é 400 pedindo para cadastrar (ou liberar) a chave da casa antes de gerar as prévias
