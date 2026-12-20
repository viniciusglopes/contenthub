# STATUS da documentação OpenSpec: ContentHub

Retrato do código da `main` no commit 2182b0c (06/12/2026). Specs em `openspec/specs/`, sem changes abertas.

## Diário
- 20/12/2026: sem commits novos na `main` e sem `openspec/` nela (as branches `openspec/auto-*` não foram mescladas). Base: a versão de 19/12, com o código idêntico. Specs novas: `estudio-vozes` (separada de `estudio-criacao`) e `operacao-e-rotinas`. Corrigidas `trafego-pago`, `concorrentes`, `ofertas` e `organizacoes-e-acesso` (rotinas com `CRON_TOKEN` barradas no proxy) e completadas `publicacao-de-posts` e `estudio-criacao` (pendências do kit impedem aprovar).

## Pontos para decisão
- `/api/trafego/sync`, `/api/concorrentes/atualizar` e `/api/ofertas/atualizar` aceitam `CRON_TOKEN` na rota, mas não estão em `CRON_PATHS` (`src/lib/auth.ts`), então a chamada externa recebe 401 do proxy. O README as descreve como rotinas.
- O e-mail de contato da página `/privacidade` está vazio no código.
