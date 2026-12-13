# YouTube: planejamento e produção do canal

## Purpose
Planeja e produz canais do YouTube por projeto (`?view=youtube`): ficha do canal, nota do nicho, concorrente, identidade, palavras-chave e calendário de 30 dias; depois cada vídeo passa por títulos, gancho, roteiro, briefing da thumbnail e checklist. Rotas em `/api/youtube/canais/**` e `/api/youtube/videos/**`, lógica em `src/lib/youtube/` e modelos `YtChannel` e `YtVideo`. A ligação com o canal real e o envio de vídeo estão em `youtube-conexao-google`. Criado em 07/12/2026 a partir dos commits 58e6728 e c6210fc (ES-0177), atualizado até 2182b0c.

## Requirements

### Requirement: Canais por projeto
O sistema SHALL listar (`GET /api/youtube/canais?project=`), criar, ler e editar canais com acesso `org`, sempre da organização da sessão, com no máximo 10 por projeto. `DELETE /api/youtube/canais/{id}` MUST exigir dono e apagar também os vídeos planejados do canal. Projeto, canal ou vídeo de outra organização MUST responder 404.

#### Scenario: Décimo primeiro canal
- **WHEN** o projeto já tem 10 canais e o usuário cria outro
- **THEN** a resposta é 400 "Este projeto já tem 10 canais em planejamento."

#### Scenario: Membro apaga canal
- **WHEN** um membro chama `DELETE /api/youtube/canais/{id}`
- **THEN** a resposta é 403

### Requirement: Ficha do canal
O sistema SHALL guardar nicho, nota (0 a 50), risco, ângulo, concorrente e lacuna, nome, posicionamento, até 3 adjetivos de tom, tom a evitar, espectador, série, até 5 palavras-chave, frequência (1 a 7 por semana), dias, data de início, narração e regras. A ficha em texto MUST entrar nos pedidos à IA sem a pessoa colar, e o progresso MUST contar 11 itens.

#### Scenario: Frequência inválida
- **WHEN** o usuário salva `perWeek` igual a 8
- **THEN** a resposta é 400 "A frequência vai de 1 a 7 vídeos por semana."

### Requirement: Geração com a cadeia de texto
As etapas com IA SHALL usar a finalidade `texto` do Hub de IA com a área `youtube`, o teto, os limites e a confirmação de custo da conta. Precisando confirmar, MUST responder 409 com `needsConfirm`, mensagem e estimativa, e só gerar com `confirm: true`. Resposta fora do formato MUST ganhar uma segunda tentativa na mesma IA, se couber no limite. A IA de demonstração (`YT_DEMO_AI`) MUST NOT ligar em produção.

#### Scenario: Chave liberada só para Instagram
- **WHEN** a única chave de texto está liberada só para Instagram e o usuário gera uma etapa do YouTube
- **THEN** a resposta é 400 dizendo que nenhuma chave de texto está liberada para YouTube

### Requirement: Nota do nicho
A etapa `nicho` SHALL dar nota de 1 a 10 a cinco fatores (monetização, demanda, concorrência, longevidade e produção), com total somado pelo sistema, veredito, maior risco, ângulo e faixa de CPM marcada como ESTIMATIVA. MUST comparar até 3 nichos por canal, e escolher o vencedor copia nicho, nota, risco e ângulo para a ficha.

#### Scenario: Quarto nicho
- **WHEN** já existem 3 nichos na comparação e o usuário avalia um quarto
- **THEN** a resposta é 400 "Já são 3 nichos na comparação. Tire um para avaliar outro."

### Requirement: Concorrente
`POST /api/youtube/canais/{id}/concorrente` SHALL trazer os 10 vídeos mais vistos pela YouTube Data API com a chave da organização ou da casa (cerca de 102 unidades da cota). Sem chave MUST responder 400 orientando a colar a lista à mão. A etapa `concorrente` MUST exigir o nome e ao menos 3 vídeos, envia à IA as thumbnails que abrirem e grava a lacuna na ficha.

#### Scenario: Thumbnails indisponíveis
- **WHEN** nenhuma thumbnail do concorrente abre
- **THEN** a análise é gerada com o aviso de que a parte de thumbnail é suposição a partir dos títulos

### Requirement: Identidade, palavras-chave e calendário
As etapas `identidade`, `palavras` e `calendario` SHALL exigir nicho definido. Identidade e palavras-chave MUST preencher a ficha; volume de busca MUST vir marcado como ESTIMATIVA. Um calendário novo MUST substituir só os vídeos em "Ideia" sem texto, preservar os já trabalhados e respeitar o limite de 60 vídeos por canal, calculando a data quando há data de início.

#### Scenario: Refazer o calendário
- **WHEN** o usuário gera outro calendário e um vídeo já tem roteiro
- **THEN** esse vídeo é mantido e só os vídeos intocados são trocados

#### Scenario: Sem nicho
- **WHEN** o usuário gera a identidade sem nicho na ficha
- **THEN** a resposta é 400 "Escolha o nicho primeiro (passo 1)."

### Requirement: Etapas do vídeo
Cada vídeo SHALL ter as situações `ideia`, `titulos`, `gancho`, `roteiro`, `thumbnail`, `checklist` e `pronto`, e gerar ou escrever uma etapa MUST avançar a situação, nunca recuar. Títulos MUST trazer ao menos 8 opções; roteiro gerado por IA MUST ter ao menos 600 palavras. O texto de cada etapa é editável e guarda até 20 versões anteriores, com autor e origem (`ia` ou `manual`).

#### Scenario: Editar roteiro à mão
- **WHEN** o usuário altera e salva o texto do roteiro
- **THEN** o texto anterior vai para o histórico e o atual fica com origem `manual`

### Requirement: Pronto só com checklist completo
Marcar `pronto` SHALL exigir os 8 itens do checklist e o roteiro escrito; faltando algo MUST responder 409 com o que falta. Desmarcar um item de um vídeo pronto MUST devolvê-lo para `checklist`.

#### Scenario: Checklist incompleto
- **WHEN** o usuário marca `pronto` com itens faltando
- **THEN** a resposta é 409 "Ainda não dá para marcar Pronto. Falta: ..."
