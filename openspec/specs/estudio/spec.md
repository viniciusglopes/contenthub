# Estúdio de criação com IA

## Purpose
Estúdio de criação de conteúdo por projeto: chaves de IA do cliente e da casa com cadeia de fallback, teto mensal de gasto e registro de uso, roteiro por IA, kit de marca, carrossel, padrões de vídeo, biblioteca de cenas e Reels gerados numa fila persistente (motor Python em estudio/). Todo resultado vira RASCUNHO de post; nada é publicado sem aprovação. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Chaves de IA por organização
O sistema SHALL guardar uma chave por serviço e organização (`ApiCredential`) com a chave criptografada (AES-256-GCM, `CONTENTHUB_ENC_KEY`) e MUST nunca devolver a chave nem parte dela pela API; `GET /api/estudio/chaves` devolve só serviço, finalidades, modelo, campos extras não secretos, último teste, ordem de preferência (`ai.chains`) e quais finalidades a casa cobre. Gravar (`PUT`), apagar (`DELETE ?service=`) e testar (`POST /api/estudio/chaves/testar`) exigem papel de dono (`route("owner")`) e ficam no log de auditoria (`src/lib/studio/keys.ts`, `saveKey`, `runKeyTest`).

#### Scenario: Chave salva não volta para a tela
- **WHEN** o dono grava `{ service, apiKey, purposes }` em `PUT /api/estudio/chaves`
- **THEN** a resposta traz `hasKey: true` e os campos públicos, sem o valor da chave

#### Scenario: Chave incompleta ou campo extra fora do padrão
- **WHEN** a chave tem menos de 8 caracteres, mais de 400 ou espaço, ou um campo extra não casa com o `pattern` do catálogo
- **THEN** a rota responde 400 com mensagem amigável apontando o campo

#### Scenario: Testar só quando clicam
- **WHEN** o dono chama `POST /api/estudio/chaves/testar` com `{ service }`
- **THEN** o sistema faz uma consulta de leitura ao provedor (`testKey` em `providers.ts`) e grava `lastTest` com data, resultado e mensagem de até 200 caracteres

### Requirement: Cadeia de provedores com fallback
O sistema SHALL resolver, por finalidade (`texto`, `voz`, `imagem`, `video`, `musica` em `catalog.ts`), a lista de credenciais na ordem: chaves do cliente na ordem dele, depois as chaves da casa (`HouseCredential`) dos serviços que o cliente não tem, na ordem da plataforma, salvo `studio.useHouse === false` (`resolveChain` em `src/lib/studio/chain.ts`). `runChain` MUST tentar cada credencial em sequência, passar para a próxima em erro, falta de saldo, tempo esgotado (padrão 60 s) ou saída fora das regras, e registrar cada tentativa no uso.

#### Scenario: Primeiro provedor falha
- **WHEN** a primeira chave é recusada e a segunda responde
- **THEN** o resultado vem da segunda e as duas tentativas ficam gravadas em `AiUsage` (a falha com `ok: false` e o motivo)

#### Scenario: Nenhum provedor responde
- **WHEN** todas as credenciais falham
- **THEN** o sistema lança erro 502 listando cada provedor e o motivo

#### Scenario: Sem chave nenhuma
- **WHEN** não há credencial para a finalidade
- **THEN** o erro 400 manda cadastrar em Estúdio › Chaves de IA

### Requirement: Administração do Estúdio pela plataforma
O sistema SHALL oferecer `GET/PUT /api/admin/estudio` só ao administrador da plataforma (`route("admin")`), com as ações `config` (teto padrão em US$ até 10.000, valor de confirmação até 1.000, ordem padrão), `chave` e `apagar_chave` (chaves da casa), `testar` e `cliente` (teto próprio, `useHouse`, `aiVisuals`, `houseVoice`, `voiceCharsCap` de cada organização); cada alteração MUST ir para a auditoria. Os padrões vêm de `STUDIO_DEFAULTS` em `src/models/Platform.ts` (teto 5, confirmar acima de 0,1, 2 trabalhos simultâneos na plataforma, 1 por organização, 30 minutos por trabalho).

