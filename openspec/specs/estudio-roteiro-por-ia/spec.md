# Estúdio: Roteiro por IA

## Purpose
Gera, com um provedor de texto do Hub de IA, sugestões de temas, roteiros de carrossel e roteiros de Reel a partir do kit de marca e das regras do setor. O roteiro à mão continua funcionando sem IA. Rota: `POST /api/estudio/roteiro`. Código: `src/lib/studio/studio.ts` (`generateScript`, `estimateFor`), `script.ts` (prompts e validação), `texto.ts` (`askText`, `confirmOf`). Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Tipos de roteiro
A rota SHALL aceitar apenas `tipo` igual a `temas`, `carrossel` ou `reel` e MUST exigir tema com pelo menos 4 caracteres para carrossel e Reel.

#### Scenario: Tipo desconhecido
- **WHEN** o pedido chega com `tipo: "video"`
- **THEN** a rota responde 400 "Diga o que gerar."

#### Scenario: Tema curto
- **WHEN** o pedido é de carrossel com tema "oi"
- **THEN** a rota responde 400 "Diga o tema do post."

### Requirement: Parâmetros normalizados
O servidor SHALL limitar a quantidade de slides pedida a 3..10 (padrão 7), a de cenas a 2..8 (padrão 5) e usar o modelo visual `editorial` quando o pedido não traz um modelo conhecido.

#### Scenario: Slides fora do intervalo
- **WHEN** o pedido traz `slides: 25`
- **THEN** o prompt pede 10 slides e a validação espera 10

### Requirement: Dado do usuário não vira instrução
Os prompts MUST levar o texto do usuário (tema, objetivo) e os dados do kit como dado em bloco JSON, com as regras só na mensagem de sistema.

#### Scenario: Tema com instrução embutida
- **WHEN** o tema contém um pedido para ignorar as regras
- **THEN** ele entra apenas como valor do bloco de dados e a resposta ainda passa pela mesma validação

### Requirement: Estimativa e confirmação antes de gerar
Antes de chamar a IA, o servidor MUST estimar o custo na primeira chave liberada para as redes de destino que cabe nos limites e passar pelo teto mensal; acima do valor de confirmação da plataforma SHALL responder 409 com `needsConfirm`, a mensagem e as estimativas em dólar e real, e só gerar com `confirm: true`.

#### Scenario: Geração acima do valor de confirmação
- **WHEN** a estimativa passa de `confirmAboveUsd` e o pedido não traz `confirm: true`
- **THEN** a rota responde 409 com `needsConfirm: true`, `message`, `estimateUsd` e `estimateBrl`

#### Scenario: Sem chave de texto
- **WHEN** a conta não tem nenhuma chave de texto cadastrada
- **THEN** a rota responde 400 dizendo para cadastrar em Hub de IA › Chaves de IA "ou escreva o roteiro à mão"

### Requirement: Validação da resposta e segunda chance
A resposta do modelo MUST passar pelo mesmo schema e regras do roteiro à mão; se vier fora das regras, o servidor SHALL pedir uma segunda vez ao mesmo provedor informando o motivo, desde que a nova reserva de custo caiba nos limites, e, se falhar de novo, passar para a próxima chave da cadeia.

#### Scenario: Primeira resposta inválida
- **WHEN** o provedor devolve um roteiro com termo vetado
- **THEN** o servidor repete o pedido ao mesmo provedor com o motivo da recusa e valida de novo

#### Scenario: Temas aproveitáveis
- **WHEN** o pedido é de temas
- **THEN** só ficam frases de 8 a 120 caracteres sem termo vetado nem símbolos, no máximo 8; com menos de 3 o resultado é inválido

### Requirement: Fallback que pede confirmação
Quando a primeira IA (em geral a grátis) falha e a próxima é paga acima do valor de confirmação, o servidor SHALL transformar isso no pedido de confirmação de sempre, explicando que a primeira IA não atendeu.

#### Scenario: Grátis falhou e a próxima é paga
- **WHEN** a chave grátis falha e a seguinte custaria acima de `confirmAboveUsd`
- **THEN** a rota responde 409 com a mensagem "A primeira IA não atendeu (...)" e a estimativa

### Requirement: Resultado informa quem respondeu
O resultado SHALL trazer o provedor que respondeu (serviço, modelo e se a chave é da casa) e a lista de tentativas com sucesso ou motivo de falha.

#### Scenario: Roteiro gerado
- **WHEN** a geração termina bem
- **THEN** a resposta traz `script` (ou `themes`), `provider` e `attempts`
