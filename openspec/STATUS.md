# STATUS da documentação OpenSpec: ContentHub

Retrato do código da `main` no commit db1f39e (20/12/2026). Specs em `openspec/specs/`, sem changes abertas.

## Diário
- 23/12/2026: sem commits novos na `main` (HEAD continua db1f39e) e ainda sem `openspec/` nela. Base recuperada da branch `openspec/auto-2026-12-22` (c701185), cujo código-pai é idêntico ao da `main`. Specs sem mudança de conteúdo; `CRON_PATHS` e o e-mail vazio de `/privacidade` conferidos de novo no código. Sem changes para arquivar. Validate: 18/18.
- 22/12/2026: sem commits novos na `main` (HEAD continua db1f39e) e ainda sem `openspec/` nela. Base recuperada da branch `openspec/auto-2026-12-21` (39266f3), cujo código é idêntico ao da `main`. Specs sem mudança de conteúdo; pontos de decisão conferidos de novo no código (`CRON_PATHS` segue sem as 3 rotas). Validate: 18/18.
- 21/12/2026: `main` ainda sem `openspec/` (a branch `openspec/auto-2026-12-20` não foi mesclada); base recuperada dela e conferida com o código. Commit novo db1f39e (ES-0350): spec nova `radar-de-virais`; acrescentados cenários em `operacao-e-rotinas` (laço do Radar), `central-de-ajuda` (ajuda da tela radar), `youtube` (`ask` compartilhado) e `concorrentes` (`searchTrending`).
- 20/12/2026: sem commits novos na `main` e sem `openspec/` nela (as branches `openspec/auto-*` não foram mescladas). Base: a versão de 19/12, com o código idêntico. Specs novas: `estudio-vozes` (separada de `estudio-criacao`) e `operacao-e-rotinas`. Corrigidas `trafego-pago`, `concorrentes`, `ofertas` e `organizacoes-e-acesso` (rotinas com `CRON_TOKEN` barradas no proxy) e completadas `publicacao-de-posts` e `estudio-criacao` (pendências do kit impedem aprovar).

## Pontos para decisão
- `/api/trafego/sync`, `/api/concorrentes/atualizar` e `/api/ofertas/atualizar` aceitam `CRON_TOKEN` na rota, mas não estão em `CRON_PATHS` (`src/lib/auth.ts`), então a chamada externa recebe 401 do proxy. O README as descreve como rotinas.
- O e-mail de contato da página `/privacidade` está vazio no código.
- As branches `openspec/auto-*` não estão sendo mescladas na `main`: a cada noite a base é recuperada da branch anterior. Mesclar uma delas resolve.
