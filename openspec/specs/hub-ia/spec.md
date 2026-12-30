# Hub de IA: chaves, consumo e limites

## Purpose
Reúne as chaves de IA da conta (e as chaves "da casa" da plataforma), a ordem de uso, o consumo e os limites de gasto. Toda chamada paga passa pela cadeia de provedores, que reserva o custo antes e registra o uso depois. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Guarda das chaves
O sistema MUST gravar a chave de API criptografada (AES-256-GCM, variável `CONTENTHUB_ENC_KEY`) e MUST NOT devolvê-la para a tela, que recebe apenas se há chave, finalidades, modelos, campos não secretos, áreas, limite e o último teste.

#### Scenario: Salvar chave
- **WHEN** o dono envia `PUT /api/estudio/chaves` com `service` e `apiKey`
- **THEN** a chave é gravada criptografada, o último teste e a leitura de cota anterior são zerados e a ação vai para a auditoria

#### Scenario: Chave incompleta
- **WHEN** a chave tem menos de 8 ou mais de 400 caracteres, ou contém espaços
- **THEN** a resposta é 400 no campo `apiKey`

### Requirement: Permissões sobre as chaves
O sistema SHALL permitir salvar, apagar e testar chaves de IA pela rota do Estúdio somente ao dono da conta, e MUST recusar que um membro altere ou apague, por `/api/api-credentials`, uma chave de IA que tenha finalidade.

#### Scenario: Membro tenta apagar chave de IA
- **WHEN** quem não pode gerenciar envia `DELETE /api/api-credentials?service=<serviço de IA com finalidade>`
- **THEN** a resposta é 403

#### Scenario: Teste sob demanda
- **WHEN** o dono chama `POST /api/estudio/chaves/testar`
- **THEN** o sistema faz uma consulta de leitura ao provedor e grava data, resultado e mensagem

### Requirement: Cadeia de provedores com fallback
O sistema SHALL tentar as chaves da finalidade (`texto`, `voz`, `imagem`, `video`) em sequência: chaves próprias na ordem do cliente, depois chaves da casa dos serviços que o cliente não tem, na ordem da plataforma; com `freeFirst` ligado (padrão), as chaves gratuitas vêm antes.

#### Scenario: Falha no primeiro provedor
- **WHEN** o provedor falha, estoura o tempo ou está sem saldo
- **THEN** a tentativa é registrada no uso, com o que consumiu, e o próximo é tentado

#### Scenario: Nenhum respondeu
- **WHEN** todos os provedores chamados falham
- **THEN** a resposta é 502 listando o motivo de cada um

#### Scenario: Casa desligada ou voz restrita
- **WHEN** a organização tem `studio.useHouse` falso
- **THEN** nenhuma chave da casa entra
- **AND** as chaves da casa de `azure` e `googletts` só entram com `studio.houseVoice` verdadeiro

### Requirement: Área da chave
O sistema MUST usar uma chave somente quando ela está liberada para todas as redes de destino do conteúdo (`youtube`, `instagram`, `tiktok`, `facebook`, `twitter`); conteúdo sem rede é a área `sem_rede`, e chave sem áreas marcadas vale para todas.

#### Scenario: Chave restrita
- **WHEN** há chave de texto cadastrada, mas não liberada para a rede do conteúdo
- **THEN** a resposta é 400 pedindo a liberação em Hub de IA › Chaves de IA

#### Scenario: Salvar lista vazia
- **WHEN** `areas` é enviado como lista vazia
- **THEN** a resposta é 400; `null` significa todas as áreas

### Requirement: Teto mensal da conta e confirmação
O sistema MUST bloquear gerações pagas acima do teto mensal de IA em dólar (mês de Brasília; padrão US$ 5, ou `studio.capUsd` da organização) e SHALL pedir confirmação quando a estimativa passa de `confirmAboveUsd` (padrão US$ 0,10).

