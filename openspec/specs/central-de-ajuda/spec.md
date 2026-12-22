# Central de ajuda

## Purpose
Ajuda embutida no ContentHub: artigos e guias de tela (print marcado com números e passos) escritos em Markdown no repositório, gerados para o código no build, servidos por API conforme o papel, e a lista "Primeiros passos" com o andamento real de cada projeto. O botão "?" de cada tela abre a ajuda num popup sem sair do lugar.
Documentado em 16/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Conteúdo versionado em Markdown
O sistema SHALL manter os artigos em `docs/ajuda/*.md` e os guias de tela em `docs/ajuda/telas/*.md`, e gerar `src/lib/help/content.generated.ts` pelo `scripts/build-help.mjs`, que roda automaticamente antes de `npm run build` (`prebuild`).

#### Scenario: Gerado desatualizado
- **WHEN** um `.md` muda e o gerado não foi refeito
- **THEN** `node scripts/build-help.mjs --check` termina com erro "content.generated.ts desatualizado" e o teste de ajuda falha

### Requirement: Cabeçalho obrigatório dos artigos
O script MUST exigir em cada artigo o cabeçalho entre `---` com `id` (só `[a-z0-9-]`), `titulo`, `resumo` e `ordem`, aceitando `admin` e `tags`, e MUST recusar id repetido.

#### Scenario: Campo faltando
- **WHEN** um artigo não tem `resumo`
- **THEN** o script falha com "falta resumo" indicando o arquivo

### Requirement: Sem travessão no conteúdo
O script MUST recusar artigo ou guia de tela cujo corpo contenha travessão (—).

#### Scenario: Texto com travessão
- **WHEN** um `.md` da ajuda tem "—" no corpo
- **THEN** a geração falha com "tem travessão"

### Requirement: Guias de tela com print e passos
O script MUST exigir em cada guia de tela `id`, `area`, `titulo`, `resumo`, `artigo`, `ordem`, `url` e `alvos`, o mesmo número de passos numerados e de alvos, o print em `public/ajuda/telas/<id>.webp` (lendo largura e altura do arquivo) e um `artigo` que exista.

#### Scenario: Passos e alvos diferentes
- **WHEN** o guia tem 4 passos e 5 alvos
- **THEN** a geração falha explicando que precisam ser iguais

#### Scenario: Print ausente
- **WHEN** não existe o `.webp` do guia
- **THEN** a geração falha pedindo para rodar `scripts/help-shots.cjs`

### Requirement: Passos fora da plataforma
O script MUST conferir cada bloco `:::fora <lugar>` dos artigos: `link` em https, `caminho` presente, bloco fechado e, se houver `desenho`, o arquivo `public/ajuda/externo/<id>.svg` existente.

#### Scenario: Bloco sem link https
- **WHEN** um bloco `:::fora` traz link que não começa com `https://`
- **THEN** a geração falha com "sem link https"

### Requirement: Links dos artigos
Os artigos MUST usar links `artigo:<id>` apenas para artigos existentes e links externos só em https para os domínios oficiais aceitos pelo teste (Google, Groq, OpenRouter, NVIDIA, Facebook/Meta, TikTok para desenvolvedores, Pexels); a tela abre `artigo:` dentro da ajuda e links https em outra aba.

#### Scenario: Link para artigo inexistente
- **WHEN** um artigo aponta `artigo:<id>` que não existe
- **THEN** o teste `tests/ajuda.test.ts` falha

### Requirement: Artigos visíveis conforme o papel
O sistema SHALL servir em `GET /api/ajuda` todos os artigos com o texto para qualquer usuário logado, iguais para todos os clientes, escondendo os marcados `admin: true` de quem não é administrador da plataforma.

#### Scenario: Cliente lista artigos
- **WHEN** um dono ou membro chama `GET /api/ajuda`
- **THEN** não recebe artigos de administrador (ex.: `admin-clientes`)

#### Scenario: Administrador lista artigos
- **WHEN** o administrador da plataforma chama `GET /api/ajuda`
- **THEN** recebe também os artigos de administrador

