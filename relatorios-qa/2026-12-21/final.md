# QA da família — relatório final (21–22/12/2026)

Escopo: contas por família (espaço/casa, papéis, privacidade, liberação de visão, convites, solicitações) e, a partir da rodada 3, as telas de rateio de grupo e de fechamento. Skill: `minha-qa-loop --escopo=familia`, com os agentes iniciante (sonnet) e experiente (opus).

## Rodadas e erros por rodada
| Rodada | Achados | Observação |
|---|---|---|
| 1 | 29 (21 ini + 8 exp) | privacidade entre membros, limites, mensagens |
| 2 | 15 | rateio de grupo na casa, pedido de alteração, regressões de tela |
| 3 | 17 | escopo ampliado para grupo/fechamento (14 dos 17 de lá) |
| 4 | 11 | concorrência nos caminhos de pagamento, convite, campo de dinheiro |

Todos os achados das rodadas 1 a 4 foram corrigidos, decididos pelo usuário ou listados como pendência abaixo. O detalhe por ID e arquivo está em `rodada-N/consolidado.md`.

**Rodada 5 e revisão final (`/simplify`, `/code-review`, `/security-review`) não rodaram**: o usuário pediu para preparar o deploy, commitar e dar push depois da rodada 4. As correções da rodada 4 e o ajuste de fuso não foram reauditados pelos agentes — só cobertos por testes.

## Decisões do usuário
- Visão é só visão: liberação de visão e quem está fora da casa só leem.
- Descrição de lançamento até 120 caracteres; convite repetido revoga o anterior.
- Quem deve e está fora da casa pode avisar que pagou (nasce pendente) e desfazer o aviso enquanto pendente.
- Pedido de alteração é decidido só por quem está no lançamento.
- Fechamento do grupo: cada um quita o que é seu, com pagamento de acerto estornável.
- Despesa de grupo: só lança quem paga ou participa; exclui o autor.
- Fuso do app fixado: `TZ_APP`, padrão `America/Sao_Paulo`.

## Pendências conhecidas (não corrigidas)
- "Eu" cru nas partes da fatura do cartão (`cards.service.ts`) e no "Quem paga" da importação.
- Plano de transferências do grupo não é recalculado ao excluir despesa sem pagamento num mês parcial (refaz no próximo fechamento).
- "Lançado" em `fechamento.tsx` usa `createdAt` como fallback e pode mostrar o dia seguinte.
- Excluir lançamento manual com declaração de pagamento pendente apaga a declaração em cascata (anterior à família).
- `cadastro.tsx` e `convite.tsx` têm o mesmo padrão de sessão do bug do convite da família (não relatado).
- Ex-dono que saiu da casa aparece como "Pessoa sem nome".
- Prévia de importação recebendo JSON em vez de arquivo dá 500 (anterior à família).
- Sugestões não tratadas: INI-010/011 (r2), INI-011/012 (r3).

## Linha de base × final
- Início: API 518, web 9 arquivos, shared 5 arquivos.
- Final: API 573 + 3 do fuso, web 107, shared 62; typecheck e lint ok. Prettier segue acusando 33 arquivos antigos fora do escopo.

## Dados de teste no banco de desenvolvimento
Contas e dados com prefixo `qa-ini-`, `qa-exp-`, `qa-ini-r2..r4-`, `qa-exp-r2..r4-` e `qa-fix-`, além de `dono-familia@exemplo.test` / `membro-familia@exemplo.test`. Ficam só no banco local (não vão para o Railway). Não foram apagados.

## Uso da conta
Início da rodada 2: janela de 5h em 50%. Ao fim da rodada 4: 46% (janela nova), semanal 19%.
