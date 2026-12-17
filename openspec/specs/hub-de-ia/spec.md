# Hub de IA

## Purpose
Reúne as chaves de IA da conta (por provedor e finalidade: texto, voz, imagem, vídeo), as chaves "da casa" mantidas pela plataforma, quem pode usar cada chave por área (rede de destino do conteúdo), os limites em reais (por IA, por área e o teto mensal da conta), a ordem de preferência com grátis primeiro e fallback em sequência, e o registro de custo e consumo de cada chamada. As telas ficam em `/?view=hub-ia&aba=chaves|uso`.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Catálogo de provedores e finalidades
O sistema SHALL aceitar apenas os provedores do catálogo (`src/lib/studio/catalog.ts`): anthropic, google, openai, groq, openrouter, nvidia, elevenlabs, azure, googletts, runway, luma e kling, cada um com as finalidades e modelos listados, sendo o primeiro modelo de cada finalidade o padrão.

#### Scenario: Provedor desconhecido
- **WHEN** o dono salva uma chave com `service` fora do catálogo em `PUT /api/estudio/chaves`
- **THEN** o sistema responde 400 com "Escolha o provedor."

#### Scenario: Modelo fora da lista
- **WHEN** a chave tem um modelo gravado que não está na lista da finalidade
- **THEN** a cadeia usa o modelo padrão (o primeiro da lista) daquele provedor e finalidade

### Requirement: Chave guardada criptografada e nunca devolvida
O sistema MUST gravar a chave de API criptografada (AES-256-GCM com `CONTENTHUB_ENC_KEY`) e MUST NOT devolvê-la para a tela; a resposta traz só `hasKey`, finalidades, modelos, campos extras não secretos, áreas, `limitBrl`, `freePlan` e o último teste.

#### Scenario: Listar chaves
- **WHEN** um membro da organização chama `GET /api/estudio/chaves`
- **THEN** cada chave vem sem o valor da chave, com `hasKey`, o gasto do mês em reais (`spentBrl`) e o consumo (`use`)
- **AND** das chaves da casa só se informa quais finalidades estão cobertas (`house`) e as áreas liberadas (`houseAreas`)

#### Scenario: Chave colada com espaço ou incompleta
- **WHEN** a chave enviada tem menos de 8 ou mais de 400 caracteres, ou contém espaço
- **THEN** o sistema responde 400 "A chave parece incompleta. Copie de novo, inteira e sem espaços."

#### Scenario: Chave nova zera o teste e a leitura
- **WHEN** o dono troca a chave de um provedor
- **THEN** o último teste e a leitura de cota guardada são apagados, porque eram da chave anterior

### Requirement: Permissões das chaves da conta
O sistema SHALL permitir ler chaves, consumo e uso a qualquer membro da organização (`route("org")`) e MUST restringir salvar, apagar e testar chaves ao dono (`route("owner")`), registrando auditoria (`estudio.chave_salva`, `estudio.chave_apagada`, `estudio.limites`).

#### Scenario: Membro tenta salvar
- **WHEN** um membro sem permissão de gestão chama `PUT /api/estudio/chaves`
- **THEN** o pedido é recusado pela camada de rotas

#### Scenario: Nada para salvar
- **WHEN** o dono chama o PUT sem `service`, `chains`, `areaLimits` nem `freeFirst`
- **THEN** o sistema responde 400 "Nada para salvar."

### Requirement: Validação do cadastro da chave
O sistema MUST exigir ao menos uma finalidade marcada, aceitar só modelos e finalidades do catálogo do provedor e conferir os campos extras do provedor (ex.: `region` obrigatória no Azure, `voiceId` da ElevenLabs, `monthlyChars` com 4 a 10 dígitos).

#### Scenario: Sem finalidade
- **WHEN** `purposes` vem vazio ou só com finalidades que o provedor não atende
- **THEN** o sistema responde 400 "Marque para que a chave serve."

