# Hub de IA: chaves, quem pode usar, limites e consumo

## Purpose
Descreve o Hub de IA do ContentHub: as chaves de IA por serviço (da conta do cliente e da casa/plataforma), as áreas que podem usar cada chave, os limites em reais com reserva e trava, a preferência por chave grátis, a cadeia de provedores com fallback, o registro de uso/consumo e o teste de chave.
Criado em 24/12/2026 a partir do código da main (commit db1f39e).
Fontes principais: `src/lib/hub-ia.ts`, `src/lib/studio/{areas,limits,chain,providers,keys,consumo,consumo-spec,cost,catalog}.ts`, `src/app/api/estudio/{chaves,consumo,uso}`, `src/app/api/admin/estudio`, `src/app/api/api-credentials`, `src/models/{ApiCredential,AiUsage,Platform}.ts`.

## Requirements

### Requirement: Chave de IA gravada criptografada e nunca devolvida
O sistema SHALL gravar a chave de IA criptografada (AES-256-GCM com a variável `CONTENTHUB_ENC_KEY`, via `encrypt` de `src/lib/crypto`) e MUST NOT devolver a chave para a tela; a resposta pública (`publicKey` em `keys.ts`) traz apenas serviço, se está ativa, se tem chave (`hasKey`), finalidades, modelos, campos extras não secretos, áreas, limite em reais, plano grátis e o último teste.

#### Scenario: Listar chaves da conta
- **WHEN** um usuário da organização faz `GET /api/estudio/chaves`
- **THEN** cada chave vem com `hasKey` verdadeiro/falso e sem o valor da chave nem seus últimos caracteres
- **AND** das chaves da casa só se informa quais finalidades estão cobertas (`house`) e as áreas liberadas das que estão em uso (`houseAreas`)

### Requirement: Uma chave por serviço por organização, validada ao salvar
O sistema SHALL manter no máximo uma `ApiCredential` por serviço por organização (índice único `organization+service`) e MUST validar no `saveKey`: serviço do catálogo (`anthropic`, `google`, `openai`, `groq`, `openrouter`, `nvidia`, `elevenlabs`, `azure`, `googletts`, `runway`, `luma`, `kling`), chave com 8 a 400 caracteres e sem espaços, ao menos uma finalidade suportada pelo serviço, modelo existente no catálogo, campos extras obrigatórios preenchidos e no padrão.

#### Scenario: Chave colada com espaço
- **WHEN** o dono envia `PUT /api/estudio/chaves` com `apiKey` contendo espaço ou com menos de 8 caracteres
- **THEN** a resposta é erro 400 "A chave parece incompleta..."

#### Scenario: Chave nova zera o estado lido
- **WHEN** uma nova `apiKey` é gravada para um serviço que já tinha chave
- **THEN** o último teste, a leitura de cota (`reading`) e `readTried` são zerados

#### Scenario: Primeira gravação sem chave
- **WHEN** o serviço ainda não tem chave gravada e o corpo não traz `apiKey`
- **THEN** a resposta é erro 400 "Cole a chave do provedor."

### Requirement: Permissões das chaves do cliente
O sistema SHALL permitir ler chaves, consumo e uso a qualquer usuário da organização (acesso `org`), e MUST restringir salvar, apagar e testar chaves de IA ao dono/gestor da conta (acesso `owner`, `session.canManage`), registrando auditoria (`estudio.chave_salva`, `estudio.chave_apagada`, `estudio.limites`).

#### Scenario: Membro tenta apagar chave de IA pela rota genérica
- **WHEN** um usuário sem `canManage` chama `DELETE /api/api-credentials?service=<serviço do catálogo>` de uma chave que tem finalidades (`purposes`)
- **THEN** a resposta é 403 "Só o dono da conta altera chaves de IA."

#### Scenario: Credencial genérica fora do Hub
- **WHEN** um membro usa `POST /api/api-credentials` para um serviço que não é chave de IA cuidada pelo Hub
- **THEN** a credencial é criada/atualizada, campos em branco mantêm o valor já gravado, e a resposta nunca traz os valores secretos (só `credentialsFilled`)

### Requirement: Chaves da casa só para o administrador
O sistema SHALL gerenciar as chaves da casa (`HouseCredential`), a ordem padrão por finalidade, o teto padrão (`capUsd`, máx. 10.000) e o valor que pede confirmação (`confirmAboveUsd`, máx. 1.000) apenas pela rota `/api/admin/estudio` com acesso `admin`; o consumo das chaves da casa MUST aparecer só para administrador fora do "entrar como" (`session.isAdmin && !session.impersonating`).

#### Scenario: Não administrador acessa a rota da plataforma
- **WHEN** um usuário sem `isAdmin` chama `/api/admin/estudio`
- **THEN** a resposta é 404 "Não encontrado."

#### Scenario: Administrador em "entrar como"
- **WHEN** o administrador está impersonando um cliente e abre `GET /api/estudio/consumo`
- **THEN** `house` vem `null` e os limites da casa não entram na lista de limites

