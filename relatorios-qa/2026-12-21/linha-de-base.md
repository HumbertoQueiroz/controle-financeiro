# Linha de base — 2026-12-21

Rodada nesta mesma sessão, logo depois de implementar a família (antes só houve formatação e documentação).

| Comando | Resultado |
|---|---|
| `pnpm typecheck` | ok (shared, web, api) |
| `pnpm lint` | ok (3 pacotes) |
| `pnpm test` — api | 21 arquivos, 518/518 |
| `pnpm test` — web | 9 arquivos, todos passando |
| `pnpm test` — shared | 5 arquivos, todos passando |
| `npx prettier --check` | 33 arquivos antigos fora de padrão (fora do escopo: `features/cartao`, `lib/utils`, `schemas/cartao.ts`, `lancamento.ts` etc.) |
| `pnpm audit` | não rodado |

"Verde" = nada pior que isto.

## Atualização após a rodada 2 (21/12/2026)
- API 548/548, web 83/83, shared 47/47; typecheck e lint ok.
- Após a rodada 3: API 560/560, web 86/86, shared 62/62; typecheck e lint ok.