#### Scenario: Campo obrigatório faltando
- **WHEN** a chave do Azure é salva sem região
- **THEN** o sistema responde 400 pedindo para preencher o campo "Região"

### Requirement: Testar chave só por clique
O sistema SHALL testar uma chave apenas quando alguém clica em "Testar chave" (`POST /api/estudio/chaves/testar`, ou `acao: "testar"` no admin), fazendo uma consulta de leitura gratuita com tempo máximo de 12 segundos e gravando `lastTest` com no máximo 200 caracteres de mensagem.

#### Scenario: Provedor sem consulta de teste
- **WHEN** o provedor não tem consulta gratuita de teste (NVIDIA, Luma)
- **THEN** o resultado é ok com o aviso de que a chave será conferida na primeira geração

#### Scenario: Chave recusada
- **WHEN** o provedor recusa a chave no teste
- **THEN** o resultado é `ok: false` com mensagem amigável, sem expor a chave

### Requirement: Quem pode usar cada chave por área
O sistema MUST permitir que cada chave seja liberada para todas as áreas (lista vazia) ou só para algumas áreas (youtube, instagram, tiktok, facebook, twitter, sem_rede), e só usar numa geração a chave liberada para TODAS as redes de destino do conteúdo; conteúdo sem rede conta como área `sem_rede`.

#### Scenario: Lista de áreas vazia
- **WHEN** o dono envia `areas: []`
- **THEN** o sistema responde 400 "Marque pelo menos uma área, ou escolha Todas as áreas."
- **AND** para liberar todas, o dono envia `areas: null`

#### Scenario: Post para duas redes
- **WHEN** um conteúdo vai para Instagram e TikTok e a chave está liberada só para Instagram
- **THEN** essa chave não entra na cadeia daquela geração

#### Scenario: Chave existe mas não está liberada
- **WHEN** há chave para a finalidade, mas nenhuma liberada para a área
- **THEN** o erro (400) diz que nenhuma chave está liberada para a área e aponta para Hub de IA › Chaves de IA
- **AND** sem nenhuma chave cadastrada, o erro diz que falta cadastrar

### Requirement: Chaves da casa
O sistema SHALL usar as chaves da casa (`HouseCredential`, ativas) depois das chaves da conta, apenas para serviços em que a conta não tem chave própria e somente se o administrador não desligou `studio.useHouse`; voz na nuvem da casa (azure, googletts) MUST exigir `studio.houseVoice` ligado para a conta.

#### Scenario: Conta com chave própria restrita
- **WHEN** a conta tem chave própria de um serviço restrita a outra área
- **THEN** a chave da casa do mesmo serviço não a substitui

#### Scenario: Casa desligada
- **WHEN** o administrador desliga `useHouse` para o cliente
- **THEN** a cadeia usa só as chaves da conta e `house` vem vazio na tela

### Requirement: Ordem de preferência e grátis primeiro
O sistema SHALL ordenar as chaves pela ordem da conta (`ai.chains` por finalidade), depois as da casa pela ordem da plataforma, e, com `ai.freeFirst` ligado (padrão), MUST colocar as chaves de uso grátis antes das pagas.

#### Scenario: Grátis primeiro desligado
- **WHEN** o dono salva `freeFirst: false`
- **THEN** a cadeia segue só a ordem de preferência, sem puxar as grátis para a frente

### Requirement: Plano grátis da chave
O sistema SHALL considerar uma chamada grátis (custo zero) só quando o dono marcou `freePlan` E o provedor oferece: cota grátis de voz (azure, googletts) ou modelo de texto marcado como grátis (Google Gemini, Groq, OpenRouter `:free`, NVIDIA). O sistema MUST recusar plano grátis com modelo de texto pago.

#### Scenario: Plano grátis com modelo pago
- **WHEN** o dono marca `freePlan` numa chave cujo modelo de texto escolhido é pago
- **THEN** o sistema responde 400 "O modelo de texto escolhido é pago. Escolha um modelo grátis ou desmarque o plano grátis."

