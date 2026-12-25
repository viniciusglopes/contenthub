# Radar de Virais

## Purpose
Acompanha temas de busca por projeto, varre YouTube, TikTok e Instagram (estes pela Monid), ranqueia os vídeos por views por inscrito, views ou ritmo, e gera sob clique a hipótese do porquê e um roteiro original que pode virar rascunho no calendário.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Temas por projeto com limites
O sistema SHALL criar temas (`POST /api/radar/temas`) só em projeto da própria organização, com nome de 2 a 60 caracteres, termo de 3 a 80 caracteres e idioma/região de uma lista fechada (pt-BR, es-MX, es-ES, en-US, pt-PT). O sistema MUST limitar a 6 temas por projeto e 12 por organização e recusar (409) a mesma busca (termo sem diferenciar maiúsculas, idioma e região) repetida no projeto. Nenhum tema vem criado por padrão.

#### Scenario: Busca repetida
- **WHEN** o projeto já acompanha "motivação" em pt-BR e o usuário cria "Motivação" em pt-BR
- **THEN** o sistema responde 409 "Este projeto já acompanha essa busca."

#### Scenario: Sétimo tema no projeto
- **WHEN** o projeto já tem 6 temas
- **THEN** o sistema responde 400 pedindo para tirar um

### Requirement: Tirar tema não apaga
O sistema SHALL, no `DELETE /api/radar/temas/[id]`, apenas marcar o tema como arquivado e desligado; nada MUST ser apagado. Tema arquivado some da tela e da varredura.

#### Scenario: Tirar tema
- **WHEN** o usuário tira um tema
- **THEN** o tema fica `archived: true, active: false` e os vídeos encontrados continuam no banco

### Requirement: Varrer agora
O sistema SHALL varrer as três fontes de um tema sob clique (`POST /api/radar/temas/[id]/varrer`), no máximo uma vez a cada 30 minutos por tema e 30 varreduras por dia na organização (contador `dia:AAAA-MM-DD`, dia de Brasília). Duas varreduras do mesmo tema ao mesmo tempo MUST ser impedidas por trava no banco de 5 minutos, que vence sozinha se o servidor cair.

#### Scenario: Clique antes dos 30 minutos
- **WHEN** o tema foi varrido há 10 minutos
- **THEN** o sistema responde 429 dizendo em quantos minutos dá para varrer de novo

#### Scenario: Dois cliques juntos
- **WHEN** dois pedidos de varredura do mesmo tema chegam ao mesmo tempo
- **THEN** só um varre e o outro recebe 409 "Este tema já está sendo varrido."

#### Scenario: Limite diário da conta
- **WHEN** a organização já fez 30 varreduras no dia
- **THEN** o sistema responde 429 e solta a trava do tema

### Requirement: Varredura diária com RADAR_DIARIO
O sistema SHALL rodar a varredura diária só com `RADAR_DIARIO=true` (desligada por padrão, conferida a cada volta do laço de 10 minutos iniciado em `src/instrumentation.ts`), a partir das 6h de Brasília (UTC-3). Cada tema ligado, não arquivado e de projeto ativo MUST ser varrido no máximo uma vez por dia (marca `autoDay` tomada no banco), respeitando também o limite diário de varreduras da organização.

#### Scenario: Antes das 6h
- **WHEN** `RADAR_DIARIO=true` e são 5h50 em Brasília
- **THEN** a rotina não varre nada

#### Scenario: Tema desligado
- **WHEN** a rotina diária roda e o tema está com `active: false`
- **THEN** o tema não é varrido

#### Scenario: Dois servidores no ar
- **WHEN** duas instâncias rodam a rotina no mesmo dia
- **THEN** cada tema é varrido uma única vez

### Requirement: Fontes independentes e estados distintos
O sistema SHALL consultar YouTube (chave do YouTube da conta ou da casa) e TikTok/Instagram (chave `monid` da própria organização) em paralelo, com tempo máximo de 150 s por fonte. Uma fonte que falha MUST NOT derrubar as outras, e cada uma registra seu estado: `ok`, `vazio`, `erro`, `nao_configurado` ou `teto`. Vídeos já guardados continuam quando uma fonte falha.

#### Scenario: Sem chave da Monid
- **WHEN** há chave do YouTube e não há chave da Monid
- **THEN** o YouTube traz vídeos e TikTok e Instagram ficam `nao_configurado`