#### Scenario: Dono de cliente tenta alterar o próprio teto
- **WHEN** um usuário sem papel de administrador chama `PUT /api/admin/estudio`
- **THEN** o pedido é recusado e nada muda

#### Scenario: Ação desconhecida
- **WHEN** `acao` não é uma das previstas
- **THEN** a rota responde 400 "Ação desconhecida."

### Requirement: Teto mensal e confirmação de gasto
O sistema SHALL calcular o orçamento do mês de Brasília (teto próprio da organização ou o padrão, gasto em `AiUsage` e reserva dos trabalhos na fila) e, antes de qualquer geração paga, MUST barrar com 402 quando a estimativa não cabe no que sobra e pedir confirmação explícita quando a estimativa passa de `confirmAboveUsd` (`checkBudget` em `src/lib/studio/cost.ts`). A cada chamada paga, `assertUnderCap` MUST bloquear se o gasto do mês já atingiu o teto.

#### Scenario: Estimativa acima do valor de confirmação
- **WHEN** um roteiro ou Reel tem custo estimado maior que o valor de confirmação e o pedido vem sem `confirm: true`
- **THEN** a rota responde 409 com `needsConfirm: true` e a estimativa em dólar e real, sem gastar

#### Scenario: Teto atingido
- **WHEN** o gasto do mês já alcançou o teto
- **THEN** novas chamadas pagas falham com 402 dizendo que só o administrador altera o teto

#### Scenario: Custo zero passa direto
- **WHEN** a estimativa é zero
- **THEN** a geração segue sem confirmação

### Requirement: Registro de uso e relatório de custos
O sistema SHALL gravar uma linha em `AiUsage` por chamada a provedor (inclusive falhas) com finalidade, serviço, modelo, unidades, custo estimado em dólar pela tabela do catálogo, custo em real pela PTAX de venda do dia (Banco Central, guardada em `FxRate`, com reserva na última cotação ou em `USD_BRL_FALLBACK`), se a chave era da casa, trabalho e projeto (`recordUsage`). `GET /api/estudio/uso?de=&ate=` MUST devolver o orçamento, os totais agrupados por finalidade/serviço/modelo/casa e as 200 linhas mais recentes do período (`usageReport`).

#### Scenario: Período padrão
- **WHEN** `GET /api/estudio/uso` vem sem datas
- **THEN** o período é o mês corrente no horário de Brasília

#### Scenario: Data mal formada
- **WHEN** `de` ou `ate` não está no formato AAAA-MM-DD, ou o fim vem antes do início
- **THEN** a rota responde 400 apontando o campo

### Requirement: Roteiro por IA com as regras do setor
O sistema SHALL gerar temas, roteiro de carrossel ou roteiro de Reel em `POST /api/estudio/roteiro` (`generateScript` em `src/lib/studio/studio.ts`) pela cadeia de texto, com o texto do usuário e o kit enviados como dado num bloco JSON e as regras só no `system` (`script.ts`). A saída MUST passar pelo mesmo schema e regras do roteiro à mão (limites de `LIMITS`, travessão vetado pela regra da casa, termos vetados do setor em `sectors.ts`); fora das regras, o provedor recebe uma segunda chance com o motivo e, falhando de novo, passa para o próximo.

#### Scenario: Sem chave de texto
- **WHEN** a organização não tem chave de texto (própria nem da casa)
- **THEN** a rota responde 400 dizendo onde cadastrar e que o roteiro à mão continua funcionando

#### Scenario: Tema curto
- **WHEN** `tipo` é `carrossel` ou `reel` e o tema tem menos de 4 caracteres
- **THEN** a rota responde 400 "Diga o tema do post."

#### Scenario: Limites do pedido
- **WHEN** o pedido traz `slides` ou `cenas` fora da faixa
- **THEN** o sistema ajusta para 3 a 10 slides e 2 a 8 cenas

### Requirement: Kit de marca por projeto
O sistema SHALL manter um `BrandKit` por projeto (nome, @, profissão, registro, segmento, oferta, público, cidade, tom, paleta, par de fontes, setor, logo) em `GET/PUT /api/estudio/kit?project=`, aceitando do navegador só os campos de `kitInput` (`src/lib/studio/kit.ts`). Sem kit salvo, MUST devolver um kit em branco com o nome do projeto. O kit MUST apontar pendências: falta de nome, @ e, em setor que exige, registro profissional e profissão bloqueiam a aprovação do post gerado (não a geração).

