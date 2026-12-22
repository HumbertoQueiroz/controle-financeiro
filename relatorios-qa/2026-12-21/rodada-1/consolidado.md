# Rodada 1 — consolidado (escopo: família)

Fontes: `iniciante.md` (21 achados, cobertura T1/T2 20/22 com ⛔ justificado) e `experiente.md` (8 achados).

## Duplicados
- EXP-006 = INI-011 (pedido duplicado por corrida em `solicitacoes.service.ts` criar).

## Decisões do usuário (21/12/2026)
| Achado | Decisão |
|---|---|
| EXP-002 + EXP-008 | **Visão é só visão.** Edita só quem lançou ou aparece no lançamento pela própria ficha na casa ativa. Liberação dá só leitura; quem está fora da casa (ex-membro, amigo ligado) só lê. Vira `erro`. |
| INI-008 | Descrição do lançamento: **até 120 caracteres**. Vira `erro`. |
| INI-012 | Convidar de novo o mesmo e-mail **revoga o convite pendente anterior**. Vira `erro`. |

## Corrigidos nesta conversa (antes dos agentes de correção)
| ID | O que mudou | Arquivos |
|---|---|---|
| EXP-001 | vínculo de ficha a conta só pelo dono (rota e `pessoaId` do convite de relatório) | `people.routes.ts`, `sharing.service.ts`, `Docs/familia.md`, `Manual/07`, `Manual/08` |
| EXP-003 | excluir despesa de grupo exige ver todas as obrigações dela | `groups.service.ts` |
| EXP-004 | trava `FOR UPDATE` no espaço antes de contar donos | `spaces.service.ts` |
| EXP-005 | decisão gravada por `updateMany` condicionado a PENDING; aprovação que falha volta a pendente | `solicitacoes.service.ts` |
| EXP-006 / INI-011 | criação de pedido com trava no lançamento | `solicitacoes.service.ts` |
| EXP-007 | `pendentes` como enum `'true'|'false'` | `spaces.routes.ts` |
| INI-004 (API) / INI-008 | limites: nome de pessoa/conta/aceite 80, casa 60 (com mensagem), descrição 120 | `packages/shared/src/schemas/{auth,compartilhamento,pessoa,espaco,lancamento}.ts` |
Testes: 6 novos em `apps/api/test/familia.test.ts` (bloco "achados do QA da família (rodada 1)").

## Em correção (agentes)
- API: EXP-002/008, INI-001, INI-002, INI-003, INI-010 (servidor), INI-012, INI-020, INI-015, INI-021.
- Web: INI-004 (front), INI-005, INI-006, INI-007, INI-009, INI-010 (botão), INI-013, INI-014, INI-016, INI-017.

## Sugestões (fora do loop)
- INI-018, INI-019.

## Correções dos agentes (rodada 1)
- API: EXP-002/008 (modo leitura × escrita em `contexto.ts` e em todos os módulos de escrita), INI-001 (erro com frase e campo), INI-002/003 (`textoLimpo`), INI-010/012 (convite repetido revoga o anterior, com trava), INI-015, INI-020, INI-021, descrição da recorrência ≤ 120. 11 testes novos; API 535/535.
- Web: INI-001 (front), INI-004 a 007, 009, 010, 013, 014, 016, 017 e as sugestões INI-018/019. Web 68/68.

## Decisões do usuário (2ª leva, 21/12/2026)
| Tema | Decisão |
|---|---|
| Quem deve e está fora da casa avisa que pagou | **Mantido**: a baixa nasce pendente e só abate com a confirmação de quem recebe (`carregarParaBaixa`). |
| Quem decide pedido de alteração | **Só quem está no lançamento** (o dono da casa não decide pedido de lançamento em que não aparece). |

## Pendente antes da rodada 2
- Front não usa `somenteLeitura` / `podeDeclararPagamento` da saída de lançamento: mostra editar/excluir/baixa que a API recusa.
- Sugestão: `criarDespesa` de grupo aceita pagante de outro membro (criação, não edição).
