# Hub de IA

## Purpose
Reúne, fora de qualquer área, as chaves de IA e o gasto de IA da conta inteira (`?view=hub-ia`, abas `chaves` e `uso`): cadastro das chaves do cliente e da casa, quem pode usar cada chave (rede de destino do conteúdo), limites mensais em reais, plano grátis, cadeia de provedores com reserva de gasto e o consumo de cada API. As rotas continuam em `/api/estudio/chaves`, `/api/estudio/uso`, `/api/estudio/consumo` e `/api/admin/estudio`; a lógica está em `src/lib/studio/{catalog,keys,areas,chain,limits,cost,consumo,texto}.ts`. Criado em 07/12/2026 a partir dos commits 959c1e9 (ES-0182), 864af75 e 8aeb495 (ES-0183) e 2182b0c (ES-0185); incorpora os requisitos de chaves e de uso que estavam em `estudio-criacao`.

## Requirements

### Requirement: Hub no menu principal
O sistema SHALL mostrar "Hub de IA" no menu principal, com as abas "Chaves de IA" e "Uso e custos", o resumo de onde cada finalidade é usada (Estúdio e YouTube) e o aviso "Nenhuma chave de texto ativa." quando não há chave de texto própria nem da casa. Links antigos `?view=estudio&aba=chaves` e `?view=estudio&aba=uso` MUST abrir o Hub. O menu MUST exibir a etiqueta "80%" ou "limite" quando algum limite ou cota da conta estiver em alerta ou atingido. Nas telas que usam `HubText`, o trecho "Hub de IA › Chaves de IA" das mensagens MUST virar link para o Hub.

#### Scenario: Link antigo do Estúdio
- **WHEN** alguém abre `/?view=estudio&aba=uso`
- **THEN** a tela aberta é o Hub de IA na aba "Uso e custos"

#### Scenario: Membro sem chave de texto
- **WHEN** um membro abre o Hub e não há chave de texto ativa
- **THEN** o aviso pede para falar com o dono da conta e não mostra o botão de cadastro

### Requirement: Catálogo de provedores
O sistema SHALL aceitar chaves dos serviços `anthropic`, `google`, `openai`, `groq`, `openrouter`, `nvidia`, `elevenlabs`, `azure`, `googletts`, `runway`, `luma` e `kling`, cada um com finalidades, modelos e preços do catálogo (`src/lib/studio/catalog.ts`). `groq`, `openrouter` e `nvidia` MUST servir só para texto e usar endereços fixos no código. No OpenRouter, o pedido MUST levar o preço máximo do catálogo, para modelo grátis não cair em provedor pago. O cadastro MUST mostrar os avisos de termos de Google, Groq, OpenRouter e NVIDIA; o da NVIDIA avisa que o acesso é só para teste, e uma chave nova da NVIDIA começa na tela liberada só para "Sem rede definida".

#### Scenario: Cadastrar NVIDIA
- **WHEN** o dono abre o cadastro de uma chave nova da NVIDIA
- **THEN** a tela mostra o aviso "SÓ PARA TESTE" e vem marcada apenas a área "Sem rede definida"

### Requirement: Cadastro de chaves do cliente e da casa
O sistema SHALL guardar a chave cifrada (`CONTENTHUB_ENC_KEY`) e nunca devolvê-la: só `hasKey`, finalidades, modelos, campos não secretos, áreas, limite, plano grátis, gasto, consumo e último teste. `PUT /api/estudio/chaves` e `DELETE ?service=` MUST exigir dono e registrar auditoria ao salvar ou apagar chave; a casa usa `PUT /api/admin/estudio`. A chave MUST ter de 8 a 400 caracteres sem espaços e ao menos uma finalidade, e os campos extras MUST seguir o padrão do serviço. Trocar a chave MUST apagar o último teste e a última leitura de cota. Pedido sem chave, ordem, limites nem `freeFirst` MUST responder 400 "Nada para salvar.".

#### Scenario: Chave colada com espaço
- **WHEN** o dono salva uma chave contendo espaço
- **THEN** a resposta é 400 "A chave parece incompleta. Copie de novo, inteira e sem espaços."

