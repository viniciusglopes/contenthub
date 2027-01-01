# Estúdio: Carrossel

## Purpose
Gera a arte de carrosséis (slides 1080x1350) a partir de um roteiro conferido por schema e pelas regras do setor do kit de marca, oferece a pré-visualização de um slide com o kit que está na tela e salva o resultado como post em rascunho. O desenho é feito pelo motor de arte em Python + Pillow (pasta `estudio/` na raiz, `render.py`), chamado como processo filho. Rotas: `POST /api/estudio/carrossel` e `POST /api/estudio/previa`. Código: `src/lib/studio/studio.ts`, `script.ts`, `engine.ts`, `sectors.ts`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Conferência do roteiro de carrossel
Todo roteiro de carrossel MUST passar por `validateCarousel` antes de virar arte, venha da IA ou da mão do usuário: modelo visual conhecido (`editorial`, `pergunta_resposta`, `lista_numerada`), de 3 a 10 slides na ordem capa, conteúdo..., chamada final, limites de caracteres por campo, legenda de 80 a 1800 caracteres e de 3 a 8 hashtags.

#### Scenario: Roteiro fora das regras
- **WHEN** o roteiro tem 2 slides ou o primeiro slide não é `capa`
- **THEN** a rota responde 422 com "O roteiro precisa de ajuste:" seguido de até 6 problemas encontrados

#### Scenario: Slide de conteúdo sem texto
- **WHEN** um slide depois da capa vem sem `texto`
- **THEN** o problema "slide N: falta o texto" entra na lista e nada é desenhado

### Requirement: Termos vetados e travessão
A conferência MUST recusar termos vetados pela regra da casa (travessão em qualquer setor) e pelo setor do kit (`geral` ou `odontologia`), além de asterisco de ênfase fora do título, mais de um destaque por título e os símbolos `< > { } \`.

#### Scenario: Setor odontologia com preço
- **WHEN** o kit está no setor `odontologia` e um slide contém "desconto"
- **THEN** o roteiro é recusado com o motivo "preço, pagamento ou vantagem comercial"

#### Scenario: Travessão no texto
- **WHEN** qualquer campo contém "—"
- **THEN** o roteiro é recusado com o motivo "travessão (use vírgula ou ponto)"

### Requirement: Gerar a arte sem chamar IA
A ação `gerar` de `POST /api/estudio/carrossel` SHALL desenhar os slides pelo motor de arte sem chamar nenhum provedor de IA e devolver as mídias como soltas da organização, a legenda final (legenda + assinatura nome/profissão/registro + nota do setor + hashtags), os textos alternativos e as pendências que bloqueiam aprovação.

#### Scenario: Carrossel gerado
- **WHEN** um membro envia `{ project, script }` válido e o kit tem nome e @
- **THEN** recebe as mídias JPEG dos slides, o relatório do motor (contraste mínimo, corpo mínimo, ocupação), `caption`, `alts` e `blockers`

#### Scenario: Kit sem nome ou @
- **WHEN** o kit do projeto não tem nome ou @ do Instagram
- **THEN** a rota responde 400 "Preencha o nome e o @ no Kit de marca antes de gerar."

### Requirement: Erros de layout viram mensagem de tela
O motor de arte MUST devolver erro em vez de arte ruim, e o servidor SHALL traduzir `TextoNaoCabe`, `ContrasteInsuficiente`, `GlifoAusente` e `ErroLayout` em mensagens 422 de ajuste; falha interna ou saída ilegível do motor vira erro sem detalhe para o usuário.

#### Scenario: Texto não cabe
- **WHEN** o motor responde `{ ok: false, tipo: "TextoNaoCabe" }`
- **THEN** o usuário vê "Um texto não coube na arte (...). Encurte esse trecho e gere de novo." com status 422

#### Scenario: Motor demora demais
- **WHEN** o processo do motor passa do tempo máximo
- **THEN** o processo é encerrado e a rota responde 504 pedindo para tentar de novo

### Requirement: Motor isolado
O motor de arte SHALL rodar como processo filho sem shell, recebendo um único JSON pela entrada padrão, com ambiente reduzido (PATH, HOME=/tmp, LANG) e sem que texto do usuário vire argumento de linha de comando; o caminho vem de `ESTUDIO_DIR` e o interpretador de `ESTUDIO_PYTHON` (padrão `python3`).

#### Scenario: Chamada ao motor
- **WHEN** o servidor desenha um carrossel
- **THEN** executa `render.py` com `{ op: "carrossel", kit, roteiro, saida }` na entrada padrão e lê um JSON da saída padrão

### Requirement: Espaço de mídia e limpeza
A geração MUST conferir a cota de espaço de mídia da organização antes de desenhar e, se algo falhar no meio, SHALL apagar as mídias já criadas e a pasta temporária.

#### Scenario: Espaço cheio
- **WHEN** o espaço usado pela organização já atingiu a cota
- **THEN** a rota responde 413 dizendo que o espaço de mídia está cheio

### Requirement: Salvar como post em rascunho
A ação `salvar` SHALL criar o post sempre com status `draft`, origem `estudio`, formato `carrossel`, agendado para o dia seguinte às 09:00 (Brasília), com as mídias na ordem enviada, as redes escolhidas (padrão Instagram) e as pendências do kit gravadas como `blockers`; publicar depende da aprovação já existente.

#### Scenario: Slides mudaram
- **WHEN** a quantidade de mídias enviada difere da quantidade de slides do roteiro
- **THEN** a rota responde 409 "Gere a arte de novo antes de salvar: os slides mudaram."

#### Scenario: Rascunho criado
- **WHEN** roteiro e mídias conferem
- **THEN** o post é criado em rascunho com o conteúdo slide a slide e o texto alternativo de cada um, e a rota responde 201

### Requirement: Pré-visualização de um slide
`POST /api/estudio/previa` SHALL desenhar um único slide (exemplo ou o do usuário) com o kit do formulário ainda não salvo e devolver um PNG com `Cache-Control: no-store`, sem guardar nada; o slide do usuário MUST passar pela mesma conferência do roteiro.

#### Scenario: Slide do usuário com termo vetado
- **WHEN** a prévia recebe um slide com termo vetado pelo setor
- **THEN** responde 422 apenas com os problemas daquele slide

#### Scenario: Prévia de exemplo
- **WHEN** a prévia é pedida só com `tipo: "cta"`
- **THEN** devolve o PNG do slide de exemplo de chamada final desenhado com o kit da tela
