# Hub de IA

## Purpose
Centraliza as chaves de IA da conta (por finalidade: texto, voz, imagem, vídeo e música), quem pode usar cada chave (redes de destino), limites em reais (por IA, por área e o teto mensal da conta), a preferência por modelos grátis, a cadeia de provedores com fallback, o consumo de cada chave e o relatório de uso e custos. Provedores do catálogo: Anthropic, Google (Gemini e Veo), OpenAI, Groq, OpenRouter, NVIDIA, ElevenLabs, Azure Speech, Google Cloud TTS, Runway, Luma e Kling. A plataforma mantém também as chaves "da casa". Telas em `/?view=hub-ia&aba=chaves|uso`. Rotas: `/api/estudio/chaves`, `/api/estudio/chaves/testar`, `/api/estudio/consumo`, `/api/estudio/uso`, `/api/admin/estudio`. Código: `src/lib/hub-ia.ts`, `src/lib/studio/{catalog,keys,chain,limits,cost,consumo,consumo-spec,areas,providers}.ts`; modelos `ApiCredential` e `AiUsage`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Chave cifrada e nunca devolvida
A chave do provedor MUST ser gravada cifrada com AES-256-GCM (variável `CONTENTHUB_ENC_KEY`) e nunca voltar para a tela; a resposta SHALL trazer só se há chave, finalidades, modelo por finalidade, campos extras não secretos, áreas, limite, plano grátis e o último teste. Há um registro por serviço por organização.

#### Scenario: Listar chaves
- **WHEN** um membro abre `GET /api/estudio/chaves`
- **THEN** cada chave vem com `hasKey` e sem o valor da chave, e da casa só se informa quais finalidades estão cobertas

#### Scenario: Chave malformada
- **WHEN** o dono cola uma chave com espaço ou com menos de 8 caracteres
- **THEN** a rota responde 400 "A chave parece incompleta. Copie de novo, inteira e sem espaços."

### Requirement: Só o dono altera chaves e limites
Salvar, apagar e testar chaves da organização, a ordem de preferência, `freeFirst` e os limites por área MUST exigir o papel de dono da organização, e cada alteração SHALL ser auditada.

#### Scenario: Membro tenta salvar chave
- **WHEN** um membro sem papel de dono chama `PUT /api/estudio/chaves`
- **THEN** o acesso é recusado

#### Scenario: Pedido vazio
- **WHEN** o dono envia `PUT` sem serviço, ordem ou limites
- **THEN** a rota responde 400 "Nada para salvar."

### Requirement: Quem pode usar cada chave
Cada chave SHALL ter a lista de redes de destino liberadas (YouTube, Instagram, TikTok, Facebook, X e "sem rede definida"); lista vazia vale para todas as áreas. Uma geração MUST usar só chaves liberadas para TODAS as redes de destino do conteúdo, e conteúdo sem rede conta como "sem rede definida", não como passe livre.

#### Scenario: Post para duas redes
- **WHEN** o conteúdo vai para Instagram e TikTok e a chave só libera Instagram
- **THEN** essa chave não entra na cadeia

#### Scenario: Salvar nenhuma área
- **WHEN** o dono envia `areas: []`
- **THEN** a rota responde 400 pedindo ao menos uma área ou "Todas as áreas"

### Requirement: Cadeia de provedores com fallback
Para cada finalidade, o servidor SHALL tentar primeiro as chaves próprias na ordem do cliente e depois, se a conta permite (`studio.useHouse`), as chaves da casa na ordem da plataforma, apenas de serviços em que o cliente não tem chave própria; falha, tempo esgotado, falta de saldo ou pedido grande demais para o modelo passam para a próxima, e cada tentativa fica registrada no uso.

#### Scenario: Primeiro provedor falha
- **WHEN** a primeira chave de texto responde erro de limite por minuto
- **THEN** a tentativa é gravada com `ok: false` e a próxima chave é chamada

#### Scenario: Nenhuma chave liberada
- **WHEN** há chave de texto cadastrada mas nenhuma liberada para a rede do conteúdo
- **THEN** o erro diz "Nenhuma chave de IA para texto está liberada para ..." e aponta Hub de IA › Chaves de IA

### Requirement: Grátis primeiro
Com `freeFirst` ligado (padrão), as chaves de uso grátis SHALL vir antes das pagas na cadeia. Uma chave só é grátis quando o dono marcou "plano grátis" E o provedor oferece (cota mensal contada pelo sistema, ou modelo de texto grátis); marcar plano grátis com modelo de texto pago MUST ser recusado. Uso grátis custa zero, mas aparece no uso.

#### Scenario: Plano grátis com modelo pago
- **WHEN** o dono marca plano grátis numa chave cujo modelo de texto é pago
- **THEN** a rota responde 400 pedindo um modelo grátis ou desmarcar o plano grátis

