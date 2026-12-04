# Estúdio de criação

## Purpose
O Estúdio gera peças para o Instagram dentro de cada organização: carrossel (slides desenhados pelo motor Python em `estudio/`), Reel montado ou com vídeo de IA, e Reel com cenas (biblioteca de clipes próprios ou do Pexels, narração e motor `estudio/cenas.py`), guiado por Padrões de vídeo e pelo Kit de marca do projeto. Toda geração paga passa por uma cadeia de provedores de IA (chaves do cliente e, se permitido, da casa), com uso e custo registrados e teto mensal por organização. Os Reels rodam numa fila persistente no banco, com travas, retomada e limites de concorrência. Todo resultado vira RASCUNHO de post, nunca publicação. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e).

## Requirements

### Requirement: Acesso e isolamento por organização
O sistema SHALL servir todas as rotas `/api/estudio/**` pelo `route()` com acesso `org` (sessão com organização), exceto: `PUT`/`DELETE /api/estudio/chaves` e `POST /api/estudio/chaves/testar`, que MUST exigir acesso `owner` (403 "Só o dono da conta pode fazer isso." para membro); `POST /api/estudio/worker`, que MUST aceitar apenas `Authorization: Bearer` com `CRON_TOKEN`; e `/api/admin/estudio`, que MUST exigir administrador da plataforma (não administrador recebe 404). Toda consulta a trabalhos, padrões, cenas, kits e chaves MUST filtrar pela organização da sessão.

#### Scenario: Membro tenta salvar chave
- **WHEN** um membro sem permissão de gestão chama `PUT /api/estudio/chaves`
- **THEN** a resposta é 403 com "Só o dono da conta pode fazer isso."

#### Scenario: Trabalho de outra organização
- **WHEN** a sessão pede `GET /api/estudio/trabalhos/<id>` de um trabalho que pertence a outra organização
- **THEN** a resposta é 404 (trabalho não encontrado)