#### Scenario: Membro tenta salvar
- **WHEN** um membro chama `PUT /api/estudio/chaves`
- **THEN** a resposta é 403 "Só o dono da conta pode fazer isso."

### Requirement: Testar chave
O sistema SHALL testar a chave só quando alguém clica, por `POST /api/estudio/chaves/testar` (dono) ou `PUT /api/admin/estudio` com `acao: "testar"` (administrador), com uma consulta de leitura que não gera nada, gravando o resultado em `lastTest`. Provedor sem consulta de teste (`nvidia`, `luma`) MUST devolver sucesso com o aviso de que a chave será conferida na primeira geração.

#### Scenario: Testar NVIDIA
- **WHEN** o dono testa a chave da NVIDIA
- **THEN** nenhum pedido é feito ao provedor e a mensagem diz que a chave será conferida na primeira geração

### Requirement: Quem pode usar cada chave
O sistema SHALL tratar como área a rede de DESTINO do conteúdo (`youtube`, `instagram`, `tiktok`, `facebook`, `twitter`) ou `sem_rede`, nunca a tela aberta. Chave com lista de áreas vazia vale para todas; com lista, MUST valer para TODAS as redes do conteúdo. Conteúdo ou chamada sem rede MUST contar como `sem_rede`. Salvar `areas: null` libera todas; lista vazia ou com área desconhecida MUST responder 400. Uma chave própria ativa e restrita MUST NOT ser substituída pela chave da casa do mesmo serviço.

#### Scenario: Post para duas redes
- **WHEN** o conteúdo é para Instagram e TikTok e a única chave de texto está liberada só para Instagram
- **THEN** a geração responde 400 "Nenhuma chave de IA para texto está liberada para Instagram e TikTok." com o caminho para liberar

#### Scenario: Nenhuma área marcada
- **WHEN** o dono salva a chave com `areas: []`
- **THEN** a resposta é 400 "Marque pelo menos uma área, ou escolha Todas as áreas."

### Requirement: Plano grátis e grátis primeiro
O sistema SHALL tratar uma chave como grátis (custo zero) só quando o dono marcou `freePlan` E o provedor oferece: serviços com cota de voz contada (`azure`, `googletts`) ou modelo de texto marcado como grátis no catálogo. Marcar plano grátis com modelo de texto pago MUST responder 400. Com `freeFirst` (ligado por padrão), as chaves grátis MUST ser tentadas antes das pagas, mantendo a ordem de preferência em cada grupo.

#### Scenario: Plano grátis com modelo pago
- **WHEN** o dono marca plano grátis numa chave do OpenRouter com o modelo pago
- **THEN** a resposta é 400 "O modelo de texto escolhido é pago. Escolha um modelo grátis ou desmarque o plano grátis."

### Requirement: Cadeia de provedores
O sistema SHALL tentar as chaves liberadas do cliente na ordem dele e depois as da casa (se `studio.useHouse` permite e o cliente não tem chave utilizável do mesmo serviço), respeitada a regra de grátis primeiro, passando à próxima em falha, tempo esgotado, falta de saldo ou resposta inválida. MUST pular sem chamar o provedor quando a cota grátis de voz acabou, quando o modelo não lê as imagens do pedido ou quando o pedido não cabe no modelo ou no limite por minuto do plano grátis. Nos textos, o tempo somado das tentativas MUST ser de até 280 s, reservando margem para a próxima chave. Cada chamada feita MUST virar linha de uso, inclusive as que falharam.

#### Scenario: Grátis falha e a próxima é cara
- **WHEN** a chave grátis falha, a próxima é paga, a estimativa passa de `confirmAboveUsd` e o pedido não veio confirmado
- **THEN** a chave paga não é chamada e a resposta pede confirmação começando com "A primeira IA não atendeu"

#### Scenario: Todas as chamadas falham
- **WHEN** ao menos um provedor foi chamado e nenhum respondeu
- **THEN** a resposta é 502 "Nenhum provedor de <finalidade> respondeu." com o motivo de cada tentativa