#### Scenario: Estimativa não cabe
- **WHEN** a estimativa é maior que o teto menos o gasto e o reservado
- **THEN** a resposta é 402 e informa que só o administrador altera o teto

#### Scenario: Pede confirmação
- **WHEN** a estimativa passa de `confirmAboveUsd` sem `confirm: true`
- **THEN** nada é chamado e a tela recebe o pedido de confirmação com valor em dólar e real

#### Scenario: Chave gratuita com teto cheio
- **WHEN** o teto está atingido e há uma chave de plano grátis na cadeia
- **THEN** as pagas são puladas e a gratuita pode ser usada

### Requirement: Limites em reais por IA e por área
O sistema SHALL aceitar limite mensal em reais por chave (`limitBrl`) e por área (`ai.areaLimits`), com vazio significando sem limite, e MUST conferir ambos antes de cada chamada paga; a tela avisa em 80% e em 100%.

#### Scenario: Limite estourado
- **WHEN** nenhuma chave liberada cabe nos limites
- **THEN** a resposta é 402 com o motivo por provedor

#### Scenario: Limite da chave da casa
- **WHEN** o limite de uma chave da casa é atingido
- **THEN** a conta recebe a mensagem sem o valor gasto, que soma outros clientes

### Requirement: Reserva com trava
O sistema MUST conferir e reservar o custo estimado dentro de uma trava no banco, contando como comprometido o que está no ar e o que os trabalhos na fila ainda devem gastar.

#### Scenario: Gerações simultâneas
- **WHEN** duas gerações disputam o mesmo saldo
- **THEN** a segunda enxerga a reserva da primeira

#### Scenario: Trava ocupada
- **WHEN** a trava não é obtida em cerca de 12 segundos
- **THEN** a resposta é 503 pedindo nova tentativa

### Requirement: Registro de uso e câmbio
O sistema SHALL gravar uma linha de uso por chamada a provedor, inclusive falhas, com custo estimado em dólar e em real pela PTAX de venda do dia guardada na linha; sem a consulta ao Banco Central usa a última cotação gravada e, sem nenhuma, `USD_BRL_FALLBACK` (ou 5,5).

#### Scenario: Relatório de uso
- **WHEN** a tela chama `GET /api/estudio/uso?de=AAAA-MM-DD&ate=AAAA-MM-DD`
- **THEN** recebe teto, gasto, totais por serviço, por rede, por dia e até 200 linhas
- **AND** sem datas o período é o mês corrente

### Requirement: Consumo e cota informada
O sistema SHALL mostrar pedidos, unidades e custo de hoje e do mês por chave, e MUST exibir barra de cota apenas com número do provedor (consulta gratuita no máximo a cada 5 minutos, válida por até 24 horas) ou com a cota mensal de voz (cadastrada na chave ou padrão do provedor).

#### Scenario: Consumo das chaves da casa
- **WHEN** quem chama `GET /api/estudio/consumo` não é administrador, ou está em "entrar como"
- **THEN** o campo `house` vem nulo

#### Scenario: Cota de voz esgotada
- **WHEN** a cota grátis de voz do mês acabou
- **THEN** o provedor não é chamado

### Requirement: Administração da plataforma
O sistema SHALL oferecer ao administrador, em `/api/admin/estudio`, as chaves da casa, a ordem padrão, o teto padrão, o valor de confirmação e, por cliente, teto, uso da casa, imagem/vídeo de IA, voz da casa e limite de caracteres de voz (1.000 a 100 milhões).

#### Scenario: Ajuste de um cliente
- **WHEN** o administrador envia `acao: "cliente"`
- **THEN** os campos são gravados na organização e auditados

### Requirement: Tela única do Hub
O sistema SHALL apresentar o Hub em `?view=hub-ia` com as abas `chaves` e `uso`, e MUST avisar quando não há chave de texto ativa.

#### Scenario: Sem chave de texto
- **WHEN** não há chave própria nem da casa para texto
- **THEN** a tela mostra o aviso e, para o dono, o botão de cadastro
