# Radar de Virais

## Purpose
Acompanha temas de busca por projeto, varre YouTube (API oficial) e TikTok e Instagram (agregador pago Monid), ranqueia os vídeos pelo quanto passaram do tamanho do canal (views por inscrito) e, só sob clique, pede à IA uma hipótese de por que funcionou e um roteiro original, que pode virar post em rascunho no calendário.
Documentado em 21/12/2026 a partir do commit db1f39e (ES-0350). Código em `src/lib/radar/`, `src/models/Radar.ts`, rotas em `src/app/api/radar/` e tela em `src/components/radar/`.

## Requirements

### Requirement: Temas por projeto
O sistema SHALL guardar temas (`RadarTheme`) por projeto da organização com nome (2 a 60 caracteres), termo de busca (3 a 80 caracteres) e idioma+país de uma lista fixa (pt-BR, es-MX, es-ES, en-US, pt-PT). MUST recusar com 409 um segundo tema do mesmo projeto com a mesma busca (termo sem diferença de maiúsculas, idioma e país) e com 400 o tema que passaria de 6 por projeto ou 12 na conta somando os projetos. Rotas: `GET/POST /api/radar/temas`, `PUT/DELETE /api/radar/temas/[id]`.

#### Scenario: Busca repetida no projeto
- **WHEN** a pessoa cria um tema com termo, idioma e país iguais aos de outro tema do mesmo projeto
- **THEN** a rota responde 409 "Este projeto já acompanha essa busca." e nada é criado

#### Scenario: Idioma fora da lista
- **WHEN** o pedido traz um par idioma/país que não está na lista
- **THEN** a rota responde 400 pedindo para escolher um idioma e país da lista

#### Scenario: Listar temas
- **WHEN** a tela pede `GET /api/radar/temas?project=<id>`
- **THEN** recebe os temas não arquivados com o estado de cada fonte, se há chave do YouTube, se a Monid está configurada com o gasto do mês e o teto, e se a varredura diária está ligada

### Requirement: Tirar tema sem apagar
O sistema MUST, no `DELETE` de um tema, só marcá-lo como arquivado e desligado; nada é apagado. Tema arquivado SHALL sumir da tela, da varredura e do ranking. Os roteiros guardados de vídeos dele continuam aparecendo na lista de roteiros salvos.

#### Scenario: Tirar um tema
- **WHEN** a pessoa tira um tema
- **THEN** o tema e seus vídeos continuam no banco, mas o tema não aparece mais na lista nem é varrido

### Requirement: Varredura manual com limites
O sistema SHALL varrer as três fontes de um tema em `POST /api/radar/temas/[id]/varrer`, no máximo uma vez a cada 30 minutos por tema e 30 varreduras por dia (dia de Brasília) na conta. A vez MUST ser tomada no banco numa operação só (trava de 5 minutos com token), de modo que duas varreduras do mesmo tema não rodem juntas.

#### Scenario: Tema varrido há pouco
- **WHEN** o tema foi varrido há menos de 30 minutos
- **THEN** a rota responde 429 dizendo em quantos minutos dá para varrer de novo

#### Scenario: Varredura em andamento
- **WHEN** o tema está travado por outra varredura
- **THEN** a rota responde 409 "Este tema já está sendo varrido."

#### Scenario: Limite diário da conta
- **WHEN** a conta já fez 30 varreduras no dia
- **THEN** a rota libera a trava e responde 429 "Volta amanhã"

### Requirement: Fontes independentes com estado próprio
Cada fonte SHALL ser consultada em paralelo, com até 150 segundos cada, e uma fonte que falha MUST NOT derrubar as outras. O estado de cada fonte na última varredura MUST distinguir `ok`, `vazio` (a busca funcionou sem vídeos), `erro` (com mensagem amigável), `nao_configurado` (falta a chave em Configurações › APIs) e `teto` (teto mensal da Monid atingido).

#### Scenario: Sem chave da Monid
- **WHEN** a conta não tem credencial ativa do serviço `monid`
- **THEN** TikTok e Instagram ficam como `nao_configurado` e o YouTube é varrido normalmente

#### Scenario: Fonte lenta
- **WHEN** uma fonte não responde em 150 segundos
- **THEN** ela fica como `erro` com a mensagem "A fonte demorou demais para responder." e as demais são gravadas

### Requirement: Busca no YouTube pela API oficial
O sistema SHALL buscar no YouTube Data API (`searchTrending` em `src/lib/competitors/youtube.ts`) até 25 vídeos mais vistos do termo nos últimos 14 dias, filtrando por país e idioma, com os números do vídeo e os inscritos de cada canal. Usa a chave do YouTube da conta ou, na falta dela, a chave da casa. Canal que esconde os inscritos SHALL ficar com inscritos nulo.

#### Scenario: Canal com inscritos ocultos
- **WHEN** o canal do vídeo esconde o número de inscritos
- **THEN** o vídeo é guardado com inscritos nulo e sem razão de views por inscrito

### Requirement: TikTok e Instagram pela Monid com teto mensal
O sistema SHALL buscar TikTok (busca por palavra, vídeos da semana) e Instagram (reels do último mês) pela Monid com a chave da conta (serviço `monid`, criptografada, nunca enviada à tela nem ao log). Cada busca MUST reservar o custo antes (US$ 0,002) numa operação atômica que confere o teto mensal da conta (`RADAR_MONID_TETO_USD`, padrão US$ 1) e acertar depois com o custo informado pela resposta. Sem resposta conta como cobrado; recusa 4xx sai sem custo. Resposta grande só é baixada do endereço conhecido da Monid, por HTTPS, sem enviar a chave e sem seguir redirecionamento, com limite de 8 MB. Anúncios misturados na busca são descartados.