#### Scenario: Setor exige registro
- **WHEN** o setor do kit exige registro e o campo está vazio
- **THEN** a pendência aparece com `block: true` e vai gravada nos `blockers` dos posts gerados

#### Scenario: Projeto de outra organização
- **WHEN** o `project` não pertence à organização da sessão
- **THEN** a rota recusa (`assertProject`)

### Requirement: Carrossel e prévia de slide
O sistema SHALL desenhar o carrossel sem chamar IA em `POST /api/estudio/carrossel` com `acao: "gerar"` (confere o roteiro e devolve mídias soltas, legenda e textos alternativos) e criar o post em rascunho com `acao: "salvar"` e os ids das mídias na ordem (`createCarousel`, `saveCarouselDraft`). `POST /api/estudio/previa` MUST devolver um PNG de um slide com o kit da tela (não salvo), sem guardar nada, passando o slide do usuário pela mesma conferência do roteiro.

#### Scenario: Slides mudaram antes de salvar
- **WHEN** o número de mídias enviadas difere do número de slides do roteiro
- **THEN** a rota responde 409 pedindo para gerar a arte de novo

#### Scenario: Post sempre em rascunho
- **WHEN** o carrossel é salvo
- **THEN** o post nasce com `status: "draft"`, `origin: "estudio"`, agendado para o dia seguinte às 09:00 e com as pendências do kit

### Requirement: Arquivos do Estúdio (logo e trilha)
O sistema SHALL aceitar em `POST /api/estudio/arquivo?tipo=logo|trilha` o próprio arquivo no corpo, até 8 MB, conferindo o tipo pelo conteúdo e não pela extensão, respeitando a cota de mídia da organização (`src/app/api/estudio/arquivo/route.ts`). O logo MUST virar PNG de até 900x450 ligado ao kit do projeto (o anterior é apagado); a trilha MUST ser MP3 ou M4A, só áudio, de 1 s a 10 minutos. `DELETE ?id=` apaga só arquivo da organização guardado por esta rota.

#### Scenario: Arquivo grande demais
- **WHEN** o corpo passa de 8 MB
- **THEN** a rota responde 413

#### Scenario: Trilha que não é áudio
- **WHEN** o arquivo não começa como MP3 nem M4A
- **THEN** a rota responde 415 "A trilha precisa ser MP3 ou M4A."

### Requirement: Padrões de vídeo
O sistema SHALL guardar padrões de vídeo por projeto (`VideoTemplate`, nome único no projeto) com `settings` sempre validado por `validateSettings` em `src/lib/studio/cenas-spec.ts` (voz, cores, fontes, legenda, cortes, categorias, trilha, duração, estrutura). `GET/POST /api/estudio/padroes` e `PUT/DELETE /api/estudio/padroes/[id]` MUST manter um único padrão principal por projeto: o primeiro criado vira principal, marcar outro desmarca os demais e apagar o principal promove o mais antigo. "Salvar como padrão" (`fromJob`) copia as configurações de um Reel com cenas do mesmo projeto.

#### Scenario: Nome repetido
- **WHEN** já existe padrão com o mesmo nome no projeto
- **THEN** a rota responde 409

#### Scenario: Edição parcial
- **WHEN** `PUT` traz só parte de `settings`
- **THEN** só os campos enviados mudam e o resto do padrão é mantido

### Requirement: Biblioteca de cenas e Pexels
O sistema SHALL manter a biblioteca de clipes da organização (`GET/POST /api/estudio/cenas`, `PUT/DELETE /api/estudio/cenas/[id]`): o envio (MP4/MOV até 300 MB) MUST exigir categoria e licença, e endereço https de origem salvo em gravação própria (aí exige o autor); o clipe vira 1080x1920, 30 fps, H.264, sem áudio, de 3 a 20 s, com capa JPEG (`ingestScene` em `src/lib/studio/cenas.ts`). A busca e importação do Pexels (`/api/estudio/cenas/pexels`) só funciona com a chave da casa do serviço `pexels`.

