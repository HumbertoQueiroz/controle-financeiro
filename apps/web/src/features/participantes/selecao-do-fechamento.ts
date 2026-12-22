import type { FechamentoDoParticipante } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { quitavelNoFechamento } from '@/features/lancamentos/acoes-do-lancamento';

/** Um título como o fechamento com um participante o devolve. */
export type TituloDoFechamento = FechamentoDoParticipante['aReceber'][number];

/**
 * O que está marcado para quitar e quanto isso soma.
 *
 * O saldo é recalculado a partir do que está marcado, e não do total que veio da API:
 * desmarcar uma conta precisa mudar o número na hora, senão a pessoa confirma um acerto
 * diferente do que está vendo.
 *
 * A soma é por `restanteNoAcerto`, e não por `restante` (EXP-025): o acerto desconta também
 * o que já foi declarado e espera confirmação. Somar o `restante` cobraria de novo o que a
 * pessoa já avisou que pagou.
 *
 * O título de outra casa e o que aguarda confirmação nunca estão marcados: a quitação os
 * recusaria, e somá-los prometeria um acerto que o botão não consegue fazer.
 */
export function selecaoDoFechamento(
  aReceberTodos: TituloDoFechamento[],
  aPagarTodos: TituloDoFechamento[],
  desmarcados: ReadonlySet<string>,
) {
  const marcados = (itens: TituloDoFechamento[]) =>
    itens.filter((item) => quitavelNoFechamento(item) && !desmarcados.has(item.id));
  const somar = (itens: TituloDoFechamento[]) =>
    somarCentavos(itens.map((item) => paraCentavos(item.restanteNoAcerto)));

  const aReceber = marcados(aReceberTodos);
  const aPagar = marcados(aPagarTodos);
  const totalAReceber = somar(aReceber);
  const totalAPagar = somar(aPagar);

  // Quanto do acerto já venceu. É o número que muda o tom da conversa: R$ 500 a receber
  // com R$ 450 vencidos não é a mesma situação de R$ 500 que ainda vão vencer.
  const vencido = (itens: TituloDoFechamento[]) => somar(itens.filter((item) => item.atrasado));

  return {
    ids: [...aReceber, ...aPagar].map((item) => item.id),
    totalAReceber: deCentavos(totalAReceber),
    totalAPagar: deCentavos(totalAPagar),
    vencidoAReceber: deCentavos(vencido(aReceber)),
    vencidoAPagar: deCentavos(vencido(aPagar)),
    saldoEmCentavos: totalAReceber - totalAPagar,
  };
}
