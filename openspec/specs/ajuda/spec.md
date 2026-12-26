# Central de Ajuda

## Purpose
Oferece artigos, guias de tela com print numerado e a lista "Primeiros passos" com o andamento real do projeto. O conteúdo é igual para todos os clientes e vem de `docs/ajuda`. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Artigos a partir de Markdown
O sistema SHALL gerar `src/lib/help/content.generated.ts` a partir de `docs/ajuda/*.md` e `docs/ajuda/telas/*.md` com `scripts/build-help.mjs`, executado antes do `npm run build`.

#### Scenario: Conferência
- **WHEN** o script roda com `--check` e o gerado está desatualizado
- **THEN** ele termina com erro

### Requirement: Validação do conteúdo
O script de geração MUST falhar com cabeçalho incompleto, id repetido, travessão no texto, bloco `:::fora` sem link `https` ou caminho, ou desenho inexistente.

#### Scenario: Guia de tela inconsistente
- **WHEN** o número de passos difere do de alvos, falta o print ou o artigo ligado não existe
- **THEN** a geração falha

### Requirement: Artigos por permissão
O sistema MUST mostrar artigos e guias marcados como `admin` somente ao administrador da plataforma.

#### Scenario: Lista
- **WHEN** um usuário comum chama `GET /api/ajuda` ou `GET /api/ajuda/telas`
- **THEN** o conteúdo de administrador não vem

#### Scenario: Artigo restrito
- **WHEN** um usuário comum pede um artigo de administrador em `GET /api/ajuda/<id>`
- **THEN** a resposta é 404, igual à de artigo inexistente

### Requirement: Primeiros passos
O sistema SHALL calcular em `GET /api/ajuda/checklist?project=` o estado de cada passo (Instagram, Página, tokens, YouTube, TikTok, Pexels, IA, kit, padrões e cenas, aprovação e publicação) lendo o banco.

#### Scenario: Contagem
- **WHEN** a lista é calculada
- **THEN** o total considera apenas passos `feito` ou `pendente`; `info` e `indisponivel` ficam fora

#### Scenario: TikTok
- **WHEN** a lista é exibida
- **THEN** o passo do TikTok aparece como `indisponivel`

### Requirement: Ajuda contextual do artigo
O sistema SHALL mapear cada visão e aba a um artigo, caindo em `primeiros-passos` quando não há correspondência.

#### Scenario: Aba de vozes
- **WHEN** o usuário está no Estúdio na aba `vozes`
- **THEN** o artigo indicado é `vozes`

### Requirement: Guia da tela
O sistema SHALL abrir pelo "?" o guia da tela correspondente à visão e aba, caindo no guia `calendario` quando não há correspondência.

#### Scenario: Aba de uso do Hub
- **WHEN** o usuário está em `hub-ia` na aba `uso`
- **THEN** o guia é `hub-ia-uso`

#### Scenario: Ligação com o artigo
- **WHEN** um guia de tela é exibido
- **THEN** ele indica o artigo que continua a explicação