#### Scenario: Sem licença
- **WHEN** o envio não informa a licença
- **THEN** a rota responde 400 e o clipe não entra

#### Scenario: Pexels sem chave da casa
- **WHEN** a plataforma não tem chave ativa do Pexels
- **THEN** a busca responde `{ enabled: false }` com a explicação

### Requirement: Roteiro do Reel com cenas
O sistema SHALL escrever o roteiro do Reel com cenas em `POST /api/estudio/cenas/roteiro` (`cenasScript`): no modo `tema` a IA segue o padrão e MUST devolver o número de cenas da estrutura; no modo `prompt` a IA devolve roteiro e ajustes do padrão (só campos permitidos, `overridesFromAi`). Sem chave de texto, o modo `tema` responde 400 e o modo `prompt` transforma o texto do usuário no roteiro, uma frase por cena, sem mudar mais nada.

#### Scenario: Pedido livre sem IA
- **WHEN** não há chave de texto e `modo` é `prompt`
- **THEN** a resposta traz `aiUsed: false`, o roteiro montado do texto e a mensagem explicando

#### Scenario: Texto curto
- **WHEN** `texto` tem menos de 4 caracteres
- **THEN** a rota responde 400 pedindo o tema ou o pedido

### Requirement: Trabalhos e fila persistente
O sistema SHALL processar Reels (`reel_montado`, `reel_ia`, `reel_cenas`) como `StudioJob` criados em `POST /api/estudio/trabalhos`, com o estado inteiro no banco para sobreviver a reinício (`src/lib/studio/jobs.ts`): trava atômica renovada a cada 20 s, trava parada há mais de 90 s é retomada contando tentativa e reaproveitando o que já foi pago, limites global e por organização, um `reel_cenas` por vez na plataforma e prazo máximo por trabalho. A fila MUST ser drenada pelo laço interno (a cada 10 s) e por `POST /api/estudio/worker`, que só aceita `Authorization: Bearer` com `CRON_TOKEN`. Vídeo de IA MUST sempre pedir confirmação explícita.

#### Scenario: Simular antes de gerar
- **WHEN** o pedido traz `simular: true`
- **THEN** a resposta traz custo estimado, duração e tempo previstos, sem criar trabalho

#### Scenario: Cancelar trabalho
- **WHEN** `DELETE /api/estudio/trabalhos/[id]` chega com o trabalho em `queued`, `running` ou `waiting`
- **THEN** o status vira `canceled`; se já terminou, a rota responde 409

#### Scenario: Reinícios demais
- **WHEN** um trabalho retomado já atingiu `maxAttempts`
- **THEN** ele falha com a mensagem de que o servidor reiniciou várias vezes e a pasta de trabalho é apagada

#### Scenario: Listagem
- **WHEN** a tela chama `GET /api/estudio/trabalhos?project=`
- **THEN** recebe os 30 trabalhos mais recentes da organização da sessão

### Requirement: Montagem do Reel com cenas
O sistema SHALL montar o `reel_cenas` chamando `estudio/cenas.py` como processo filho (JSON na entrada e na saída, andamento por linhas `PROGRESSO <feito> <total>`): narração (op `tts`, edge-tts gratuito por padrão), sorteio fixo de cenas da biblioteca por trabalho e render (op `render`) com legenda palavra a palavra (`runCenasJob` em `src/lib/studio/cenas.ts`). O MP4 MUST ser guardado como mídia da organização e virar rascunho de Reel com as notas de voz, narração e créditos das cenas usadas. Exige nome no kit de marca e ao menos uma cena ativa nas categorias do padrão (`planCenas`).

#### Scenario: Voz recusada
- **WHEN** o serviço de voz final (edge-tts) não responde
- **THEN** o trabalho falha com 502 "A narração não foi gerada", sem rascunho

#### Scenario: Biblioteca vazia
- **WHEN** não há cena ativa nas categorias do padrão
- **THEN** a criação responde 409 pedindo outras categorias ou clipes

#### Scenario: Retomada aproveita a narração
- **WHEN** o trabalho é retomado depois de a narração já ter sido gravada
- **THEN** as falas guardadas em `state.falas` são reusadas sem narrar de novo