### Requirement: Limites em reais e reserva antes da chamada
Antes de cada chamada paga, o servidor MUST conferir e reservar o custo estimado, dentro de uma trava no banco, contra o teto mensal da conta, o limite mensal da chave (`limitBrl`) e o limite de cada área de destino; trabalhos na fila também contam como reservado. Aviso em 80% e atingido em 100%; limite zero já está atingido.

#### Scenario: Limite da IA estourado
- **WHEN** o gasto do mês da chave mais a reserva passa do `limitBrl`
- **THEN** a chave é pulada com o motivo "não cabe no limite desta IA"

#### Scenario: Limite da chave da casa
- **WHEN** a chave da casa atingiu o seu limite somando todos os clientes
- **THEN** o motivo mostrado à conta é "limite do mês da chave da casa atingido", sem revelar o valor

### Requirement: Teto mensal e confirmação
O teto mensal em dólar (padrão da plataforma 5, ou o do cliente definido pelo administrador) MUST barrar novas gerações pagas e é conferido a cada chamada paga; gerações com estimativa acima de `confirmAboveUsd` (padrão 0,10) SHALL pedir confirmação explícita. Chave grátis não é barrada pelo teto.

#### Scenario: Teto atingido
- **WHEN** o gasto do mês chegou ao teto
- **THEN** chamadas pagas respondem 402 dizendo que novas gerações ficam bloqueadas até o mês virar ou o administrador aumentar o teto

### Requirement: Uso registrado com custo estimado
Cada chamada a provedor, inclusive a que falhou, SHALL gravar uma linha de uso com finalidade, serviço, modelo, unidades, custo estimado em dólar pela tabela do catálogo e em real pela PTAX de venda do dia do Banco Central (guardada por dia; sem rede usa a última, e sem nenhuma usa `USD_BRL_FALLBACK` ou 5,5), se a chave é da casa, redes de destino, trabalho e projeto.

#### Scenario: Chamada que falhou
- **WHEN** um provedor não responde a tempo
- **THEN** a linha de uso é gravada com `ok: false`, tipo do erro e o que chegou a consumir

### Requirement: Relatório de uso e custos
`GET /api/estudio/uso` SHALL devolver, para o período em dias de Brasília (`de`/`ate` no formato AAAA-MM-DD, padrão o mês corrente), o teto e o gasto do mês, totais por finalidade, serviço e modelo, as 200 linhas mais recentes e a divisão por rede e por dia.

#### Scenario: Data inválida
- **WHEN** `de` vem como "01/12/2026"
- **THEN** a rota responde 400 "Use datas no formato AAAA-MM-DD."

### Requirement: Consumo e cota de cada chave
O consumo de cada chave SHALL contar pedidos, falhas, falhas por limite, unidades e custo do dia (no fuso em que a cota do provedor vira) e do mês, a partir das linhas de uso do ContentHub; barra de cota só aparece com número real: leitura gratuita do provedor (no máximo uma a cada 5 minutos por chave, válida por 24 horas e descartada se a cota já virou) ou a cota mensal de voz. As chaves da casa somando todos os clientes só aparecem para o administrador fora do "entrar como".

#### Scenario: Leitura recente
- **WHEN** duas telas pedem `GET /api/estudio/consumo` no mesmo minuto
- **THEN** o provedor é consultado uma vez só

### Requirement: Testar chave só quando clicam
"Testar chave" SHALL fazer uma consulta de leitura ao provedor apenas quando alguém clica e guardar o resultado em `lastTest`; provedor sem consulta gratuita de teste documentada MUST responder que a chave será conferida na primeira geração.

#### Scenario: Teste de chave da NVIDIA
- **WHEN** o dono testa uma chave de provedor sem teste gratuito
- **THEN** a resposta diz que a chave será conferida na primeira geração

### Requirement: Administração da plataforma
`/api/admin/estudio` MUST ser exclusiva do administrador e SHALL permitir definir o teto padrão (até 10.000) e o valor de confirmação (até 1.000), a ordem padrão da casa, salvar, apagar e testar chaves da casa e, por cliente, teto próprio, uso das chaves da casa, liberação de imagem/vídeo de IA, voz da casa e limite de caracteres de voz (1.000 a 100 milhões); toda ação é auditada.

#### Scenario: Valor de teto inválido
- **WHEN** o administrador envia teto negativo
- **THEN** a rota responde 400 pedindo para conferir o valor

#### Scenario: Ação desconhecida
- **WHEN** `acao` não é `config`, `chave`, `apagar_chave`, `testar` nem `cliente`
- **THEN** a rota responde 400 "Ação desconhecida."