#### Scenario: Pedido grande demais para o plano grátis
- **WHEN** o pedido de texto não cabe no limite de tokens por minuto do plano grátis (Groq: 8.000) ou no máximo de saída do modelo
- **THEN** a chave é pulada sem chamada ("pedido grande demais para o plano grátis") e a próxima é tentada

#### Scenario: Pedido com imagem para modelo que não lê imagem
- **WHEN** o pedido tem imagens e o modelo é marcado como `noImages`
- **THEN** a chave é pulada com "este modelo não lê imagens"

### Requirement: Fallback em sequência
O sistema SHALL tentar as chaves da cadeia na ordem; se uma falhar, estourar o tempo, estiver sem saldo ou não couber no limite, MUST tentar a próxima, registrando cada tentativa (provedor, modelo, se é da casa, ok, tempo, erro) sem nunca incluir a chave na mensagem.

#### Scenario: Todos falham
- **WHEN** todas as chaves chamadas falham
- **THEN** o sistema responde 502 "Nenhum provedor de <finalidade> respondeu", com o motivo de cada tentativa

#### Scenario: Nenhuma pôde ser chamada
- **WHEN** nenhuma chave chegou a ser chamada (limites, cota ou tempo)
- **THEN** o sistema responde 402 dizendo que nenhuma IA liberada para a área pode ser usada agora

#### Scenario: Próxima é paga acima do valor de confirmação
- **WHEN** a geração foi pedida sem confirmação e a chave que sobrou é paga com estimativa acima de `confirmAboveUsd`
- **THEN** o sistema não chama e devolve pedido de confirmação dizendo que a primeira IA não atendeu e a próxima é paga

### Requirement: Teto mensal da conta
O sistema MUST bloquear novas gerações pagas quando o gasto do mês (mês de Brasília) atinge o teto da conta (`studio.capUsd`, ou o padrão da plataforma, US$ 5), e só o administrador altera o teto; a chave grátis não é segurada pelo teto.

#### Scenario: Teto atingido
- **WHEN** o gasto do mês já atingiu o teto e a próxima chave é paga sem nenhuma grátis depois
- **THEN** o sistema responde 402 "O teto mensal de IA desta conta foi atingido"

#### Scenario: Estimativa não cabe no saldo
- **WHEN** a estimativa de uma geração passa do que sobra do teto (descontado o reservado por trabalhos na fila)
- **THEN** o sistema responde 402 explicando teto, usado, reservado e custo estimado

#### Scenario: Confirmação de custo
- **WHEN** a estimativa passa de `confirmAboveUsd` (padrão US$ 0,10) e o pedido não veio confirmado
- **THEN** o sistema devolve `needsConfirm: true` com o custo em dólar e reais

### Requirement: Limites em reais por IA e por área
O sistema SHALL aceitar limite mensal em reais por chave (`limitBrl`) e por área (`ai.areaLimits`), vazio = sem limite, valor até R$ 1.000.000 com duas casas, e MUST conferir antes de cada chamada paga que gasto do mês + reservado + estimativa cabe em cada limite.

#### Scenario: Limite inválido
- **WHEN** o dono digita um limite que não é número em reais
- **THEN** o sistema responde 400 "Confira o limite em reais. Ex.: 50 ou 50,00. Vazio = sem limite."

#### Scenario: Limite da IA estourado
- **WHEN** a chamada não cabe no limite da chave
- **THEN** a chave é pulada com o motivo "não cabe no limite desta IA" e a próxima é tentada

#### Scenario: Limite da chave da casa
- **WHEN** o limite da chave da casa (que soma todos os clientes) é atingido
- **THEN** a mensagem para a conta é só "limite do mês da chave da casa atingido", sem mostrar o valor

#### Scenario: Aviso de nível
- **WHEN** o gasto chega a 80% do limite
- **THEN** o limite aparece como "alerta", e em 100% (ou limite zero) como "atingido"