### Requirement: Liga/desliga por cliente definido pelo administrador
O sistema SHALL permitir ao administrador, via `PUT /api/admin/estudio` com `acao: "cliente"`, definir por organização `studio.capUsd` (vazio = padrão), `studio.useHouse`, `studio.aiVisuals`, `studio.houseVoice` e `studio.voiceCharsCap` (inteiro entre 1.000 e 100 milhões, ou vazio); a chave da casa MUST NOT ser usada quando `useHouse` é falso, e as vozes na nuvem da casa (`azure`, `googletts`) só valem quando `houseVoice` é verdadeiro.

#### Scenario: Conta sem permissão de voz da casa
- **WHEN** a conta tem `studio.houseVoice` diferente de `true` e só existe chave da casa do Azure
- **THEN** `houseAllowed` recusa a chave e ela não entra na cadeia de voz

#### Scenario: Limite de voz fora da faixa
- **WHEN** o administrador envia `voiceCharsCap` igual a 500
- **THEN** a resposta é 400 pedindo de 1.000 a 100 milhões

### Requirement: Áreas de uso de cada chave
O sistema SHALL tratar como área a rede de destino do conteúdo (`youtube`, `instagram`, `tiktok`, `facebook`, `twitter`) ou `sem_rede` quando o conteúdo não tem rede; uma chave com lista de áreas vazia vale para todas, e com lista MUST servir apenas se incluir TODAS as áreas do conteúdo (`allows` em `areas.ts`).

#### Scenario: Post para duas redes
- **WHEN** um conteúdo é para Instagram e TikTok e a chave está liberada só para Instagram
- **THEN** a chave não entra na cadeia daquele conteúdo

#### Scenario: Salvar chave com nenhuma área
- **WHEN** o dono envia `areas: []`
- **THEN** a resposta é 400 "Marque pelo menos uma área, ou escolha Todas as áreas."; `areas: null` significa todas as áreas

### Requirement: Cadeia de provedores com fallback em sequência
O sistema SHALL montar a cadeia por finalidade (`resolveChain` em `chain.ts`) com as chaves ativas do cliente na ordem de preferência dele (`ai.chains`) e depois as chaves da casa na ordem da plataforma, incluindo a da casa apenas quando o cliente não tem chave própria do mesmo serviço; `runChain` MUST tentar na ordem e passar à próxima chave quando uma falha, estoura o tempo, está sem saldo, não cabe no limite ou não comporta o pedido.

#### Scenario: Chave própria restrita não é trocada pela da casa
- **WHEN** a conta tem chave própria do serviço X restrita a YouTube e a casa tem chave do mesmo serviço X
- **THEN** para conteúdo do Instagram nenhuma das duas chaves do serviço X é usada

#### Scenario: Todas falham
- **WHEN** todas as chaves foram chamadas e falharam
- **THEN** o erro 502 lista cada tentativa com o motivo (ex.: "limite de pedidos por minuto atingido") e cada tentativa fica gravada em `AiUsage` com `ok: false`

#### Scenario: Nenhuma chave cadastrada ou liberada
- **WHEN** não existe chave para a finalidade
- **THEN** o erro 400 diz "Nenhuma chave de IA para <finalidade> está cadastrada", ou "...está liberada para <áreas>" quando existe mas não para aquelas áreas

### Requirement: Grátis primeiro
O sistema SHALL, por padrão (`ai.freeFirst` diferente de `false`), colocar na cadeia as chaves de uso grátis antes das pagas; uma chave só conta como grátis quando o dono marcou `freePlan` e o serviço tem cota grátis (`freeQuota`) ou, para texto, o modelo escolhido é marcado `free` no catálogo; chamada com chave grátis MUST ter custo estimado zero.

#### Scenario: Plano grátis com modelo pago
- **WHEN** o dono marca `freePlan` numa chave de texto cujo modelo escolhido é pago (serviço sem `freeQuota`)
- **THEN** a resposta é 400 "O modelo de texto escolhido é pago..."

#### Scenario: Pedido grande demais para o plano grátis
- **WHEN** o texto pedido não cabe nos tokens por minuto do plano grátis (`freeTpm`)
- **THEN** a chave é pulada com o motivo "pedido grande demais para o plano grátis" e a próxima é tentada

### Requirement: Teto mensal da conta
O sistema SHALL aplicar um teto mensal em dólar por organização (`studio.capUsd`, ou o padrão da plataforma `capUsd`, padrão 5) contado no mês de Brasília; com o teto atingido, chamadas pagas MUST ser bloqueadas (402) até o mês virar ou o administrador aumentar, sem bloquear chaves grátis, e a paga só cede a vez se ainda houver uma grátis depois.

#### Scenario: Teto estourado com chave grátis disponível
- **WHEN** o gasto do mês já alcançou o teto e a cadeia tem uma chave paga seguida de uma grátis
- **THEN** a paga é pulada com "teto do mês atingido" e a grátis é chamada