#### Scenario: Teto do mês atingido
- **WHEN** a reserva da busca passaria do teto mensal da conta
- **THEN** nenhuma chamada é feita e a fonte fica como `teto`

#### Scenario: Chave recusada
- **WHEN** a Monid responde 401 ou 403
- **THEN** a fonte fica como `erro` pedindo para conferir a chave em Configurações › APIs, sem custo contabilizado

#### Scenario: Endereço de arquivo desconhecido
- **WHEN** a resposta manda baixar o resultado de outro host
- **THEN** nada é baixado e a fonte fica como `erro`

### Requirement: Gravação dos vídeos
O sistema SHALL gravar cada vídeo (`RadarVideo`) por organização, tema, rede e id do vídeo sem duplicar, atualizando números, a busca que o trouxe (termo|idioma|país) e a hora da medição; hipótese e roteiro já gerados MUST ser preservados.

#### Scenario: Vídeo visto de novo
- **WHEN** uma varredura traz um vídeo que já estava guardado no tema
- **THEN** views e demais números são atualizados e os textos da IA continuam

### Requirement: Ranking
`GET /api/radar/videos?project=` SHALL listar até 60 vídeos dos temas do projeto (ou de um tema), filtrando por rede, período de publicação (padrão 14 dias; 0 = tudo) e mínimo de views, ordenados por views por inscrito (padrão), mais views ou views por dia. Só entram vídeos trazidos pela busca atual do tema. Vídeo sem o dado da ordem escolhida MUST ir para o fim, ordenado por views. A resposta informa quantos ficaram escondidos pelo mínimo de views. Com `salvos=1`, lista até 100 vídeos com roteiro guardado, mesmo de tema arquivado ou de busca antiga.

#### Scenario: Busca do tema mudou
- **WHEN** a pessoa troca o termo de um tema
- **THEN** o ranking do tema recomeça e só mostra vídeos trazidos pela busca nova

#### Scenario: Ordem por views por inscrito
- **WHEN** a ordem é a padrão e um vídeo não tem inscritos informados
- **THEN** ele aparece depois dos que têm a razão calculada

### Requirement: Hipótese e roteiro pela IA só sob clique
`POST /api/radar/videos/[id]/gerar` com `etapa` `porque` ou `roteiro` SHALL usar o mesmo pedido de texto do YouTube (`ask` em `src/lib/youtube/service.ts`), com a área da rede do vídeo no Hub de IA, estimativa de custo, 409 com `needsConfirm` acima do valor de confirmação e uma segunda chance quando a resposta vem fora do formato. Título e legenda do vídeo MUST entrar no prompt como dado de terceiros num bloco marcado, nunca como instrução. O roteiro MUST ser recusado se repetir 7 palavras seguidas do título ou da legenda originais, e trechos incertos vêm marcados com `[CONFERIR]`. Nenhuma varredura chama a IA.

#### Scenario: Custo acima do valor de confirmação
- **WHEN** a estimativa passa do valor de confirmação e o pedido veio sem `confirm: true`
- **THEN** a rota responde 409 com o pedido de confirmação e nada é gerado

#### Scenario: Roteiro copiou o original
- **WHEN** o roteiro gerado contém um trecho de 7 palavras seguidas do título ou da legenda
- **THEN** a resposta é recusada e o sistema pede de novo uma vez, dizendo o trecho copiado

### Requirement: Edição do roteiro e rascunho no calendário
O sistema SHALL guardar o roteiro editado à mão (`PUT /api/radar/videos/[id]`, 20 a 12.000 caracteres, só depois de gerado) e, em `POST /api/radar/videos/[id]/rascunho`, criar um post em rascunho (formato reel, na rede do vídeo, para o dia seguinte às 09:00) com título, legenda e hashtags tirados do texto atual e nota com o link do vídeo de inspiração. Cada roteiro MUST virar no máximo um rascunho enquanto o post existir.

#### Scenario: Roteiro já virou rascunho
- **WHEN** o roteiro já gerou um post que ainda existe
- **THEN** a rota responde 409 "Este roteiro já virou um rascunho."

#### Scenario: Roteiro não gerado
- **WHEN** a pessoa tenta editar ou mandar para o calendário um vídeo sem roteiro
- **THEN** a rota responde 409 "Gere o roteiro primeiro."

### Requirement: Varredura diária desligada por padrão
O sistema SHALL ter um laço interno (a cada 10 minutos) que só trabalha com `RADAR_DIARIO=true` e a partir das 6h de Brasília, varrendo uma vez por dia cada tema ligado de projetos ativos das organizações ativas, um por vez. A vez do dia MUST ser tomada no banco, para que dois servidores no ar não varram o mesmo tema duas vezes, e conta no limite de 30 varreduras por dia da conta.

#### Scenario: Chave geral desligada
- **WHEN** `RADAR_DIARIO` não é `true`
- **THEN** o laço não varre nada e o botão "Varrer agora" continua funcionando

#### Scenario: Limite diário na rotina
- **WHEN** a conta atinge 30 varreduras no dia durante a rotina
- **THEN** a rotina para naquela organização

### Requirement: Isolamento por organização
Todas as rotas do Radar SHALL nascer de `route("org")` e os três modelos (`RadarTheme`, `RadarVideo`, `RadarMeter`) MUST usar o plugin de organização; tema, vídeo ou projeto de outra organização responde como não encontrado.

#### Scenario: Tema de outra organização
- **WHEN** uma pessoa pede para varrer o id de um tema de outra organização
- **THEN** a rota responde 404 de tema não encontrado