### Requirement: Artigo individual
O sistema SHALL devolver um artigo em `GET /api/ajuda/<id>` e MUST responder 404 "Artigo não encontrado." para id inexistente ou para artigo de administrador pedido por quem não é administrador.

#### Scenario: Artigo de admin pedido por cliente
- **WHEN** um membro pede `GET /api/ajuda/admin-clientes`
- **THEN** a resposta é 404, igual a "não existe"

### Requirement: Guias de tela visíveis conforme o papel
O sistema SHALL servir em `GET /api/ajuda/telas` os guias de tela, escondendo os marcados `admin` de quem não é administrador.

#### Scenario: Cliente lista guias
- **WHEN** um dono chama `GET /api/ajuda/telas`
- **THEN** não recebe o guia de telas de administrador (ex.: `clientes`)

### Requirement: Botão "?" leva à ajuda da tela
O sistema SHALL mapear cada tela e aba (`src/lib/help/map.ts`) para um artigo e um guia de tela, usando `primeiros-passos` como artigo e `calendario` como guia quando a tela não tem mapeamento; todo artigo e guia mapeado MUST existir.

#### Scenario: Aba de cenas do Estúdio
- **WHEN** a pessoa clica em "?" na aba `cenas` do Estúdio
- **THEN** o artigo aberto é `reel-com-cenas`

#### Scenario: Tela do Radar de Virais
- **WHEN** a pessoa clica em "?" no menu ou na tela `radar`
- **THEN** o artigo aberto é `radar-de-virais` e o guia de tela é `radar` (acrescentado em 21/12/2026 a partir do commit db1f39e)

#### Scenario: Tela sem mapeamento
- **WHEN** a visão não está no mapa
- **THEN** o artigo é `primeiros-passos` e o guia é `calendario`

### Requirement: Popup de ajuda acessível
O popup SHALL abrir por cima da tela, carregar artigos e guias uma vez por página (`/api/ajuda` e `/api/ajuda/telas`), permitir navegar entre artigos com "voltar", fechar com Esc, prender o foco na janela e devolvê-lo ao botão que o abriu.

#### Scenario: Fechar com Esc
- **WHEN** o popup está aberto e a pessoa aperta Esc
- **THEN** o popup fecha e o foco volta ao botão "?"

#### Scenario: Falha ao carregar
- **WHEN** uma das duas chamadas falha
- **THEN** o popup mostra a mensagem de erro e a próxima abertura tenta carregar de novo

### Requirement: Busca na central
A tela da Ajuda SHALL buscar no navegador, sem diferenciar acentos e maiúsculas, exigindo que todas as palavras apareçam no título, resumo, tags ou corpo, e ordenar pelo número de palavras encontradas em título, resumo e tags.

#### Scenario: Busca sem resultado parcial
- **WHEN** a pessoa busca duas palavras e um artigo tem só uma delas
- **THEN** esse artigo não aparece

### Requirement: Primeiros passos com andamento real
O sistema SHALL devolver em `GET /api/ajuda/checklist?project=<id>` a lista de passos de um projeto da organização da sessão (conta profissional, Página do Facebook, token do Instagram, conta de anúncio, YouTube, TikTok, Pexels, chaves de IA e teto, kit de marca, padrão de vídeo e cenas, aprovação de post, publicação automática), cada um com estado `feito`, `pendente`, `indisponivel` ou `info`, lido do banco, e o total contando só `feito` e `pendente`.

#### Scenario: Projeto de outro cliente
- **WHEN** o `project` é de outra organização ou malformado
- **THEN** a resposta é 404

#### Scenario: Token vencido
- **WHEN** a conta do Instagram do projeto tem `tokenExpiresAt` no passado
- **THEN** o passo `token-instagram` fica `pendente` com a orientação de gerar e colar outro

#### Scenario: Publicação desligada
- **WHEN** a publicação automática não está ligada para o cliente
- **THEN** o passo `publicacao` fica `info` e não entra no total
- **AND** o passo `tiktok` é sempre `indisponivel`