#### Scenario: Geração que pede confirmação
- **WHEN** a estimativa passa de `confirmAboveUsd` (padrão US$ 0,10) e a geração não foi confirmada
- **THEN** a chave paga é pulada ("paga, espera a sua confirmação") e quem chama recebe `NeedsConfirm` com o valor

### Requirement: Limites em reais por chave e por área com reserva e trava
O sistema SHALL aceitar limite mensal em reais por chave (`limitBrl`) e por área (`ai.areaLimits`), validados por `parseBrl` (vazio = sem limite, máx. 1.000.000); antes de cada chamada paga MUST conferir e reservar (`AiReserve`) o custo estimado dentro de uma trava no banco (`AiLock`, `_id` "ia-reserva", 15 s), contando o gasto do mês, as reservas vivas e o que falta gastar dos trabalhos na fila.

#### Scenario: Duas gerações ao mesmo tempo
- **WHEN** duas gerações pagas disputam o mesmo saldo
- **THEN** a conferência e a reserva de cada uma acontecem dentro da trava, e a segunda vê a reserva da primeira

#### Scenario: Trava ocupada por muito tempo
- **WHEN** a trava não é obtida em cerca de 12 segundos
- **THEN** a resposta é 503 "Muitas gerações com IA ao mesmo tempo..."

#### Scenario: Limite da chave da casa atingido
- **WHEN** o limite da chave da casa (que soma todos os clientes) não comporta a chamada
- **THEN** o motivo exibido é "limite do mês da chave da casa atingido", sem mostrar valores agregados de outros clientes

#### Scenario: Aviso de limite
- **WHEN** o gasto chega a 80% do limite
- **THEN** o nível do limite é `alerta`; a partir de 100% (ou limite zero) é `atingido`

### Requirement: Registro de uso por chamada
O sistema SHALL gravar uma linha `AiUsage` por chamada a provedor, inclusive as que falharam, com finalidade, serviço, modelo, unidades, custo estimado em dólar pela tabela do catálogo e em reais pela PTAX de venda do dia (cotação gravada na linha), se a chave era da casa, as áreas (`sem_rede` quando vazio) e o trabalho; o custo de um trabalho MUST ser somado em `StudioJob.spentUsd`.

#### Scenario: Cotação indisponível
- **WHEN** o Banco Central não responde
- **THEN** usa-se a última cotação guardada; sem nenhuma, `USD_BRL_FALLBACK` ou 5,5

### Requirement: Consumo e relatório de uso
O sistema SHALL expor em `GET /api/estudio/consumo` a contagem de pedidos, falhas, limitados, unidades e custo por chave (hoje no fuso do provedor e no mês de Brasília), consultando de graça o saldo/cota dos provedores que oferecem (`READERS`: OpenRouter, ElevenLabs, Runway) no máximo uma vez a cada 5 minutos por chave; leitura com mais de 24 h ou cuja cota já virou MUST NOT virar barra de uso. `GET /api/estudio/uso` aceita `de`/`ate` no formato AAAA-MM-DD (dias de Brasília), padrão o mês corrente.

#### Scenario: Data inválida no relatório
- **WHEN** chamam `/api/estudio/uso?de=24/12/2026`
- **THEN** a resposta é 400 "Use datas no formato AAAA-MM-DD."

#### Scenario: Data final antes da inicial
- **WHEN** `ate` é anterior a `de`
- **THEN** a resposta é 400 "A data final vem depois da inicial."

#### Scenario: Cota de voz na nuvem esgotada
- **WHEN** uma chave Azure ou Google TTS atingiu a cota grátis do mês (campo `monthlyChars` da chave ou o padrão do provedor; na chave da casa vale também `studio.voiceCharsCap` da conta, o mais apertado)
- **THEN** a chave nem é chamada e a cadeia passa para a próxima com "cota grátis do mês esgotada"

### Requirement: Testar chave só quando alguém clica
O sistema SHALL executar o teste de chave (`POST /api/estudio/chaves/testar`, ou `acao: "testar"` na rota admin para a casa) apenas sob demanda, com uma consulta de leitura ao provedor (lista de modelos, vozes ou saldo) com tempo-limite de 12 s, gravando `lastTest` com resultado e mensagem de até 200 caracteres; provedor sem consulta gratuita documentada MUST retornar ok com aviso de que a chave será conferida na primeira geração.

#### Scenario: Chave recusada no teste
- **WHEN** o provedor responde com erro de autenticação
- **THEN** o resultado é `ok: false` com "O provedor recusou a chave. Confira se copiou inteira e se ela está ativa."

### Requirement: Mapa de onde a IA é usada e links do Hub
O sistema SHALL abrir o Hub em `/?view=hub-ia&aba=chaves|uso` e reconhecer os links antigos `?view=estudio&aba=chaves|uso`; a finalidade `musica` MUST NOT ter provedor (não aparece em `AI_USES`), e `hasAi` só considera chave da casa onde a conta não tem chave própria do mesmo serviço.

#### Scenario: Link antigo do Estúdio
- **WHEN** alguém abre `?view=estudio&aba=uso`
- **THEN** `isOldHubLink` reconhece o link como do Hub de IA
