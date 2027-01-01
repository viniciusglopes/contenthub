# Estúdio: Kit de marca, arquivos e Padrões de vídeo

## Purpose
Guarda, por projeto, o kit de marca que o Estúdio usa para escrever (tom, público, setor) e desenhar (paleta, par de fontes, logo, assinatura com registro profissional), os arquivos de apoio (logo e trilha) e os Padrões de vídeo do Reel com cenas. Rotas: `/api/estudio/kit`, `/api/estudio/arquivo`, `/api/estudio/padroes`, `/api/estudio/padroes/[id]`. Código: `src/lib/studio/kit.ts`, `kitspec.ts`, `sectors.ts`, `cenas.ts` (padrões), `cenas-spec.ts`; modelos `BrandKit` e `VideoTemplate`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Um kit por projeto e organização
O sistema SHALL manter no máximo um kit por projeto dentro da organização; sem kit salvo, `GET /api/estudio/kit` MUST devolver um kit em branco com o nome do projeto, paleta padrão, par de fontes `serifa` e setor `geral`.

#### Scenario: Projeto sem kit
- **WHEN** um membro abre o kit de um projeto que nunca foi salvo
- **THEN** recebe `saved: false` com o nome do projeto preenchido

#### Scenario: Projeto de outra organização
- **WHEN** o `project` não pertence à organização da sessão
- **THEN** o kit não é lido nem gravado

### Requirement: Campos aceitos do navegador
Ao salvar, o servidor MUST aceitar só os campos do kit com tamanhos máximos, exigir o nome, normalizar o @ (letras, números, ponto e sublinhado, até 30) e recusar os símbolos `< > { } \`.

#### Scenario: Sem nome
- **WHEN** o kit é salvo sem `name`
- **THEN** a rota responde 400 "Diga o nome que assina as peças."

#### Scenario: @ inválido
- **WHEN** o @ tem espaço ou hífen
- **THEN** a rota responde 400 dizendo os caracteres aceitos

### Requirement: Paleta legível
A paleta MUST ter quatro cores hexadecimais, contraste mínimo de 7:1 entre texto e fundo claro e 4,5:1 entre texto e cor de apoio.

#### Scenario: Contraste baixo
- **WHEN** o texto sobre o fundo tem contraste 3,2:1
- **THEN** a rota responde 400 informando o contraste e o mínimo de 7:1

### Requirement: Pendências do kit
O kit SHALL listar pendências; falta de nome, @ e, em setor que exige registro, do registro profissional e da profissão são bloqueantes e vão gravadas nos posts gerados como impedimento de aprovação (não impedem a geração); oferta e público são avisos não bloqueantes.

#### Scenario: Odontologia sem CRO
- **WHEN** o setor é `odontologia` e o registro está vazio
- **THEN** a pendência bloqueante do registro aparece e entra em `blockers` dos posts gerados

### Requirement: Logo e trilha
`POST /api/estudio/arquivo` SHALL aceitar `tipo=logo` (imagem convertida para PNG até 900x450, gravada no kit e substituindo o logo anterior) ou `tipo=trilha` (MP3 ou M4A, conferido pelo conteúdo, só áudio, de 1 segundo a 10 minutos), até 8 MB, dentro da cota de espaço e na pasta da organização. Apagar MUST atingir só arquivos da organização guardados por esta rota e desvincular o logo do kit.

#### Scenario: Trilha em formato errado
- **WHEN** o arquivo de trilha não é MP3 nem M4A
- **THEN** a rota responde 415 "A trilha precisa ser MP3 ou M4A."

#### Scenario: Arquivo grande
- **WHEN** o arquivo passa de 8 MB
- **THEN** a rota responde 413 "O arquivo é grande demais (limite de 8 MB)."

### Requirement: Padrões de vídeo conferidos
Todo padrão de vídeo MUST ser o resultado de `validateSettings` (tema de base, voz, cores, fontes, legenda, gancho, corte, categorias com peso, trilha, duração alvo, chamada, estrutura e guia da IA dentro de `TEMPLATE_LIMITS`); campo inválido SHALL responder 400 "O padrão precisa de ajuste:" com a lista.

#### Scenario: Velocidade fora do limite
- **WHEN** o padrão traz velocidade de voz 50
- **THEN** a rota responde 400 com o problema na lista

### Requirement: Nome único e padrão principal
O nome do padrão MUST ter de 2 a 60 caracteres e ser único no projeto; o primeiro padrão do projeto SHALL nascer como principal, marcar outro como principal desmarca os demais e apagar o principal promove o mais antigo restante.

#### Scenario: Nome repetido
- **WHEN** um padrão é criado com nome já existente no projeto
- **THEN** a rota responde 409 "Já existe um padrão com esse nome neste projeto."

#### Scenario: Apagar o principal
- **WHEN** o padrão principal é apagado e existem outros
- **THEN** o mais antigo passa a ser o principal

### Requirement: Salvar como padrão a partir de um vídeo
A criação com `fromJob` SHALL copiar as configurações de um trabalho `reel_cenas` do mesmo projeto e da mesma organização; sem `fromJob`, a base vem do kit (par `serifa` usa o tema `sereno`, os outros `impacto`, com a cor de destaque do kit).

#### Scenario: Trabalho de outro projeto
- **WHEN** `fromJob` aponta para um vídeo de outro projeto
- **THEN** a rota responde "Vídeo" não encontrado
