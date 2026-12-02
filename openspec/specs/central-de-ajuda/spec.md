# Central de ajuda

## Purpose
Artigos de ajuda e guias de tela (print marcado com passos numerados) escritos em Markdown em `docs/ajuda/*.md` e `docs/ajuda/telas/*.md`, compilados no build por `scripts/build-help.mjs` em `src/lib/help/content.generated.ts`, além da lista "Primeiros passos" com o andamento real do projeto. Código em `src/app/api/ajuda/*` e `src/lib/help/*`. Documentado em 01/12/2026 a partir do código de origin/main.

## Requirements

### Requirement: Conteúdo gerado no build a partir do Markdown
O sistema SHALL gerar `src/lib/help/content.generated.ts` a partir de `docs/ajuda/*.md` e `docs/ajuda/telas/*.md` pelo script `scripts/build-help.mjs`, executado automaticamente no `prebuild` do `package.json` e manualmente por `npm run help:build`.

#### Scenario: Build da aplicação
- **WHEN** `npm run build` é executado
- **THEN** o `prebuild` roda `node scripts/build-help.mjs` e regrava os artigos e telas antes do `next build`

#### Scenario: Conferência nos testes
- **WHEN** o script roda com `--check` e o arquivo gerado difere do que seria gerado
- **THEN** encerra com código 1 e a mensagem de que `content.generated.ts` está desatualizado

### Requirement: Validação dos artigos
O script MUST falhar o build quando um artigo não tiver cabeçalho entre `---`, faltar `id`, `titulo`, `resumo` ou `ordem`, o `id` não casar `^[a-z0-9-]+$`, houver `id` repetido ou o corpo contiver travessão.

#### Scenario: Artigo com travessão
- **WHEN** o corpo de um `.md` contém o caractere travessão
- **THEN** o script lança erro "tem travessão" e o build para

#### Scenario: Id repetido
- **WHEN** dois artigos declaram o mesmo `id`
- **THEN** o script lança erro "id repetido"

### Requirement: Blocos "fora da plataforma"
O script MUST validar cada bloco `:::fora <lugar>` ... `:::` dos artigos, exigindo `link` https e `caminho`, e, quando houver `desenho`, a existência de `public/ajuda/externo/<id>.svg`; blocos abertos sem fechamento MUST causar erro.

#### Scenario: Bloco sem link https
- **WHEN** um bloco `:::fora` não tem `link: https://...`
- **THEN** o script lança erro identificando o arquivo e o bloco

### Requirement: Validação dos guias de tela
O script MUST exigir em cada guia de tela os campos `id`, `area`, `titulo`, `resumo`, `artigo`, `ordem`, `url` e `alvos`, o mesmo número de passos numerados e de `alvos` (separados por `|`), o print `public/ajuda/telas/<id>.webp` existente (largura/altura lidas do WebP) e um `artigo` que exista.

#### Scenario: Passos e alvos diferentes
- **WHEN** o corpo tem 4 passos numerados e o cabeçalho 3 alvos
- **THEN** o script lança erro dizendo que precisam ser iguais

#### Scenario: Print ausente
- **WHEN** não existe o `.webp` da tela
- **THEN** o script lança erro pedindo para rodar `scripts/help-shots.cjs`

### Requirement: Listagem de artigos por perfil
O sistema SHALL devolver em `GET /api/ajuda` (acesso `org`) todos os artigos com texto, ocultando os marcados `admin: true` para quem não é administrador da plataforma (`visibleArticles`).

#### Scenario: Usuário comum
- **WHEN** um membro não administrador chama `GET /api/ajuda`
- **THEN** recebe apenas artigos com `admin` falso

### Requirement: Artigo individual
O sistema SHALL devolver um artigo em `GET /api/ajuda/[id]` e MUST responder 404 tanto para id inexistente quanto para artigo de administrador pedido por quem não é administrador.

#### Scenario: Artigo de administrador
- **WHEN** um não administrador pede o id de um artigo `admin`
- **THEN** responde 404 "Artigo" não encontrado

### Requirement: Guias de tela
O sistema SHALL devolver em `GET /api/ajuda/telas` os guias de tela (área, título, resumo, artigo, imagem, dimensões e passos), ocultando os de telas de administrador para os demais (`visibleScreens`).

#### Scenario: Administrador
- **WHEN** o administrador da plataforma chama a rota
- **THEN** recebe também os guias marcados `admin`

### Requirement: Mapeamento do botão "?"
O sistema SHALL escolher o artigo e o guia de tela abertos pelo "?" de cada tela a partir da visão e da aba (`helpFor` e `screenFor` em `src/lib/help/map.ts`), com padrão `primeiros-passos` para artigos e `calendario` para telas.

#### Scenario: Aba de ofertas em Concorrentes
- **WHEN** a visão é `concorrentes` e a aba é `ofertas`
- **THEN** o artigo aberto é `ofertas` e o guia de tela é `ofertas`

#### Scenario: Visão desconhecida
- **WHEN** a visão não está no mapa
- **THEN** abre o artigo `primeiros-passos` e o guia `calendario`

### Requirement: Primeiros passos com andamento real
O sistema SHALL calcular em `GET /api/ajuda/checklist?project=<id>` (acesso `org`, projeto da organização) o estado de cada passo lido do banco: conta profissional do Instagram, página ligada, token do Instagram (vencido conta como pendente), conta de anúncio, YouTube (chave própria ou da casa), TikTok (`indisponivel`), Pexels, IA de texto, kit de marca, padrão de vídeo e cenas, post aprovado/agendado e publicação automática; `done`/`total` MUST contar só passos `feito` ou `pendente`.

#### Scenario: Passos informativos
- **WHEN** um passo está em `info` ou `indisponivel`
- **THEN** ele não entra em `total`

#### Scenario: Token do Instagram vencido
- **WHEN** `tokenExpiresAt` da conta do Instagram é anterior a agora
- **THEN** o passo `token-instagram` fica `pendente` pedindo novo token