### Requirement: Reserva com trava contra gerações simultâneas
O sistema MUST conferir e reservar o custo estimado dentro de uma trava no banco (`AiLock`, 15 s) e gravar a reserva (`AiReserve`) até o fim da chamada, contando também o saldo ainda não gasto dos trabalhos na fila; a reserva é liberada só depois de gravar o uso.

#### Scenario: Trava ocupada por muito tempo
- **WHEN** a trava não é obtida em 12 segundos
- **THEN** o sistema responde 503 "Muitas gerações com IA ao mesmo tempo. Tente de novo em alguns segundos."

#### Scenario: Trabalho inteiro
- **WHEN** um trabalho com várias chamadas é criado
- **THEN** a soma das linhas precisa caber em cada IA e nas áreas, senão o sistema responde 402 apontando o limite

### Requirement: Registro de uso e custo
O sistema MUST gravar uma linha de uso (`AiUsage`) a cada chamada, inclusive as que falham, com finalidade, provedor, modelo, unidades, pedidos, custo estimado em dólar pelo catálogo e em reais pela PTAX de venda do dia (Banco Central, guardada por dia; sem resposta, a última guardada ou `USD_BRL_FALLBACK`), áreas, trabalho e projeto; no plano grátis o custo é zero e o uso aparece igual.

#### Scenario: Resposta cortada
- **WHEN** o provedor devolve resposta cortada ou vazia após consumir tokens
- **THEN** o que foi consumido é registrado e a chamada conta como falha

### Requirement: Consumo por API
O sistema SHALL mostrar por chave os pedidos, falhas, falhas por limite do provedor, unidades e custo de hoje (dia no fuso do provedor: Google no Pacífico, OpenRouter em UTC, demais em Brasília) e do mês, e só mostrar barra de cota com número real: leitura do provedor (válida por 24 h e antes de virar) ou cota mensal de voz.

#### Scenario: Atualizar leituras
- **WHEN** a tela chama `GET /api/estudio/consumo`
- **THEN** o sistema consulta de graça OpenRouter, ElevenLabs e Runway no máximo uma vez a cada 5 minutos por chave, com tempo de 5 s, e falha não trava nada

#### Scenario: Chaves da casa só para o administrador
- **WHEN** quem chama é administrador fora do "entrar como"
- **THEN** a resposta também traz o consumo das chaves da casa (somando todos os clientes); para os demais, `house` é null

### Requirement: Relatório de uso e custos
O sistema SHALL devolver em `GET /api/estudio/uso` o teto, o gasto, os grupos por finalidade/provedor/modelo, as últimas 200 linhas e o uso por área e por dia no período `de`/`ate` (dias de Brasília, padrão o mês corrente).

#### Scenario: Data inválida
- **WHEN** `de` ou `ate` não está no formato AAAA-MM-DD
- **THEN** o sistema responde 400 "Use datas no formato AAAA-MM-DD."

#### Scenario: Período invertido
- **WHEN** a data final é anterior à inicial
- **THEN** o sistema responde 400 "A data final vem depois da inicial."

### Requirement: Administração da plataforma
O sistema SHALL permitir só ao administrador (`GET/PUT /api/admin/estudio`) gerenciar chaves da casa, a ordem padrão, o teto padrão (até US$ 10.000), o valor de confirmação (até US$ 1.000) e, por cliente, teto, `useHouse`, `aiVisuals`, `houseVoice` e `voiceCharsCap` (1.000 a 100 milhões de caracteres), com auditoria.

#### Scenario: Ação desconhecida
- **WHEN** o PUT chega com `acao` fora de config, chave, apagar_chave, testar e cliente
- **THEN** o sistema responde 400 "Ação desconhecida."

#### Scenario: Não administrador
- **WHEN** um usuário que não é administrador chama a rota
- **THEN** o sistema responde 404 "Não encontrado."
