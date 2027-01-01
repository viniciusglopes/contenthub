# Central de ajuda

## Purpose
Define a Ajuda do ContentHub: artigos e guias de tela iguais para todos os clientes, gerados a partir de arquivos markdown, o botão "?" de cada tela e a lista "Primeiros passos" com o andamento real de um projeto. Cobre `src/lib/help/*` e as rotas `/api/ajuda`, `/api/ajuda/[id]`, `/api/ajuda/telas` e `/api/ajuda/checklist`. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Conteúdo gerado a partir de markdown
Os artigos e guias de tela SHALL vir de `src/lib/help/content.generated.ts`, gerado por `scripts/build-help.mjs` a partir de `docs/ajuda/*.md` e `docs/ajuda/telas/*.md`; o conteúdo MUST ser o mesmo para todos os clientes.

#### Scenario: Artigo editado
- **WHEN** um artigo precisa mudar
- **THEN** edita-se o `.md` em `docs/ajuda` e o arquivo gerado é refeito pelo script

### Requirement: Artigos de administrador só para administrador
`GET /api/ajuda` e `GET /api/ajuda/telas` SHALL devolver, para qualquer usuário logado, os artigos e guias de tela visíveis, omitindo os marcados `admin` para quem não é administrador da plataforma. `GET /api/ajuda/[id]` MUST responder 404 para artigo inexistente ou de administrador pedido por quem não é.

#### Scenario: Membro pede artigo de administrador
- **WHEN** um membro abre o id de um artigo marcado `admin`
- **THEN** recebe 404 "Artigo não encontrado."

### Requirement: Botão "?" por tela
O sistema SHALL mapear cada tela (e aba) para um artigo e um guia de tela, caindo em `primeiros-passos` (artigo) e `calendario` (guia) quando não há mapeamento; as listas de artigos e telas ligados MUST existir para que os testes confiram que cada alvo existe.

#### Scenario: Tela sem mapeamento
- **WHEN** o "?" é aberto numa tela não mapeada
- **THEN** abre o artigo "primeiros-passos"

### Requirement: Primeiros passos com andamento real
`GET /api/ajuda/checklist?project=` SHALL conferir que o projeto é da organização da sessão (404 caso contrário) e devolver os passos com estado `feito`, `pendente`, `indisponivel` ou `info`, lidos do banco naquele momento (conta do Instagram e tipo, Página ligada, token e validade, conta de anúncio, chave do YouTube própria ou da casa, TikTok, Pexels, IA para texto e teto do mês, kit de marca, padrões e cenas, post aprovado, publicação automática). A contagem `done/total` MUST considerar apenas passos `feito` e `pendente`.

#### Scenario: Projeto de outro cliente
- **WHEN** o usuário pede o checklist de um projeto de outra organização
- **THEN** recebe 404

#### Scenario: TikTok
- **WHEN** o checklist é montado
- **THEN** o passo TikTok aparece como `indisponivel` e não entra na contagem
