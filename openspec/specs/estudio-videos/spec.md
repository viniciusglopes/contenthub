# Estúdio: carrossel e vídeos (Reels)

## Purpose
O Estúdio transforma o kit de marca do projeto em carrosséis e Reels, com roteiro por IA ou escrito à mão, numa fila persistente de montagem. O resultado vira post em rascunho, que só é publicado depois de aprovado. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Kit de marca por projeto
O sistema SHALL manter um kit de marca por projeto (`/api/estudio/kit`) com assinatura, registro profissional, tom, paleta, fontes, logo e setor, e MUST recusar paleta inválida, @ fora do padrão, nome vazio e os símbolos `< > { } \`.

#### Scenario: Geração sem nome ou @
- **WHEN** um carrossel ou Reel montado é pedido sem nome ou @ no kit
- **THEN** a resposta é 400 pedindo o preenchimento

#### Scenario: Pendência que bloqueia aprovação
- **WHEN** falta item obrigatório (ex.: registro profissional em odontologia)
- **THEN** a geração segue e o post nasce com o bloqueio registrado

### Requirement: Regras de setor
O sistema MUST validar roteiros contra os termos vetados da casa (travessão) e do setor (`geral` ou `odontologia`), e MUST manter imagem e vídeo de IA desligados em setor que não os permite, salvo liberação `studio.aiVisuals` pelo administrador.

#### Scenario: Roteiro inválido
- **WHEN** o roteiro tem termo vetado ou passa dos limites
- **THEN** a resposta é 422 com o que corrigir

#### Scenario: Visual de IA em odontologia
- **WHEN** um Reel pede imagem ou vídeo de IA sem a liberação
- **THEN** a resposta é 400

### Requirement: Roteiro por IA
O sistema SHALL gerar temas, roteiro de carrossel (3 a 10 slides) ou de Reel (2 a 8 cenas) em `POST /api/estudio/roteiro` pela cadeia de chaves de texto, com uma segunda chance no mesmo provedor quando a resposta não passa na validação.

#### Scenario: Sem chave de texto
- **WHEN** não há chave de texto cadastrada
- **THEN** a resposta é 400 indicando o Hub de IA, e o roteiro à mão continua disponível

#### Scenario: Confirmação de custo
- **WHEN** a estimativa passa do valor de confirmação sem `confirm: true`
- **THEN** a resposta é 409 com `needsConfirm`

### Requirement: Carrossel
O sistema SHALL desenhar os slides sem chamar IA (motor Python em `estudio/render.py`, caminho por `ESTUDIO_DIR` e `ESTUDIO_PYTHON`) e, com `acao: "salvar"`, criar o post em rascunho com as mídias.

#### Scenario: Slides mudaram
- **WHEN** a quantidade de mídias enviada difere da de slides do roteiro
- **THEN** a resposta é 409 pedindo gerar a arte de novo

#### Scenario: Prévia de um slide
- **WHEN** a tela chama `POST /api/estudio/previa`
- **THEN** recebe um PNG com o kit ainda não salvo e nada é guardado

### Requirement: Criação de trabalhos de Reel
O sistema SHALL criar trabalhos `reel_montado`, `reel_ia` ou `reel_cenas` em `POST /api/estudio/trabalhos`, calculando antes a estimativa; `reel_ia` MUST exigir `confirm: true`.

#### Scenario: Simulação
- **WHEN** o pedido tem `simular: true`
- **THEN** recebe duração e custo previstos sem criar trabalho

#### Scenario: Vídeo de IA sem confirmação
- **WHEN** um `reel_ia` é pedido sem `confirm: true`
- **THEN** a resposta é 409 com `needsConfirm`

### Requirement: Fila persistente
O sistema MUST processar os trabalhos com trava atômica renovada a cada 20 s, retomar o que ficou sem sinal por mais de 90 s reaproveitando o que já foi feito, e respeitar os limites padrão de 2 simultâneos na plataforma, 1 por organização, 1 `reel_cenas` na plataforma e 30 minutos por trabalho.

#### Scenario: Quem processa
- **WHEN** o servidor está no ar
- **THEN** um laço interno confere a fila a cada 10 s
- **AND** `POST /api/estudio/worker` com `CRON_TOKEN` também a processa

#### Scenario: Falha passageira
- **WHEN** um erro não permanente ocorre e há tentativas (3; 2 no `reel_cenas`)
- **THEN** o trabalho volta à fila; esgotadas, fica `failed`

#### Scenario: Provedor de vídeo pendente
- **WHEN** as cenas de vídeo ainda não ficaram prontas
- **THEN** o trabalho fica `waiting` e é consultado de novo

#### Scenario: Cancelamento
- **WHEN** `DELETE /api/estudio/trabalhos/<id>` atinge trabalho já encerrado
- **THEN** a resposta é 409

### Requirement: Montagem e rascunho
O sistema SHALL montar o Reel em 1080x1920 a 30 fps, guardar o MP4 como mídia da organização e criar o post como rascunho, agendado para o dia seguinte às 09:00.

#### Scenario: Reel pronto
- **WHEN** o trabalho termina
- **THEN** fica `done` com o post vinculado e nada é publicado automaticamente

### Requirement: Biblioteca de cenas e Pexels
O sistema MUST exigir licença em cada cena (e origem `https` ou autor, conforme a licença), aceitar MP4/MOV até 300 MB com pelo menos 3 s e normalizar para 1080x1920 sem áudio, com até 20 s; a busca no Pexels SHALL depender da chave da casa `pexels`.

#### Scenario: Sem chave do Pexels
- **WHEN** `GET /api/estudio/cenas/pexels` é chamado sem a chave
- **THEN** a resposta traz `enabled: false`

#### Scenario: Vídeo já importado
- **WHEN** o mesmo vídeo do Pexels é importado de novo
- **THEN** a resposta é 409

### Requirement: Padrões de vídeo
O sistema SHALL guardar padrões por projeto (voz, visual, cortes, categorias, trilha, estrutura e guia da IA), com um principal, inclusive salvando a partir de um vídeo já feito.

#### Scenario: Nome repetido
- **WHEN** já existe padrão com o nome no projeto
- **THEN** a resposta é 409

#### Scenario: Apagar o principal
- **WHEN** o padrão principal é apagado
- **THEN** o mais antigo restante vira principal

### Requirement: Reel com cenas sem IA paga
O sistema SHALL narrar o `reel_cenas` com edge-tts ou, se o padrão pedir, voz Azure ou Google, e MUST cair no edge-tts quando não há chave, a cota grátis acabou ou a nuvem falha; chave não liberada para a rede MUST interromper com erro 400.

#### Scenario: Pedido livre sem chave de texto
- **WHEN** `POST /api/estudio/cenas/roteiro` em modo `prompt` não tem IA
- **THEN** o texto vira o roteiro, uma frase por cena (mínimo duas)

#### Scenario: Biblioteca vazia
- **WHEN** não há cena ativa nas categorias do padrão
- **THEN** a resposta é 409

### Requirement: Vozes e prévias
O sistema SHALL listar o estado de Azure e Google por conta, permitir gravar a voz no padrão do canal e servir prévias já geradas; gerar prévias MUST ser restrito ao administrador (`/api/admin/vozes`), com chave da casa.

#### Scenario: Prévia inexistente
- **WHEN** a prévia pedida não existe
- **THEN** a resposta é 404

### Requirement: Logo, trilha e cota de mídia
O sistema SHALL receber logo e trilha (MP3/M4A, até 10 minutos) com no máximo 8 MB, conferindo o tipo pelo conteúdo, e MUST respeitar a cota de mídia da organização.

#### Scenario: Cota cheia
- **WHEN** a organização não tem espaço
- **THEN** a resposta é 413

#### Scenario: Trilha em outro formato
- **WHEN** o arquivo não é MP3 nem M4A
- **THEN** a resposta é 415
