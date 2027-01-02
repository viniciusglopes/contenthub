# YouTube: canais e vídeos

## Purpose
Planejamento e produção de canais do YouTube dentro de um projeto (ES-0177): a ficha do canal (nicho, concorrente, identidade, palavras-chave, ritmo e calendário de 30 dias) e os vídeos como cartões que passam por títulos, gancho, roteiro, briefing de thumbnail, checklist de monetização e Pronto. Os textos podem ser gerados pela IA (mesma cadeia de provedores de texto do Estúdio, com teto, confirmação de custo e registro de uso) ou escritos à mão, com histórico de versões. Código em src/lib/youtube/**, src/models/YouTube.ts, src/components/youtube/** e rotas src/app/api/youtube/canais/** e src/app/api/youtube/videos/**. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Canais por projeto isolados por organização
O sistema SHALL listar e criar canais (YtChannel) somente dentro de um projeto da organização da sessão, recusando projeto de outra organização, e MUST limitar a 10 canais em planejamento por projeto. Excluir canal SHALL exigir papel de dono e apaga também os vídeos do canal.

#### Scenario: Limite de canais por projeto
- **WHEN** um membro tenta criar o 11º canal num projeto
- **THEN** o sistema responde 400 com "Este projeto já tem 10 canais em planejamento."

#### Scenario: Canal de outra organização
- **WHEN** alguém pede GET /api/youtube/canais/:id com o id de um canal de outra organização
- **THEN** o sistema responde que o canal não foi encontrado

#### Scenario: Excluir canal
- **WHEN** o dono exclui um canal
- **THEN** os vídeos do canal são apagados e as thumbnails enviadas do concorrente perdem a marca `keep` para a limpeza de órfãos

### Requirement: Ficha do canal salva num só botão com validação
O sistema SHALL salvar a ficha pelo PUT do canal, normalizando os campos, e MUST recusar nota de nicho fora de 0 a 50 e frequência fora de 1 a 7 vídeos por semana; tom de voz aceita até 3 itens, palavras-chave até 5 e dias da semana só os da lista (seg a dom). A ficha em texto (FICHA DO CANAL) SHALL ir no topo de todo pedido à IA, e o progresso conta 11 itens preenchidos.

#### Scenario: Nota de nicho inválida
- **WHEN** o PUT envia `nicheScore` igual a 60
- **THEN** o sistema responde 400 "A nota do nicho vai de 0 a 50."

#### Scenario: Edição à mão de texto de etapa
- **WHEN** o PUT envia `identityText` diferente do texto atual
- **THEN** o texto novo é gravado com origem "manual" e o anterior vai para o histórico (até 20 versões)

### Requirement: Nota do nicho com até 3 candidatos
A etapa "nicho" da IA SHALL avaliar cada nicho isoladamente e guardá-lo como candidato, e MUST recusar nicho com menos de 8 caracteres e um quarto candidato diferente dos já existentes. Escolher o vencedor (`winner`) SHALL copiar nicho, nota, risco e ângulo do candidato para a ficha.

#### Scenario: Quarto nicho
- **WHEN** já existem 3 candidatos e se pede a nota de um nicho novo
- **THEN** o sistema responde 400 "Já são 3 nichos na comparação. Tire um para avaliar outro."

### Requirement: Concorrente pela YouTube Data API ou lista manual
O sistema SHALL buscar os 10 vídeos mais vistos do concorrente pela YouTube Data API v3 quando a organização tem chave do serviço youtube e, sem chave, MUST responder 400 orientando colar a lista à mão. A lista manual SHALL aceitar até 10 linhas e thumbnails como arquivos de imagem da própria organização ou endereços de i.ytimg.com. A análise "concorrente" da IA MUST exigir nome e ao menos 3 vídeos.

#### Scenario: Sem chave do YouTube
- **WHEN** se pede POST /api/youtube/canais/:id/concorrente sem chave youtube cadastrada
- **THEN** o sistema responde 400 pedindo para colar a lista dos 10 vídeos à mão ou cadastrar a chave em Configurações › APIs

#### Scenario: Análise sem thumbnails
- **WHEN** a análise do concorrente roda sem nenhuma thumbnail legível
- **THEN** a resposta traz o aviso de que a parte de thumbnail é suposição a partir dos títulos

### Requirement: Etapas do canal dependem do nicho
As etapas "identidade", "palavras" e "calendario" MUST exigir nicho escolhido; a identidade SHALL passar nome, posicionamento, tom, público e série para a ficha; as palavras-chave SHALL vir com aviso de que buscas mensais são estimativa.

#### Scenario: Identidade sem nicho
- **WHEN** se pede a etapa "identidade" com a ficha sem nicho
- **THEN** o sistema responde 400 "Escolha o nicho primeiro (passo 1)."

### Requirement: Calendário de 30 dias vira cartões sem apagar trabalho
Ao gerar o calendário, o sistema SHALL substituir apenas os vídeos em "ideia" sem nenhum texto de etapa, MUST preservar vídeos já trabalhados e SHALL respeitar o limite de 60 vídeos por canal, calculando a data de cada cartão a partir da data de início do canal quando houver.

#### Scenario: Regenerar calendário
- **WHEN** o calendário é gerado de novo num canal com um vídeo em "roteiro"
- **THEN** esse vídeo continua e os cartões novos entram depois dele

### Requirement: Vídeos criados à mão com limites
Criar vídeo à mão SHALL exigir título provisório com ao menos 4 caracteres e MUST recusar quando o canal já tem 60 vídeos; o dia, quando informado, fica entre 1 e 30.

#### Scenario: Título curto
- **WHEN** se cria vídeo com `workingTitle` de 3 letras
- **THEN** o sistema responde 400 "Escreva a ideia ou o título provisório."

### Requirement: Etapas do vídeo com IA e situação que só avança
A IA de vídeo SHALL gerar as etapas titulos, gancho, roteiro e thumbnail com a ficha e as etapas anteriores no contexto, e a situação do cartão MUST apenas avançar na ordem ideia, titulos, gancho, roteiro, thumbnail, checklist, pronto quando um texto é gravado. Gerar títulos SHALL preencher o título escolhido se ainda vazio.

#### Scenario: Ficha quase vazia
- **WHEN** se gera uma etapa de vídeo com menos de 4 itens da ficha preenchidos
- **THEN** a resposta traz o aviso de que o texto sai genérico

### Requirement: Confirmação de custo da IA
Todo pedido de IA do módulo SHALL estimar o custo e, acima do valor de confirmação configurado, MUST responder 409 com `needsConfirm` e só gerar com `confirm: true`. Resposta fora do formato SHALL ganhar uma segunda tentativa no mesmo provedor dizendo o que faltou.

#### Scenario: Acima do valor de confirmação
- **WHEN** a estimativa passa do valor configurado e o pedido não traz `confirm: true`
- **THEN** o sistema responde 409 com `needsConfirm`, mensagem e estimativa em dólar e real, sem gerar

### Requirement: Pronto só com checklist inteiro e roteiro
Marcar um vídeo como "pronto" MUST exigir os 8 itens do checklist de monetização marcados e o roteiro escrito, respondendo 409 com o que falta; desmarcar um item de um vídeo Pronto SHALL devolvê-lo para "checklist". Quem marcou o checklist e quando ficam gravados.

#### Scenario: Pronto sem roteiro
- **WHEN** se pede `status: "pronto"` num vídeo sem roteiro
- **THEN** o sistema responde 409 "Ainda não dá para marcar Pronto. Falta: o roteiro ainda não foi escrito..."

#### Scenario: Desmarcar item
- **WHEN** um item do checklist é desmarcado num vídeo Pronto
- **THEN** a situação volta para "checklist"