#### Scenario: Roteiro longo no Groq grátis
- **WHEN** o pedido mais a resposta não cabem em 8 mil tokens por minuto
- **THEN** o Groq é pulado sem chamada e a próxima chave liberada é tentada

### Requirement: Limites em reais com reserva
O sistema SHALL aceitar limite mensal em reais por chave (`limitBrl`) e por área (`areaLimits`), vazio significando sem limite, além do teto mensal da conta. Antes de cada chamada paga feita pela cadeia, MUST conferir teto, limite da chave e limite das áreas somando o gasto do mês de Brasília, as chamadas em andamento e os trabalhos na fila, e reservar a estimativa dentro de uma trava no banco. Conteúdo para duas redes MUST contar inteiro nas duas; linha antiga sem área conta em `sem_rede`. O limite da chave da casa soma todos os clientes e seu valor MUST NOT aparecer para a conta. Custo zero sempre cabe. O nível MUST ser `alerta` a partir de 80% e `atingido` a partir de 100%.

#### Scenario: Gerações simultâneas
- **WHEN** dois pedidos pagos chegam juntos e o saldo só comporta um
- **THEN** só um reserva o saldo; o outro tenta a próxima chave ou responde 402 com o limite que impediu

#### Scenario: Valor inválido
- **WHEN** o dono digita um limite que não é número
- **THEN** a resposta é 400 "Confira o limite em reais. Ex.: 50 ou 50,00. Vazio = sem limite."

### Requirement: Teto mensal e confirmação de custo
O teto mensal SHALL ser o da organização (`studio.capUsd`) ou o padrão da plataforma (US$ 5), alterado só pelo administrador, e estimativa acima de `confirmAboveUsd` (padrão US$ 0,10) MUST pedir confirmação. Com o teto atingido, chave paga MUST NOT ser chamada; chave grátis continua funcionando.

#### Scenario: Teto atingido com chave grátis
- **WHEN** o teto do mês foi atingido e existe chave grátis liberada para a rede
- **THEN** a geração segue pela chave grátis

### Requirement: Uso e custos
O sistema SHALL gravar em `AiUsage` finalidade, serviço, modelo, unidades, número de pedidos, custo estimado em dólar e em real (PTAX de venda guardada na linha), sucesso, tipo do erro, se a chave era da casa, áreas, trabalho, projeto e autor. `GET /api/estudio/uso?de=&ate=` (`org`) MUST usar dias de Brasília, por padrão o mês corrente, e devolver teto, gasto, reserva, saldo, cotação, o agrupado por provedor, as 200 linhas mais recentes e a divisão por rede (`byArea`) e por dia (`byDay`). Data fora de `AAAA-MM-DD` ou final anterior à inicial MUST responder 400.

#### Scenario: Datas invertidas
- **WHEN** o pedido traz `ate` anterior a `de`
- **THEN** a resposta é 400 "A data final vem depois da inicial."

### Requirement: Consumo de cada API
O sistema SHALL mostrar por chave os pedidos, unidades, falhas e custo de hoje e do mês, contados pelo ContentHub. O "hoje" MUST seguir o fuso da cota do provedor quando definido no catálogo (Google no Pacífico, OpenRouter em UTC) e Brasília nos demais. A barra "usado de limite" MUST aparecer só com número informado pelo provedor há menos de 24 h e ainda não renovado, ou com a cota mensal de voz. `GET /api/estudio/consumo` (`org`) MUST consultar de graça OpenRouter, ElevenLabs e Runway no máximo uma vez a cada 5 minutos por chave, sem travar se falharem; o Groq é lido dos cabeçalhos das respostas. O consumo das chaves da casa MUST ir só para o administrador fora do "entrar como".

#### Scenario: Provedor não informa cota
- **WHEN** a chave é de um provedor de texto sem leitura de cota
- **THEN** a tela mostra só a contagem do ContentHub, sem barra

#### Scenario: Dono pede o consumo
- **WHEN** um dono que não é administrador chama `GET /api/estudio/consumo`
- **THEN** `house` vem `null`
