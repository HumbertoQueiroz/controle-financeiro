# Rodada 4 — consolidado (escopo: família + grupo/fechamento)

Cobertura do iniciante: T1 43/44, T2 43/44 (⛔ "Desconto / Paguei só uma parte" da baixa).
Incidente: os dois agentes dividiram a pasta temporária e trocaram o cookie do dono por um tempo; dados do iniciante ficaram na "Casa de qa-exp-r4-dono" (listados em iniciante.md). Nenhum achado depende deles. Próxima rodada: uma pasta por agente.

## Rodada 3 conferida
EXP-015 a EXP-021: **corrigidos** (corridas reais via curl, sem deadlock nem 500). INI-001 r3 (quitação por participante): **corrigido** no servidor. EXP-002/004/007: seguem fechados. INI-001 a INI-010 r3: não voltaram. ReportGrant e exportação LGPD com fichas em várias casas: sem defeito.

## Achados da rodada 4 (duplicados juntados)
| ID | Sev. | Status | Resumo |
|---|---|---|---|
| EXP-023 | crítica | novo | excluir despesa enquanto alguém dá baixa apaga o pagamento em cascata, ambos 200 (5/20); às vezes a baixa dá 500 |
| EXP-022 + INI-001 | crítica | novo (anterior à família) | `darBaixa` lê o "já declarado" fora da transação: duplo clique grava pagamento em dobro; baixa durante o fechamento do grupo soma ao acerto; painel de baixa sem `useEnvioUnico` |
| EXP-025 | alta | regressão (INI-001 r3) | quitação por participante ignora declaração pendente: credor grava em dobro; devedor fica preso no 422 "mudou" porque a tela remarca o título |
| INI-002 | alta | novo | criar conta pelo convite da família termina na tela de login, embora conta e sessão existam |
| EXP-024 | média | regressão (EXP-016) | `sincronizarPeriodo` sob concorrência: mês Parcial sem nada aberto / Fechado com obrigação aberta |
| EXP-026 | média | regressão (EXP-019) | `nomeDaFicha` revela o nome da conta de qualquer e-mail cadastrado (ficha "Eu" vinculada a ele) |
| INI-003 | média | novo | leitor vê "Quitar" e a agenda no Fechamento; agenda dá 403 sem mensagem |
| INI-004 | média | novo | nome/descrição longo sem espaço estoura o desktop 1024px (`app-shell.tsx:160`) |
| INI-005 | média | anterior à família | conta que vence hoje aparece "Atrasado" |
| INI-006 | média | a confirmar | "R$ 1.000,50" no valor da despesa vira R$ 1,00 |
| INI-007 | baixa | novo | mês vazio no grupo mostra só "Não foi possível calcular" |

Curva: r1 29 → r2 15 → r3 17 (escopo ampliado) → r4 11. Severidade caindo em privacidade; o que sobra é concorrência nos caminhos de pagamento antigos e telas.

## Correções da rodada 4
- API: ordem única de travas grupo → obrigações (por id) → resto (`lib/travas.ts`), aplicada em baixa, remover/confirmar/estornar, quitar por participante, fechar grupo e excluir despesa. EXP-022+INI-001, EXP-023, EXP-024 (`sincronizarPeriodo` trava o grupo), EXP-025 (credor confirma a declaração e acerta o restante; `aguardandoConfirmacao`, `restanteNoAcerto`), EXP-026 ("Eu" vira o nome da conta só se ela é membro da casa da ficha; senão "Pessoa sem nome"), INI-005 (`hojeUTC()` em `lib/datas.ts`). 13 testes em `pagamentos-concorrencia.test.ts`. API 573/573.
- Web: INI-001 (`useEnvioUnico` em todos os botões de pagamento e em excluir despesa), INI-002 (sessão preservada no aceite; teste `convite-familia.test.tsx`), INI-003, INI-004 (`min-w-0` no app-shell), INI-006 (campo de dinheiro em texto com `inputMode="decimal"`, `lib/valor.ts`), INI-007. Web 103/103.

## Pendências conhecidas (rodada 4)
- INI-005 à noite: depois das 21h de Brasília, a conta de hoje volta a "Atrasado" — exige fuso configurado (ex.: `America/Sao_Paulo`). Decisão do usuário.
- Excluir lançamento manual com declaração pendente apaga em cascata (`remover` olha só `settledAmount`) — anterior à família, sem achado.
- `cadastro.tsx` e `convite.tsx` têm o mesmo padrão de sessão do INI-002 (não relatado).
- Ex-dono que saiu da casa aparece como "Pessoa sem nome" (efeito do EXP-026).
