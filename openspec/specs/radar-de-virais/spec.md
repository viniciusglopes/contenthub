# Radar de Virais

## Purpose
Radar de Virais (ES-0350): cada projeto acompanha temas de busca e o sistema varre YouTube (YouTube Data API, chave da organização), TikTok e Instagram (agregador pago Monid, chave da organização) para montar um ranking em que o que importa é quantas vezes o vídeo passou do tamanho do canal. A IA, só sob clique, explica por que funcionou e escreve um roteiro original que pode virar post em rascunho. Código em src/lib/radar/**, src/models/Radar.ts, src/components/radar/** e rotas src/app/api/radar/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Temas por projeto com limites
O sistema SHALL criar temas só em projeto da organização, com nome (2 a 60 caracteres), termo de busca (3 a 80) e idioma + país da lista (pt-BR, es-MX, es-ES, en-US, pt-PT), e MUST recusar busca repetida no mesmo projeto (409), mais de 6 temas por projeto e mais de 12 por organização.

#### Scenario: Sétimo tema no projeto
- **WHEN** um membro cria o 7º tema num projeto
- **THEN** o sistema responde 400 "Este projeto já tem 6 temas. Tire um para pôr outro."

#### Scenario: Idioma fora da lista
- **WHEN** o tema vem com idioma e país que não estão na lista
- **THEN** o sistema responde 400 "Escolha um idioma e país da lista."

### Requirement: Tirar tema não apaga nada
DELETE de um tema SHALL apenas arquivá-lo e desligá-lo, tirando-o da tela e da varredura, sem apagar vídeos nem roteiros.

#### Scenario: Tema tirado
- **WHEN** um membro tira um tema
- **THEN** o tema fica `archived: true` e `active: false` e os roteiros guardados continuam na lista de salvos

### Requirement: Varredura manual com limites de frequência
"Varrer agora" SHALL consultar as três fontes do tema em paralelo e MUST permitir uma varredura a cada 30 minutos por tema, uma por vez (trava de 5 minutos), e no máximo 30 varreduras por dia na organização (dia de Brasília).

#### Scenario: Varrido há pouco
- **WHEN** se pede nova varredura 10 minutos depois da anterior
- **THEN** o sistema responde 429 dizendo em quantos minutos dá para varrer de novo

#### Scenario: Limite diário da conta
- **WHEN** a organização já fez 30 varreduras no dia
- **THEN** o sistema responde 429 "A conta já fez 30 varreduras hoje. Volta amanhã."

### Requirement: Fontes independentes com situação própria
Uma fonte que falha MUST NOT derrubar as outras; cada fonte SHALL gravar a situação ok, vazio, erro, nao_configurado ou teto, com mensagem e quantidade, e cada fonte tem até 150 segundos para responder. Sem chave, a situação é "nao_configurado" orientando cadastrar em Configurações › APIs.

#### Scenario: Sem chave da Monid
- **WHEN** a organização não tem chave do serviço monid e o tema é varrido
- **THEN** TikTok e Instagram ficam "nao_configurado" e o YouTube segue normalmente

### Requirement: Teto mensal da Monid
Cada busca na Monid MUST reservar o custo antes (numa só operação no banco) e acertar depois com o custo informado, parando no teto mensal por organização: US$ 1 por padrão, trocável pela variável RADAR_MONID_TETO_USD. A chave da Monid MUST ficar cifrada e nunca ir para a tela nem para o log; a resposta só é baixada do host de arquivos da Monid por https.

#### Scenario: Teto atingido
- **WHEN** a reserva passaria do teto do mês
- **THEN** a fonte fica "teto" com "O teto de gasto da Monid neste mês foi atingido. Volta no mês que vem."

### Requirement: Varredura diária desligada por padrão
A varredura diária SHALL rodar só com RADAR_DIARIO=true, a partir das 6h de Brasília, conferida a cada 10 minutos, varrendo cada tema ativo de projeto ativo uma vez por dia; a vez é tomada no banco para dois servidores não varrerem o mesmo tema, e ela MUST respeitar o limite diário de varreduras da organização.

#### Scenario: Variável desligada
- **WHEN** RADAR_DIARIO não é "true"
- **THEN** nenhuma varredura automática acontece

### Requirement: Ranking por estouro, views ou ritmo
O ranking SHALL filtrar por tema, rede, período (padrão 14 dias; 0 = tudo) e mínimo de views, informando quantos ficaram escondidos pelo mínimo, e MUST ordenar por views por inscrito (padrão), mais views ou views por dia, mandando para o fim, por views, quem não tem a conta da vez, até 60 vídeos. Sem número de inscritos não existe razão (null).

#### Scenario: Vídeo sem inscritos informados
- **WHEN** o ranking é por "estouro" e um vídeo não tem número de inscritos
- **THEN** o vídeo aparece depois dos que têm a razão calculada

### Requirement: IA só sob clique com confirmação de custo
As etapas "porque" e "roteiro" SHALL rodar só a pedido, usando a área de IA da rede do vídeo e a mesma confirmação de custo do módulo YouTube (409 `needsConfirm` acima do valor configurado). O roteiro MUST ser recusado e refeito quando copiar 7 palavras seguidas do título ou legenda do original ou vier com menos de 3 cenas.

#### Scenario: Roteiro copiando o original
- **WHEN** a IA devolve um roteiro com trecho de 7 palavras do original
- **THEN** a resposta é recusada e pedida de novo com frases novas

### Requirement: Roteiro editado e salvo
O sistema SHALL guardar a edição à mão do roteiro marcando-o como editado, e MUST exigir roteiro gerado antes e ao menos 20 caracteres. Roteiros guardados SHALL aparecer na lista de salvos mesmo com o tema mudado ou tirado.

#### Scenario: Roteiro curto
- **WHEN** a edição deixa menos de 20 caracteres
- **THEN** o sistema responde 400 "O roteiro ficou curto demais."

### Requirement: Roteiro vira post em rascunho
POST /api/radar/videos/:id/rascunho SHALL criar um post em rascunho (formato reel, rede do vídeo) no calendário do projeto, com título, legenda e hashtags tirados do texto atual e nota citando o vídeo de origem e os trechos [CONFERIR]; MUST recusar se não houver roteiro ou se o roteiro já virou um rascunho existente.

#### Scenario: Rascunho repetido
- **WHEN** se pede rascunho de um roteiro que já virou post
- **THEN** o sistema responde 409 "Este roteiro já virou um rascunho."
