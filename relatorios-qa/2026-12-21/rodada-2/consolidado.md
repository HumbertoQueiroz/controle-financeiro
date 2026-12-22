# Rodada 2 — consolidado (escopo: família)

Ambiente caiu no início (app fechado) e foi reerguido; o experiente refez a prova no sistema e o iniciante refez os testes.
Cobertura do iniciante: T1 22/22, T2 22/22.

## Rodada 1 conferida no sistema
EXP-001 a EXP-008: **corrigidos** (provados pelo experiente). Limites, mensagens junto do campo, duplo clique, convite repetido, U+0000, quebras em Família/Solicitações/convite: **corrigidos** (iniciante).

## Achados da rodada 2
| ID | Sev. | Status | Resumo |
|---|---|---|---|
| EXP-009 | crítica | novo | editor fecha período do grupo e quita obrigações privadas alheias, sem registro de pagamento (sem estorno) |
| EXP-010 | alta | novo | editor cria despesa de grupo com dívida entre outros, sem estar nela |
| EXP-011 | alta | regressão (correção do EXP-003) | despesa paga por amigo sem conta não é excluível por ninguém |
| EXP-012 | média | novo | credor de fora da casa cria pedido de alteração que ninguém decide |
| EXP-013 | baixa | decisão → erro | quem declarou pagamento de fora não remove a própria declaração pendente |
| EXP-014 | baixa | novo | GET de quem tem visão liberada grava parcelas da recorrência de quem liberou |
| INI-001 | alta | regressão | membros somem de "Para quem" (seletor filtra por `editavel`) — também fatura e importação |
| INI-002 | alta | novo | observação longa sem espaço estoura A pagar no celular (`lista-de-lancamentos.tsx:167`) |
| INI-003 | média | reincidente (parcial) | nome só de `\u3164`, `\u2800`, `\u200e` aceito |
| INI-004 | média | regressão de texto | textos ainda dizem "quem lançou ou um dono decide" (`solicitacoes.tsx:99`, `espaco.ts:23`) |
| INI-005 | média | novo | colaborador vê "+ Cadastrar categoria/pessoa" e leva 403 |
| INI-006 | média | reincidente (parcial) | ao aprovar, pessoa/categoria aparecem só como "trocar" |
| INI-007 | média | novo | texto de ajuda do `Campo` não quebra (`campo.tsx:43`) |
| INI-008 | média | reincidente (parcial) | data com espaço vira 03/03; `+275760-09-13` dá 500; `"1"` vira 01/01/2001 |
| INI-009 | baixa | reincidente (parcial) | WhatsApp `-()` / `+++` aceito sem dígito |

Fora do escopo (sem ID): prévia de importação com JSON em vez de arquivo dá 500 (anterior à família).

## Decisões do usuário (rodada 2)
| Tema | Decisão |
|---|---|
| EXP-009 fechar período do grupo | **Cada um quita o que é seu**: o fechamento só quita obrigações com a ficha própria de quem fecha; e passa a registrar a baixa como pagamento (estornável). |
| EXP-010/011 despesa de grupo | **Precisa estar na despesa**: só cria quem paga ou participa pela própria ficha; exclui quem criou (gravar o autor). |
| EXP-013 | **Sim, enquanto pendente**: quem declarou remove a própria declaração não confirmada. |
