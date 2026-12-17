# Estúdio de criação

## Purpose
Cria peças a partir do kit de marca do projeto: roteiro por IA ou à mão, carrossel desenhado pelo gerador Python (`estudio/render.py`), Reel (montado, com IA ou com cenas da biblioteca e do Pexels), padrões de vídeo, vozes (edge-tts grátis, Azure e Google na nuvem) e prévia. Reels rodam numa fila persistente de trabalhos com worker interno e rota de cron. Tudo termina como rascunho de post, nunca publicado direto. Chaves, limites e custo de IA seguem a capacidade Hub de IA.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Kit de marca por projeto
O sistema SHALL manter um kit de marca por projeto (`GET/PUT /api/estudio/kit?project=`), devolvendo um kit em branco com o nome do projeto quando não há kit salvo, e MUST exigir o nome que assina as peças, @ do Instagram válido e textos sem os símbolos `< > { } \`.

#### Scenario: Kit sem nome
- **WHEN** o kit é salvo sem nome
- **THEN** o sistema responde 400 "Diga o nome que assina as peças."

#### Scenario: Gerar sem nome e @
- **WHEN** alguém gera arte com o kit sem nome ou sem @
- **THEN** o sistema responde 400 pedindo para preencher o Kit de marca antes de gerar

### Requirement: Logo e trilha
O sistema SHALL receber o logo do kit (`?tipo=logo&project=`) e a trilha de um Reel (`?tipo=trilha`) em `POST /api/estudio/arquivo`, com até 8 MB, conferindo o tipo pelo conteúdo e não pela extensão, e permitir apagar só o que é da organização.

#### Scenario: Arquivo grande
- **WHEN** o arquivo passa de 8 MB
- **THEN** o sistema responde 413 "O arquivo é grande demais (limite de 8 MB)."

#### Scenario: Trilha em formato errado
- **WHEN** a trilha não é MP3 nem M4A
- **THEN** o sistema responde 415 "A trilha precisa ser MP3 ou M4A."

### Requirement: Roteiro conferido por schema e regras do setor
O sistema MUST conferir todo roteiro, vindo da IA ou da mão do usuário, pelo mesmo schema e regras: carrossel de 3 a 10 slides nos modelos editorial, pergunta_resposta ou lista_numerada; Reel de 2 a 8 cenas; limites de tamanho (título 110, texto 330, narração 220, legenda de 80 a 1.800 caracteres); sem travessão; e sem termos vetados pelo setor (Geral ou Odontologia com regras do CFO).

#### Scenario: Roteiro fora das regras
- **WHEN** um roteiro viola o schema ou as regras
- **THEN** o sistema responde 422 "O roteiro precisa de ajuste: ..." com até 6 problemas

### Requirement: Roteiro por IA
O sistema SHALL gerar temas, roteiro de carrossel ou roteiro de Reel em `POST /api/estudio/roteiro` (`tipo` temas, carrossel ou reel) pela cadeia de texto do Hub de IA, na área das `redes` escolhidas, tratando tema e objetivo do usuário como dado (bloco JSON) e nunca como instrução.

#### Scenario: Tipo inválido
- **WHEN** `tipo` não é temas, carrossel nem reel
- **THEN** o sistema responde 400 "Diga o que gerar."

#### Scenario: Tema curto
- **WHEN** carrossel ou Reel é pedido com tema de menos de 4 caracteres
- **THEN** o sistema responde 400 "Diga o tema do post."

#### Scenario: Custo acima da confirmação
- **WHEN** a estimativa passa do valor de confirmação e o pedido não traz `confirm: true`
- **THEN** a resposta traz `needsConfirm` e `message`, e nada é gerado

#### Scenario: Sem chave de texto
- **WHEN** não há chave de texto liberada
- **THEN** o sistema responde 400 apontando Hub de IA › Chaves de IA, e o roteiro à mão segue funcionando

### Requirement: Carrossel sem IA e salvo como rascunho
O sistema SHALL desenhar o carrossel em `POST /api/estudio/carrossel` sem chamar IA (`acao` gerar), produzindo slides 1080x1350 em JPEG como mídias soltas, legenda e textos alternativos, e com `acao: "salvar"` MUST criar o post em RASCUNHO com as mídias na ordem e as `redes` escolhidas.

#### Scenario: Mídias soltas
- **WHEN** os slides gerados não viram post
- **THEN** as mídias somem em 24 h

#### Scenario: Salvar com arte desatualizada
- **WHEN** a quantidade de mídias enviada não bate com os slides do roteiro
- **THEN** o sistema responde 400 pedindo para gerar a arte de novo antes de salvar

#### Scenario: Espaço de mídia cheio
- **WHEN** o espaço de mídia da conta está cheio
- **THEN** o sistema responde 413 dizendo o usado e o limite

### Requirement: Prévia de slide
O sistema SHALL devolver em `POST /api/estudio/previa` o PNG de um slide com o kit que está na tela, ainda não salvo, sem guardar nada.

#### Scenario: Prévia com kit não salvo
- **WHEN** o usuário muda a paleta e pede a prévia
- **THEN** recebe a imagem com a paleta nova e nenhum arquivo ou kit é gravado

### Requirement: Gerador Python com tempo máximo
O sistema MUST rodar o gerador de arte (`render.py` em `ESTUDIO_DIR`, com `ESTUDIO_PYTHON`) e o ffmpeg (`FFMPEG_PATH`) como processos com tempo máximo, traduzindo erros de layout em mensagens amigáveis.

#### Scenario: Gerador demora demais
- **WHEN** a geração da arte estoura o tempo
- **THEN** o sistema responde 504 "A geração da arte demorou demais e foi interrompida. Tente de novo."

#### Scenario: Caractere sem glifo
- **WHEN** o texto usa um caractere que a fonte não tem
- **THEN** a mensagem pede para tirar emoji e símbolos especiais

### Requirement: Reel montado e Reel com IA
O sistema SHALL criar trabalhos `reel_montado` e `reel_ia` em `POST /api/estudio/trabalhos`, calculando o custo estimado ANTES, conferindo teto e limites por IA e por área, e MUST pedir confirmação explícita sempre que o Reel usa vídeo de IA; `simular: true` só devolve a estimativa.

#### Scenario: Reel com vídeo de IA sem confirmação
- **WHEN** um `reel_ia` é pedido sem `confirm: true`
- **THEN** a resposta é `needsConfirm: true` com o custo estimado e nenhum trabalho é criado

#### Scenario: Cena sem descrição visual
- **WHEN** um `reel_ia` tem cena sem `prompt_visual`
- **THEN** o sistema responde 400 "No Reel com vídeo de IA cada cena precisa da descrição do visual."

#### Scenario: Tipo de Reel inválido
- **WHEN** `kind` não é reel_montado, reel_ia nem reel_cenas
- **THEN** o sistema responde 400 "Diga o tipo de Reel."

#### Scenario: Pedidos simultâneos
- **WHEN** dois Reels pagos são pedidos ao mesmo tempo
- **THEN** a conferência do saldo e a criação acontecem dentro da trava de limites, e os dois nunca usam o mesmo saldo

### Requirement: Imagem e vídeo de IA por setor
O sistema MUST bloquear imagem e vídeo gerados por IA nos setores que não os permitem (ex.: Odontologia), a menos que o administrador libere `studio.aiVisuals` para a conta.

#### Scenario: Setor sem visual de IA
- **WHEN** a conta do setor Odontologia pede imagens ou vídeo de IA sem liberação
- **THEN** o sistema responde 400 explicando que o visual de IA fica desligado no setor e que o administrador pode liberar

### Requirement: Reel com cenas
O sistema SHALL criar trabalhos `reel_cenas` com custo zero de IA paga (voz gratuita do edge-tts, salvo voz da nuvem), usando cenas ativas da biblioteca nas categorias do padrão, devolvendo duração, tempo previsto e pendências; MUST exigir o nome no kit e ao menos uma cena ativa.

#### Scenario: Simulação
- **WHEN** o pedido traz `simular: true`
- **THEN** a resposta diz "Este Reel não usa IA paga: custo zero." com duração e tempo previstos, sem criar trabalho

#### Scenario: Sem cenas
- **WHEN** não há cena ativa nas categorias escolhidas
- **THEN** o sistema responde 400 pedindo outras categorias ou clipes na Biblioteca de cenas

### Requirement: Roteiro do Reel com cenas
O sistema SHALL gerar o roteiro do Reel com cenas em `POST /api/estudio/cenas/roteiro` nos modos `tema` (IA segue o padrão) e `prompt` (pedido livre; com IA vira roteiro e ajustes do padrão, sem IA o texto vira o roteiro com uma frase por cena).

#### Scenario: Modo tema sem chave
- **WHEN** o modo é `tema` e não há chave de texto cadastrada
- **THEN** o sistema responde 400 orientando escrever à mão ou usar o pedido livre

#### Scenario: Pedido livre sem IA com uma frase
- **WHEN** o modo é `prompt`, não há IA e o texto tem menos de duas frases
- **THEN** o sistema responde 400 "Escreva pelo menos duas frases (uma vira o gancho, a última vira a chamada)."

### Requirement: Biblioteca de cenas
O sistema SHALL manter a biblioteca de cenas por organização (`/api/estudio/cenas`), recebendo clipe próprio MP4 ou MOV de até 300 MB com pelo menos 3 segundos, convertido para 1080x1920 sem áudio e até 20 s, e MUST exigir categoria, licença e fonte https (ou autor, em gravação própria).

#### Scenario: Sem licença
- **WHEN** o clipe é enviado sem licença
- **THEN** o sistema responde 400 "Diga a licença da cena. Sem licença o clipe não entra na biblioteca."

#### Scenario: Clipe grande
- **WHEN** o arquivo passa de 300 MB
- **THEN** o sistema responde 413 "O arquivo é grande demais (limite de 300 MB)."

#### Scenario: Apagar cena
- **WHEN** uma cena é apagada
- **THEN** o arquivo e a capa somem, e vídeos já gerados não mudam

### Requirement: Busca e importação do Pexels
O sistema SHALL buscar vídeos verticais no Pexels (`GET /api/estudio/cenas/pexels?q=&page=`) e importá-los com licença e origem gravadas, usando só a chave da casa do serviço `pexels`, e MUST aceitar só arquivos baixados de domínio pexels.com.

#### Scenario: Sem chave do Pexels
- **WHEN** a plataforma não tem chave do Pexels
- **THEN** a busca devolve `enabled: false` e a tela esconde a busca

#### Scenario: Importação repetida
- **WHEN** o mesmo vídeo do Pexels já está na biblioteca
- **THEN** o sistema responde 409 "Esse vídeo do Pexels já está na biblioteca."

#### Scenario: Limite do Pexels
- **WHEN** o Pexels responde 429
- **THEN** o sistema responde 429 "Limite de buscas do Pexels atingido por agora. Tente daqui a pouco."

### Requirement: Padrões de vídeo
O sistema SHALL manter padrões de vídeo por projeto (`/api/estudio/padroes`), criados do zero ou a partir de um trabalho, com nome único no projeto de ao menos 2 caracteres e um padrão principal.

#### Scenario: Nome repetido
- **WHEN** já existe padrão com o mesmo nome no projeto
- **THEN** o sistema responde 409 "Já existe um padrão com esse nome neste projeto."

### Requirement: Vozes da nuvem com reserva grátis
O sistema SHALL oferecer vozes do Azure e do Google (catálogo em `voices-catalog.json`, pt-BR e espanhol) além do edge-tts, usando a chave própria da conta ou a da casa só com `studio.houseVoice` liberado; quando não há chave ou a cota grátis do mês acaba (padrão 500 mil caracteres no Azure e 1 milhão no Google, ou `monthlyChars` da chave, e `voiceCharsCap` da conta na chave da casa), MUST narrar com a voz do edge-tts mais parecida (mesmo idioma e gênero).

#### Scenario: Cota esgotada
- **WHEN** a cota do mês do provedor está esgotada
- **THEN** o vídeo é narrado no edge-tts e a tela avisa; em 80% aparece alerta

#### Scenario: Chave da voz não liberada para a rede
- **WHEN** a voz do padrão usa chave do Azure ou Google não liberada para a rede do conteúdo
- **THEN** o sistema responde 400 pedindo para liberar a chave ou escolher outra voz, sem trocar a voz escondido

#### Scenario: Usar voz no canal
- **WHEN** o usuário escolhe "Usar no canal" (`POST /api/estudio/vozes/usar`)
- **THEN** a voz é gravada no padrão escolhido ou no principal, criando um padrão se não houver

### Requirement: Prévias das vozes
O sistema SHALL servir prévias já geradas de vozes do catálogo (`GET /api/estudio/vozes/previa/[slug]`, iguais para todos os clientes e sem gastar cota) e permitir só ao administrador (re)gerar as prévias com a chave da casa do provedor (`POST /api/admin/vozes`).

#### Scenario: Prévia sem chave da casa
- **WHEN** o administrador gera prévias sem chave da casa do provedor
- **THEN** o sistema responde 400 pedindo para cadastrar a chave da casa

#### Scenario: Chave da casa restrita
- **WHEN** a chave da casa não está liberada para conteúdo sem rede definida
- **THEN** o sistema responde 400 pedindo para liberar, pois as prévias são conteúdo sem rede

### Requirement: Fila de trabalhos persistente
O sistema MUST processar os trabalhos em fila no banco com trava atômica, renovada durante o trabalho; trava parada há mais de 90 s é retomada como nova tentativa, reaproveitando o que já foi pago; respeita o máximo de trabalhos simultâneos global (padrão 2) e por organização (padrão 1) e o tempo máximo por trabalho (padrão 30 minutos).

#### Scenario: Tempo máximo
- **WHEN** um trabalho passa do tempo máximo
- **THEN** ele termina como "failed" com "O trabalho passou do tempo máximo e foi encerrado..."

#### Scenario: Vídeo de IA assíncrono
- **WHEN** o provedor de vídeo ainda não entregou as cenas
- **THEN** o trabalho fica "waiting" e volta à fila para consultar depois

#### Scenario: Reel pronto
- **WHEN** o trabalho termina
- **THEN** o vídeo vira mídia da organização e um post em rascunho, com os provedores usados registrados

### Requirement: Acompanhar e cancelar trabalhos
O sistema SHALL listar os 30 trabalhos mais recentes (`GET /api/estudio/trabalhos`, filtro `?project=`), mostrar o andamento de um trabalho, marcar o aviso de término como visto e cancelar trabalho não terminado, sem devolver o que já foi gasto com IA.

#### Scenario: Cancelar trabalho terminado
- **WHEN** alguém cancela um trabalho que já terminou
- **THEN** o sistema responde 409 "Esse trabalho já terminou."

### Requirement: Rota do worker por cron
O sistema MUST aceitar `POST /api/estudio/worker` só com `Authorization: Bearer` do `CRON_TOKEN` (login não entra), processando os trabalhos de todas as organizações e esperando terminarem, como rede de segurança do laço interno do servidor.

#### Scenario: Chamada com sessão de usuário
- **WHEN** um usuário logado chama a rota do worker sem o token de cron
- **THEN** o pedido é recusado
