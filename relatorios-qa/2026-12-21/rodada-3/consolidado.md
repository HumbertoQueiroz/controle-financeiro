# Rodada 3 — consolidado (escopo: família, agora incluindo as telas de grupo e fechamento)

Cobertura do iniciante: T1 35/35, T2 35/35.

## Rodada 2 conferida
EXP-009 a EXP-014: **corrigidos** (provados no sistema). EXP-001/003/005/006/008 seguem fechados (amostra).
INI-001 a INI-009 da rodada 2: **corrigidos**. `dataSchema` não recusa nada que o front envia; `nomeLimpo` aceita acento e emoji.

## Achados da rodada 3 (duplicados juntados)
| ID | Sev. | Status | Resumo |
|---|---|---|---|
| EXP-015 + INI-002 | crítica | novo | dois fechamentos simultâneos do grupo (duplo clique ou dois membros) gravam o acerto em dobro — `fecharPeriodo` não trava |
| INI-001 | crítica | novo | duplo "Confirmar fechamento" na quitação por participante grava dois fechamentos/acertos (`quitarFechamento`) |
| INI-003 | crítica | novo | nome do rolê sem limite (5000 chars estoura a página), `\u0000` dá 500, nome só de invisíveis aceito |
| INI-004 | alta | novo | tela do grupo: erros 400/403 não aparecem; colaborador/leitor veem botões de escrita; duplo clique cria dois rolês |
| EXP-016 | média | novo | período fechado com obrigação reaberta (estorno, despesa nova): prévia oferece Fechar, POST dá 422 |
| EXP-017 | média | novo | autor exclui despesa com acerto pendente de outro membro; acerto some e período fica "Parcial" para sempre (`jaAcertada` ignora pendente) |
| EXP-019 + INI-008 | média | novo | ficha do dono chamada "Eu" aparece assim para os outros membros e para quem está fora |
| INI-005 | média | novo | descrição do acerto aceita 5000 chars e `\u0000` dá 500 |
| INI-006 | média | novo | nome longo de participante corta a tela de fechamento no celular |
| INI-007 | média | novo | "Dia do mês" 45 recusado sem mensagem na tela |
| EXP-018 | baixa | novo | quem já fechou a parte (acerto pendente) ainda vê "Fechar a minha parte" |
| EXP-020 | baixa | regressão (INI-003 r2) | limpeza remove U+200C/U+200D: quebra emoji composto e escrita persa |
| EXP-021 | baixa | novo | mês de referência sem limite 1900–2100 (parcela em 2101 ineditável; recorrência 0001-01) |
| INI-009 | baixa | novo | datas ("pediu em") em UTC mostram o dia seguinte |
| INI-010 | baixa | novo | "As outras 1 ficam", "Dezembro De 2026" |

Curva: r1 29 → r2 15 → r3 17. A alta da r3 vem da ampliação do escopo para as telas de grupo/fechamento (14 dos 17 achados são delas); no que já estava no escopo, a r3 achou só EXP-020 (regressão) e EXP-021.

## Correções da rodada 3
- API/shared: EXP-015+INI-002 e INI-001 (trava FOR UPDATE nos fechamentos; `groups/periodo.ts`), EXP-016 (`sincronizarPeriodo` reabre/fecha o mês), EXP-017 (pagamento pendente bloqueia excluir despesa), EXP-018 (`fecharMexeria`), EXP-019+INI-008 (`lib/nome-da-ficha.ts`, só o dono vê "Eu"), INI-003/005 (limites 80/120 e limpeza no grupo/rolê/acerto), EXP-020 (ZWJ/ZWNJ preservados entre visíveis), EXP-021 (`mesNoIntervalo`), INI-007 (frase do dia). Sem migration.
- Web: INI-001/002/004 (`useEnvioUnico`, erros na tela, botões por papel em grupo/rolê/grupos), INI-003/005/006 (maxLength e quebra), INI-007, INI-009 (`formatarMomento` no fuso local), INI-010 (`comMaiuscula`, plural).

## Pendências conhecidas (fora da lista pedida)
- Nome cru da ficha ("Eu") nas partes da fatura do cartão (`cards.service.ts` 222/585) e no "Quem paga" da importação.
- Plano de transferências gravado não é recalculado ao excluir despesa sem pagamento num mês parcial (refaz no próximo fechamento).
- "Lançado" em `fechamento.tsx` com fallback de `createdAt` pode mostrar o dia seguinte.