### Requirement: Teto mensal da Monid
O sistema SHALL reservar US$ 0,002 antes de cada busca paga na Monid e acertar depois com o custo informado na resposta, recusando a busca quando gasto + reservado + reserva passar do teto mensal por organização (contador `monid:AAAA-MM`). O teto MUST vir de `RADAR_MONID_TETO_USD` quando for número válido maior ou igual a zero (zero desliga), senão US$ 1. Conferir e reservar é uma única operação no banco. Recusa 4xx da Monid não conta gasto; sem resposta conta como cobrado.

#### Scenario: No teto
- **WHEN** o gasto do mês já alcançou o teto
- **THEN** TikTok e Instagram ficam com estado `teto` sem chamar a Monid, e o YouTube segue

#### Scenario: Teto inválido
- **WHEN** `RADAR_MONID_TETO_USD` não é número válido
- **THEN** o teto usado é US$ 1

### Requirement: Segurança da integração Monid
O sistema SHALL usar só a chave `monid` da própria organização, nunca expô-la na tela, em log ou em endereço de arquivo, recusar respostas acima de 8 MB e baixar resposta em arquivo apenas de `https://sfs.monid.ai` sem enviar a chave e sem seguir redirecionamento. Busca ainda rodando MUST ser consultada até 15 vezes antes de desistir.

#### Scenario: Endereço de arquivo desconhecido
- **WHEN** a Monid devolve `download_link` de outro host
- **THEN** nada é baixado e a fonte fica com erro

### Requirement: Normalização das fontes
O sistema SHALL converter as respostas de TikTok e Instagram para um formato único, descartando anúncios (`is_ad`, região `FAKE-AD`, perfil marcado como anúncio) e itens sem id válido ou sem views; campo não informado fica null. Resposta sem a lista esperada MUST ser tratada como erro de formato, não como lista vazia.

#### Scenario: Formato mudou
- **WHEN** a resposta do TikTok não traz `search_item_list` como lista
- **THEN** a fonte fica com erro "A resposta do TikTok mudou de formato. Avise o suporte."

### Requirement: Guardar sem duplicar
O sistema SHALL guardar vídeos únicos por organização, tema, rede e id do vídeo, atualizando números e hora da leitura a cada varredura sem perder hipótese e roteiro já gerados. Cada vídeo MUST guardar a busca que o trouxe; mudar termo, idioma ou região do tema recomeça o ranking.

#### Scenario: Varrer de novo
- **WHEN** um vídeo já guardado aparece em nova varredura
- **THEN** os números são atualizados e o roteiro salvo permanece

### Requirement: Ranking e filtros
O sistema SHALL listar até 60 vídeos (`GET /api/radar/videos`) do projeto, filtrando por tema, rede, período (padrão 14 dias, máximo 365, 0 = tudo) e mínimo de views (informando quantos ficaram escondidos), ordenados por views por inscrito (padrão), views ou views por dia. Vídeo sem o número da ordem escolhida MUST ir para o fim, por views. Views por dia considera no mínimo 1 dia. Com `salvos=1`, lista até 100 vídeos com roteiro, mesmo de buscas antigas.

#### Scenario: Sem inscritos conhecidos
- **WHEN** a ordem é "estouro" e o vídeo não tem seguidores informados
- **THEN** o vídeo aparece depois dos que têm a razão calculada

### Requirement: IA só sob clique
O sistema SHALL gerar a hipótese "porque" e o roteiro original (`POST /api/radar/videos/[id]/gerar`) só sob pedido do usuário, com a mesma cadeia, teto e confirmação de custo do módulo YouTube (409 `needsConfirm` sem `confirm: true`). Título e legenda de terceiros MUST entrar como dado num bloco marcado, com `<` escapado, e o prompt diz que a IA não viu o vídeo. Roteiro que repete 7 palavras seguidas do título ou da legenda originais, ou com menos de 3 cenas, MUST ser recusado.

#### Scenario: Roteiro copiando o original
- **WHEN** a resposta da IA contém trecho de 7 palavras igual à legenda original
- **THEN** a resposta é recusada e o provedor recebe uma segunda chance pedindo frases novas

### Requirement: Edição e rascunho do roteiro
O sistema SHALL permitir editar o roteiro à mão (`PUT /api/radar/videos/[id]`) só depois de gerado e com ao menos 20 caracteres, e transformá-lo em post de formato reel em rascunho no calendário do projeto (`POST /api/radar/videos/[id]/rascunho`) uma única vez por roteiro. O rascunho MUST usar título, legenda e hashtags do texto editado e avisar nas notas quando houver `[CONFERIR]`.

#### Scenario: Segundo rascunho
- **WHEN** o roteiro já virou um post que ainda existe
- **THEN** o sistema responde 409 "Este roteiro já virou um rascunho."
