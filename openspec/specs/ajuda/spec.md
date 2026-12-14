# Central de ajuda

## Purpose
Descreve a central de Ajuda do ContentHub: artigos e guias de tela escritos em `docs/ajuda/*.md` e `docs/ajuda/telas/*.md`, compilados por `scripts/build-help.mjs` em `src/lib/help/content.generated.ts`, servidos por `/api/ajuda/**`, a lista "Primeiros passos" com o andamento real do projeto e os componentes `HelpPanel`, `HelpPopup`, `Markdown` e `ScreenGuide`. Documentado em 03/12/2026 a partir do código de origin/main (dd1458e). Atualizado em 07/12/2026 a partir dos commits 959c1e9 (ES-0182), 0db4e9d (ES-0184) e 2182b0c (ES-0185).

## Requirements

### Requirement: Conteúdo gerado a partir de Markdown versionado
O script `scripts/build-help.mjs` SHALL ler os artigos de `docs/ajuda/*.md` e os guias de `docs/ajuda/telas/*.md` e gerar `src/lib/help/content.generated.ts` com `ARTICLES` e `SCREENS` ordenados por `ordem` e id. Ele roda no `prebuild` (`npm run build`) e em `npm run help:build`; com `--check` MUST sair com erro se o arquivo gerado estiver desatualizado.

#### Scenario: Gerado desatualizado
- **WHEN** um `.md` muda e `node scripts/build-help.mjs --check` é executado sem regerar
- **THEN** o script termina com código 1 e a mensagem "content.generated.ts desatualizado"

### Requirement: Validação do cabeçalho dos artigos
Cada artigo SHALL ter cabeçalho entre linhas `---` com `id` (padrão `^[a-z0-9-]+$`), `titulo`, `resumo`, `ordem` e opcionais `admin` e `tags`. O build MUST falhar se faltar campo obrigatório, se o id for inválido ou repetido, ou se o corpo contiver travessão.

#### Scenario: Travessão no texto
- **WHEN** um artigo tem o caractere "—" no corpo
- **THEN** o build falha com "tem travessão"

### Requirement: Blocos de passo fora da plataforma
Blocos `:::fora <Lugar>` ... `:::` SHALL descrever passos feitos fora do ContentHub com `link`, `caminho` e opcionais `copie`, `cole`, `obs` e `desenho`. O build MUST falhar se o `link` não for `https://`, se faltar `caminho`, se o desenho `public/ajuda/externo/<id>.svg` não existir ou se um bloco não for fechado. Na tela, o bloco mostra botão para o link oficial, o caminho numerado, o desenho com o aviso "Desenho ilustrativo, não é print" e as caixas "Copie lá" e "Cole no ContentHub".

#### Scenario: Link sem https
- **WHEN** um bloco `:::fora` tem `link: http://exemplo`
- **THEN** o build falha com "sem link https"

### Requirement: Guias de tela com print numerado
Cada guia de tela SHALL ter `id`, `area`, `titulo`, `resumo`, `artigo`, `ordem`, `url` e `alvos` (separados por `|`), e o build MUST falhar se o número de passos numerados do corpo for diferente do número de alvos, se faltar o print `public/ajuda/telas/<id>.webp`, se a tela for repetida ou se o `artigo` não existir. Largura e altura vêm do cabeçalho do `.webp`.

#### Scenario: Passos e alvos diferentes
- **WHEN** um guia tem 3 passos e 4 alvos
- **THEN** o build falha explicando que precisam ser iguais

### Requirement: Listagem de artigos e telas por papel
`GET /api/ajuda` e `GET /api/ajuda/telas` (acesso `org`) SHALL devolver todos os artigos e guias de tela, com o texto, iguais para todos os clientes; os marcados `admin: true` MUST aparecer só para o administrador da plataforma.

#### Scenario: Membro comum
- **WHEN** um membro chama `GET /api/ajuda`
- **THEN** a lista não traz nenhum artigo com `admin: true`

### Requirement: Artigo individual
`GET /api/ajuda/[id]` (`org`) SHALL devolver o artigo pelo id; artigo inexistente ou de administrador pedido por quem não é administrador MUST responder `404` "Artigo não encontrado.".