### Requirement: Kit de marca por projeto
O sistema SHALL manter um Kit de marca (`BrandKit`) único por organização e projeto, com nome, @, profissão, registro, segmento, oferta, público, cidade, tom, paleta (fundo, texto, destaque, apoio), par de fontes, setor e logo. `GET /api/estudio/kit?project=` MUST devolver um kit em branco com o nome do projeto quando não houver kit salvo. `PUT /api/estudio/kit` MUST validar: nome obrigatório; @ no formato `@[A-Za-z0-9._]{1,30}`; cores hexadecimais de 6 dígitos; contraste texto/fundo de no mínimo 7:1 e texto/apoio de no mínimo 4,5:1; e recusar os símbolos `< > { } \`, respondendo 400 com a mensagem do problema.

#### Scenario: Paleta com pouco contraste
- **WHEN** o usuário salva um kit cujo texto sobre o fundo tem contraste menor que 7:1
- **THEN** a resposta é 400 explicando o contraste atual e o mínimo de 7:1

#### Scenario: Logo do kit
- **WHEN** o usuário envia `POST /api/estudio/arquivo?tipo=logo&project=<id>` com uma imagem legível de até 8 MB
- **THEN** o logo é convertido para PNG de no máximo 900x450, gravado como mídia mantida (`keep`) da organização, ligado ao kit (o logo anterior é apagado) e a resposta é 201

### Requirement: Arquivos do Estúdio (logo e trilha)
O sistema SHALL aceitar em `POST /api/estudio/arquivo` apenas `tipo=logo` ou `tipo=trilha`, com o corpo sendo o próprio arquivo de até 8 MB (413 acima disso), conferindo o tipo pelo conteúdo e não pela extensão, e respeitando a cota de espaço de mídia da organização (413 quando cheia). A trilha MUST ser MP3 ou M4A (415 caso contrário) e um áudio sem vídeo de 1 s a 10 minutos. `DELETE /api/estudio/arquivo?id=` MUST apagar só arquivos mantidos da própria organização e desligar o logo dos kits que o usavam.

#### Scenario: Trilha em formato errado
- **WHEN** o usuário envia um arquivo que não começa com assinatura de MP3 nem de M4A como `tipo=trilha`
- **THEN** a resposta é 415 "A trilha precisa ser MP3 ou M4A."

#### Scenario: Tipo ausente
- **WHEN** o pedido não informa `tipo` válido
- **THEN** a resposta é 400 "Tipo de arquivo não informado."

### Requirement: Prévia de slide sem gravar
O sistema SHALL renderizar em `POST /api/estudio/previa` UM slide em PNG usando o kit salvo combinado com os campos do formulário ainda não salvos, devolvendo `Content-Type: image/png` com `Cache-Control: no-store` e sem gravar nada. Sem slide do usuário, MUST usar um slide de exemplo (capa, conteúdo ou CTA); com slide do usuário, MUST passar pela mesma conferência do roteiro de carrossel (limites e termos vetados do setor), respondendo 422 só com os problemas daquele slide. Modelo visual desconhecido MUST cair em `editorial`.

#### Scenario: Slide do usuário fora das regras
- **WHEN** o slide enviado viola um limite do roteiro
- **THEN** a resposta é 422 "O roteiro precisa de ajuste: ..." listando apenas os problemas desse slide

### Requirement: Roteiro por IA com estimativa e confirmação
O sistema SHALL gerar em `POST /api/estudio/roteiro` sugestões de temas (`tipo: "temas"`), roteiro de carrossel (`"carrossel"`, 3 a 10 slides, padrão 7) ou de Reel (`"reel"`, 2 a 8 cenas, padrão 5) usando a finalidade `texto` da cadeia de provedores. Tipo inválido MUST responder 400; tema com menos de 4 caracteres (exceto em `temas`) MUST responder 400; sem chave de texto MUST responder 400 indicando Estúdio › Chaves de IA. Quando a estimativa passar do valor de confirmação, MUST responder 409 com `needsConfirm`, `message`, `estimateUsd` e `estimateBrl`, e só gerar com `confirm: true`. Saída que não passa na validação MUST ganhar uma segunda tentativa no mesmo provedor com o motivo da recusa.

#### Scenario: Estimativa acima do limite de confirmação
- **WHEN** a estimativa do roteiro passa de `confirmAboveUsd` e o pedido não traz `confirm: true`
- **THEN** a resposta é 409 com `needsConfirm: true` e a estimativa em dólar e em real, sem chamar o provedor

#### Scenario: Sem chave de texto
- **WHEN** nenhuma chave (própria ou da casa) cobre a finalidade texto
- **THEN** a resposta é 400 dizendo para cadastrar em Estúdio › Chaves de IA ou escrever o roteiro à mão

### Requirement: Carrossel gerado e salvo como rascunho
O sistema SHALL, em `POST /api/estudio/carrossel` com `acao` diferente de `salvar`, validar o roteiro (schema e regras do setor do kit), desenhar os slides em 1080x1350 como mídias soltas da organização e devolver roteiro, mídias, relatório, legenda final, textos alternativos e pendências do kit, sem chamar IA. Com `acao: "salvar"` e `assets` na ordem, MUST criar um POST EM RASCUNHO (formato carrossel, Instagram, origem `estudio`, agendado para o dia seguinte às 09:00 de Brasília) com as mídias anexadas, respondendo 201; se a quantidade de mídias diferir da de slides MUST responder 409.

#### Scenario: Slides mudaram antes de salvar
- **WHEN** o usuário salva com uma lista de mídias de tamanho diferente do número de slides do roteiro
- **THEN** a resposta é 409 "Gere a arte de novo antes de salvar: os slides mudaram."

#### Scenario: Kit sem nome ou @
- **WHEN** o kit do projeto não tem nome ou @
- **THEN** a geração é recusada com 400 pedindo para preencher o nome e o @ no Kit de marca

### Requirement: Reel montado e Reel com vídeo de IA
O sistema SHALL criar em `POST /api/estudio/trabalhos` trabalhos `reel_montado` ou `reel_ia` (outro `kind` responde 400 "Diga o tipo de Reel."), calculando a estimativa de custo ANTES. O teto mensal MUST barrar com 402 quando a estimativa não cabe no saldo (teto menos gasto do mês menos reserva dos trabalhos abertos). `reel_ia` MUST sempre exigir `confirm: true` (409 com `needsConfirm` sem ela); `simular: true` MUST devolver a estimativa sem criar trabalho. Em setor que não permite imagem/vídeo por IA, MUST recusar com 400, salvo se o administrador liberou `studio.aiVisuals` para a conta. No `reel_ia`, cada cena MUST ter descrição do visual. Faltando chave da finalidade necessária (voz, vídeo ou imagem), MUST responder 400.

#### Scenario: Reel de IA sem confirmação
- **WHEN** o usuário cria um `reel_ia` sem `confirm: true`
- **THEN** a resposta é 409 com `needsConfirm: true`, a estimativa e as linhas de custo, e nenhum trabalho é criado

#### Scenario: Teto mensal estourado
- **WHEN** a estimativa supera o saldo do teto mensal da organização
- **THEN** a resposta é 402 explicando teto, gasto, reserva e que só o administrador altera o teto

### Requirement: Reel com cenas e roteiro de cenas
O sistema SHALL criar trabalhos `reel_cenas` sem IA paga (custo estimado zero, `maxAttempts` 2), resolvendo o padrão escolhido (ou o principal do projeto, ou a base) com os ajustes do pedido, e devolvendo duração prevista, tempo estimado de espera, cenas disponíveis e pendências. MUST recusar com 400 se o kit não tem nome e com 409 se não houver cenas ativas nas categorias escolhidas. `simular: true` MUST responder sem criar trabalho com "Este Reel não usa IA paga: custo zero.". `POST /api/estudio/cenas/roteiro` MUST aceitar `modo: "tema"` (exige chave de texto, senão 400) ou `modo: "prompt"` (sem IA, o texto vira o roteiro, uma frase por cena, e nada do padrão muda), texto com no mínimo 4 caracteres, e responder 409 quando precisar de confirmação de custo. Termos proibidos pelo padrão MUST invalidar o roteiro.

#### Scenario: Pedido livre sem chave de IA
- **WHEN** o usuário pede um roteiro de cenas em `modo: "prompt"` sem chave de texto
- **THEN** a resposta traz `aiUsed: false` e o roteiro montado a partir do próprio texto

#### Scenario: Biblioteca vazia
- **WHEN** o usuário cria um `reel_cenas` e não há cenas ativas nas categorias do padrão
- **THEN** a resposta é 409 orientando a enviar clipes ou escolher outras categorias

### Requirement: Biblioteca de cenas e Pexels
O sistema SHALL manter uma biblioteca de cenas por organização (`GET /api/estudio/cenas?categoria=`). O envio (`POST /api/estudio/cenas`, corpo = arquivo) MUST aceitar só MP4/MOV de até 300 MB (413 acima; 415 outro tipo), com categoria e licença obrigatórias, endereço `https` da fonte obrigatório exceto em gravação própria (que exige autor), duração de corte entre 3 e 20 s, e converter para 1080x1920 sem áudio. `PUT`/`DELETE /api/estudio/cenas/{id}` MUST editar (categoria, tags, título, ativo) ou apagar a cena sem alterar vídeos já gerados. A busca no Pexels (`GET /api/estudio/cenas/pexels?q=&page=`) MUST usar só a chave da casa do serviço `pexels`, buscar vídeos verticais (15 por página, até a página 20) e, sem chave, devolver `{ enabled: false }`. A importação (`POST`) MUST recusar duplicata (409) e arquivos que não venham de `https` em `pexels.com`, gravando licença e origem.

#### Scenario: Cena sem licença
- **WHEN** o usuário envia um clipe sem informar a licença
- **THEN** a resposta é 400 "Diga a licença da cena. Sem licença o clipe não entra na biblioteca."

#### Scenario: Pexels sem chave da casa
- **WHEN** não existe chave da casa ativa do Pexels e o usuário abre a busca
- **THEN** a resposta é `{ enabled: false, message, results: [] }` e a tela esconde a busca

### Requirement: Padrões de vídeo
O sistema SHALL manter Padrões de vídeo (`VideoTemplate`) por organização e projeto, com nome único por projeto (409 em duplicata), nome com no mínimo 2 caracteres e sem `< > { } \`, e `settings` sempre validadas (400 "O padrão precisa de ajuste: ..." com a lista). O primeiro padrão do projeto MUST nascer como principal; marcar outro como principal MUST desmarcar os demais; apagar o principal MUST promover o mais antigo restante. `POST /api/estudio/padroes` com `fromJob` MUST copiar as configurações de um `reel_cenas` do mesmo projeto e organização (404 caso contrário).

#### Scenario: Salvar como padrão de outro projeto
- **WHEN** o usuário pede "salvar como padrão" com `fromJob` de um vídeo de outro projeto
- **THEN** a resposta é 404 (vídeo não encontrado)

### Requirement: Fila de trabalhos e worker
O sistema SHALL processar trabalhos (`queued`, `running`, `waiting`, `done`, `failed`, `canceled`) por uma fila persistente: trava atômica por `lockId`, batimento a cada 20 s, retomada de trabalho com trava parada há mais de 90 s (conta tentativa), limite global (`maxJobsGlobal`, padrão 2) e por organização (`maxJobsPerOrg`, padrão 1), no máximo um `reel_cenas` rodando na plataforma inteira, e prazo máximo por trabalho (`jobMaxMinutes`, padrão 30). Falha passageira MUST voltar à fila mantendo o estado já pago; ao esgotar tentativas ou prazo, MUST marcar `failed` com mensagem amigável. Ao terminar, o MP4 MUST virar mídia da organização e um post em rascunho. O laço interno confere a fila a cada 10 s; `POST /api/estudio/worker` (CRON_TOKEN) MUST drenar a fila e esperar terminar. `GET /api/estudio/trabalhos` MUST listar os 30 mais recentes (filtro `?project=`); `PUT /api/estudio/trabalhos/{id}` MUST marcar `seen`; `DELETE` MUST cancelar só trabalhos `queued`, `running` ou `waiting` (409 "Esse trabalho já terminou." caso contrário).

#### Scenario: Cancelar trabalho concluído
- **WHEN** o usuário chama `DELETE /api/estudio/trabalhos/<id>` de um trabalho já `done`
- **THEN** a resposta é 409 "Esse trabalho já terminou."

#### Scenario: Servidor reiniciou no meio
- **WHEN** um trabalho `running` está com a trava sem renovação há mais de 90 s
- **THEN** o próximo ciclo da fila o retoma como nova tentativa, ou o marca `failed` se já atingiu `maxAttempts`

### Requirement: Chaves de IA do cliente e da casa
O sistema SHALL guardar chaves por serviço (anthropic, google, openai, elevenlabs, azure, googletts, runway, luma, kling) cifradas com AES-256-GCM (`CONTENTHUB_ENC_KEY`), nunca devolvendo a chave: só `hasKey`, finalidades, modelos, campos não secretos e último teste. `GET /api/estudio/chaves` MUST informar as chaves do cliente, a ordem por finalidade e quais finalidades a casa cobre (respeitando `studio.useHouse`). `PUT` (dono) MUST validar a chave (8 a 400 caracteres, sem espaços), ao menos uma finalidade, campos extras pelo padrão de cada serviço e campos obrigatórios, registrando auditoria; `DELETE ?service=` MUST apagar a chave. `POST /api/estudio/chaves/testar` MUST fazer uma consulta de leitura ao provedor só quando o dono clica e gravar o resultado em `lastTest`. A cadeia de execução MUST tentar primeiro as chaves do cliente na ordem dele e depois as da casa (se permitido), passando ao próximo provedor em falha, tempo esgotado ou falta de saldo, e registrar cada tentativa.

#### Scenario: Chave colada com espaço
- **WHEN** o dono salva uma chave contendo espaço
- **THEN** a resposta é 400 "A chave parece incompleta. Copie de novo, inteira e sem espaços."

#### Scenario: Todos os provedores falham
- **WHEN** todas as chaves da cadeia de uma finalidade falham
- **THEN** a resposta é 502 "Nenhum provedor de <finalidade> respondeu." com a lista das tentativas

### Requirement: Uso, custo e teto mensal
O sistema SHALL gravar em `AiUsage` cada chamada a provedor (finalidade, serviço, modelo, unidades, custo estimado em dólar, custo em real pela PTAX de venda do dia do Banco Central guardada na linha, sucesso, erro, se a chave era da casa, trabalho e projeto). `GET /api/estudio/uso?de=AAAA-MM-DD&ate=AAAA-MM-DD` MUST usar dias de Brasília, padrão o mês corrente, responder 400 em formato inválido ou data final anterior à inicial, e devolver teto, gasto, reserva, saldo, cotação e o relatório agrupado. O teto mensal MUST ser o da organização (`studio.capUsd`) ou, sem ele, o padrão da plataforma (US$ 5); confirmação MUST ser pedida acima de `confirmAboveUsd` (padrão US$ 0,10).

#### Scenario: Datas invertidas
- **WHEN** o pedido traz `ate` anterior a `de`
- **THEN** a resposta é 400 "A data final vem depois da inicial."

### Requirement: Administração do Estúdio
O sistema SHALL oferecer ao administrador da plataforma `GET /api/admin/estudio` (configurações, ordem padrão das cadeias, chaves da casa sem segredo e, por organização, teto, `useHouse`, `aiVisuals`, `houseVoice`, `voiceCharsCap` e gasto do mês) e `PUT` com `acao`: `config` (teto padrão até 10.000 e "confirmar acima de" até 1.000, ordem das cadeias), `chave` e `apagar_chave` (chave da casa), `testar` (teste da chave da casa) e `cliente` (teto do cliente até 10.000 ou nulo, liberações e limite de voz inteiro de 1.000 a 100 milhões de caracteres ou nulo). Valores fora da faixa MUST responder 400; ação desconhecida MUST responder 400; cliente inexistente MUST responder 404; cada ação MUST registrar auditoria.

#### Scenario: Limite de voz inválido
- **WHEN** o administrador define `voiceCharsCap` igual a 500 para um cliente
- **THEN** a resposta é 400 pedindo de 1.000 a 100 milhões de caracteres por mês
