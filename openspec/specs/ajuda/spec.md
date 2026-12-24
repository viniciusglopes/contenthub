# Ajuda do ContentHub

## Purpose
Descreve a Ajuda: artigos e guias de tela gerados de `docs/ajuda/*.md` e `docs/ajuda/telas/*.md` (`src/lib/help`), o popup "?" de cada tela (`src/components/help`) e a lista "Primeiros passos" com o andamento real do projeto (`/api/ajuda/checklist`).
Criado em 24/12/2026 a partir do código da main (commit db1f39e).

## Requirements

### Requirement: Conteúdo igual para todos os clientes
O sistema SHALL servir os artigos e guias de tela a partir do arquivo gerado `src/lib/help/content.generated.ts` (produzido por `scripts/build-help.mjs`), com o mesmo conteúdo para todas as organizações, e MUST exigir login (rotas `org`).

#### Scenario: Lista de artigos
- **WHEN** um usuário logado chama `GET /api/ajuda`
- **THEN** recebe todos os artigos visíveis para ele, com o texto completo (a busca é feita na tela)

#### Scenario: Sem login
- **WHEN** alguém sem sessão chama qualquer rota `/api/ajuda`
- **THEN** a resposta é 401

### Requirement: Artigos e telas de administrador ocultos
O sistema MUST mostrar artigos e guias de tela marcados `admin` somente ao administrador da plataforma.

#### Scenario: Usuário comum pede artigo de administrador
- **WHEN** quem não é administrador chama `GET /api/ajuda/[id]` com o id de um artigo `admin`
- **THEN** a resposta é 404 "Artigo", igual a um artigo que não existe

#### Scenario: Guias de tela
- **WHEN** quem não é administrador chama `GET /api/ajuda/telas`
- **THEN** os guias de telas de administrador não vêm na lista

### Requirement: Popup "?" por tela
O sistema SHALL abrir, pelo "?" de cada tela, um popup sobre a própria tela com o guia daquela tela (print com números e o que cada número faz) e o artigo ligado a ele, escolhidos por `screenFor(view, aba)` e `helpFor(view, aba)` (`src/lib/help/map.ts`).

#### Scenario: Tela com aba própria
- **WHEN** a pessoa clica no "?" numa tela com aba mapeada (ex.: Estúdio › Reel)
- **THEN** abre o guia específico da aba

#### Scenario: Tela sem mapeamento
- **WHEN** a visão não tem guia mapeado
- **THEN** o popup abre o guia "calendario" (e o artigo padrão é "primeiros-passos")

#### Scenario: Link para outro artigo
- **WHEN** a pessoa clica num link `artigo:<id>` dentro do popup
- **THEN** o artigo abre no próprio popup, com botão "voltar"

### Requirement: Popup acessível
O sistema SHALL fechar o popup com Esc ou clique no fundo, MUST manter o foco preso dentro da janela enquanto aberto e devolver o foco ao botão que o abriu, e SHALL impedir a rolagem da página de trás.

#### Scenario: Tecla Tab
- **WHEN** a pessoa navega com Tab ou Shift+Tab no popup
- **THEN** o foco gira só entre os elementos da janela

### Requirement: Markdown seguro
O sistema MUST renderizar o texto dos artigos como elementos React, sem HTML cru, aceitando títulos, listas, avisos, negrito, código, links `https://` (abrem em outra aba com `noopener`), links `artigo:<id>` e blocos ":::fora" de passos fora do ContentHub.

#### Scenario: Link que não é https
- **WHEN** um artigo contém link com esquema diferente de `https://` ou `artigo:`
- **THEN** ele não vira link clicável externo

#### Scenario: Passo fora do ContentHub
- **WHEN** um bloco ":::fora" tem link oficial em https
- **THEN** aparece como passo externo com o link, o caminho numerado e o desenho ilustrativo

### Requirement: Primeiros passos com andamento real
O sistema SHALL calcular em `GET /api/ajuda/checklist?project=<id>` o estado de cada passo lendo o banco para um projeto da organização da sessão, com os estados `feito`, `pendente`, `indisponivel` e `info`, e MUST contar no total apenas os passos `feito` e `pendente`.

#### Scenario: Projeto de outra organização ou id inválido
- **WHEN** o `project` não é da organização da sessão ou é malformado
- **THEN** a resposta é 404

#### Scenario: Contagem
- **WHEN** a lista é calculada
- **THEN** a resposta traz `steps`, `done` (passos `feito`) e `total` (passos `feito` + `pendente`)

### Requirement: Passos da lista
O sistema SHALL avaliar, nesta ordem: conta profissional do Instagram, Página do Facebook ligada, token do Instagram válido, conta de anúncio da Meta, chave do YouTube (própria ou da casa), TikTok, Pexels, IA para texto e teto de gasto, kit de marca, padrão de vídeo e cenas, post aprovado e publicação automática.

#### Scenario: TikTok
- **WHEN** a lista é calculada
- **THEN** o passo TikTok aparece sempre como `indisponivel` (não lê números nem publica)

#### Scenario: Token vencido
- **WHEN** a conta do Instagram do projeto tem `tokenExpiresAt` no passado
- **THEN** o passo do token fica `pendente` com "O token venceu: gere outro e cole de novo."

#### Scenario: Publicação automática
- **WHEN** a chave geral `IG_PUBLISH_ENABLED` ou a chave da organização está desligada
- **THEN** o passo fica `info` explicando que quem liga é o administrador da plataforma; com as duas ligadas, fica `feito`

#### Scenario: Post aprovado
- **WHEN** o projeto tem post em `scheduled`, `publishing` ou `posted`
- **THEN** o passo "Aprovar e agendar um post" fica `feito`

#### Scenario: Página do Facebook sem conta de anúncio
- **WHEN** não há conta de anúncio que enxergue a Página ligada
- **THEN** o passo fica `info` (não dá para conferir daqui)