#### Scenario: Artigo de admin pedido por dono
- **WHEN** um dono pede um artigo marcado `admin`
- **THEN** a resposta é `404`, igual a artigo inexistente

### Requirement: Primeiros passos com andamento real
`GET /api/ajuda/checklist?project=<id>` (`org`) SHALL conferir que o projeto é da organização da sessão (`404` se não for ou se o id for inválido) e devolver `{ project, steps, done, total }` com 12 passos lidos do banco: conta profissional, Página do Facebook, token do Instagram (pendente se vencido), conta de anúncio, YouTube (chave própria ou da casa), TikTok (sempre `indisponivel`), Pexels, chaves de IA e teto de gasto, kit de marca, padrão de vídeo e cenas, post aprovado/agendado e publicação automática. Cada passo tem estado `feito`, `pendente`, `indisponivel` ou `info`, detalhe e artigo; `done` e `total` MUST contar só passos `feito` e `pendente`.

#### Scenario: Publicação desligada
- **WHEN** a organização não tem a publicação automática ligada
- **THEN** o passo `publicacao` vem como `info` e não entra no total

#### Scenario: Token vencido
- **WHEN** a conta do Instagram do projeto tem `tokenExpiresAt` no passado
- **THEN** o passo `token-instagram` vem `pendente` com "O token venceu: gere outro e cole de novo."

### Requirement: Painel da Ajuda com busca
O `HelpPanel` SHALL listar os artigos com busca na própria tela (sem acento e sem diferenciar maiúsculas), exigindo que todas as palavras apareçam no título, resumo, tags ou corpo e ordenando por quantas palavras aparecem em título/resumo/tags. O artigo aberto MUST ficar no link (`?view=ajuda&artigo=<id>`), o padrão é `primeiros-passos`, que mostra o andamento do projeto escolhido; artigos de administrador mostram o aviso "Só o administrador da plataforma vê este artigo.".

#### Scenario: Busca sem resultado
- **WHEN** a busca não encontra artigos
- **THEN** o painel mostra "Nada encontrado para" seguido do termo

### Requirement: "?" de cada tela abre o artigo e o guia certos
`helpFor(view, tab)` e `screenFor(view, tab)` em `src/lib/help/map.ts` SHALL mapear cada tela e aba para um artigo e um guia de tela, com padrão `primeiros-passos` e `calendario` respectivamente; `LINKED_ARTICLES` e `LINKED_SCREENS` MUST listar todos os destinos para o teste conferir que existem.

#### Scenario: Hub de IA
- **WHEN** o "?" é aberto em `view=hub-ia` e `tab=uso`
- **THEN** o artigo é `chaves-e-integracoes` e o guia de tela é `hub-ia-uso`

#### Scenario: Aba de comentários
- **WHEN** o "?" é aberto em `view=instagram` e `tab=comentarios`
- **THEN** o artigo é `comentarios` e o guia de tela é `comentarios`

### Requirement: Popup de ajuda acessível
O `HelpPopup` SHALL abrir por cima da tela atual mostrando o guia da tela (print com números e passos), as outras telas da mesma área e o artigo relacionado; links `artigo:` abrem dentro do popup com botão de voltar. O popup MUST fechar com Esc ou clique no fundo, prender o foco com Tab/Shift+Tab, travar a rolagem da página e devolver o foco ao botão que o abriu; o carregamento é feito uma vez e reaproveitado.

#### Scenario: Fechar com Esc
- **WHEN** a pessoa aperta Esc com o popup aberto
- **THEN** o popup fecha e o foco volta ao botão "?"

### Requirement: Markdown seguro
O componente `Markdown` SHALL converter o texto em elementos React sem HTML cru, suportando títulos `#` a `###`, parágrafos, listas, avisos `>`, negrito, código e links; links externos MUST ser só `https://` (abrem em nova aba com `noreferrer noopener`), `artigo:<id>` abre outro artigo, e qualquer outro destino vira texto simples.

#### Scenario: Link sem https
- **WHEN** um artigo contém `[clique](http://exemplo.com)`
- **THEN** só o texto "clique" é mostrado, sem link
