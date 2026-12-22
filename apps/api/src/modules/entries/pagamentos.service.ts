import type { Prisma } from '@prisma/client';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { sincronizarPeriodoDaCota } from '../groups/periodo.js';

/**
 * Sempre dentro de transação: quem chama já travou o grupo e a obrigação, na ordem de
 * `lib/travas.ts`, e o recálculo lê o estado final depois das travas.
 */
type Cliente = Prisma.TransactionClient;

/**
 * Recalcula a situação do título a partir dos pagamentos.
 *
 * `settledAmount` e `settledAt` na obrigação deixaram de ser a fonte da verdade e passaram
 * a ser cache do que a tabela de pagamentos diz. Manter os dois lados por conta própria
 * faria eles divergirem no primeiro estorno; recalcular sempre é mais barato que descobrir
 * meses depois que o saldo não bate.
 *
 * A data da baixa é a do **último** pagamento, o que quitou. É esse o momento em que o
 * título saiu do previsto e entrou no caixa.
 *
 * Só entram na conta os pagamentos **confirmados**. Um pagamento que o devedor declarou e
 * o credor ainda não reconheceu não abate nada: se abatesse, quem deve quitaria a própria
 * dívida sozinho, e o credor veria o título sumir da lista de a receber sem ter recebido.
 */
export async function recalcularSituacao(tx: Cliente, obligationId: string) {
  const [obrigacao, pagamentos] = await Promise.all([
    tx.obligation.findUniqueOrThrow({
      where: { id: obligationId },
      select: { amount: true, status: true, originType: true, originId: true },
    }),
    tx.payment.findMany({
      where: { obligationId, confirmed: true },
      select: { amount: true, paidAt: true },
      orderBy: { paidAt: 'asc' },
    }),
  ]);

  const total = paraCentavos(obrigacao.amount.toString());
  const pago = somarCentavos(pagamentos.map((p) => paraCentavos(p.amount.toString())));
  const quitou = pago >= total && total > 0;

  // Cancelada continua cancelada: um pagamento não ressuscita um título desfeito.
  const status =
    obrigacao.status === 'CANCELLED'
      ? 'CANCELLED'
      : quitou
        ? 'SETTLED'
        : pago > 0
          ? 'PARTIAL'
          : 'OPEN';

  await tx.obligation.update({
    where: { id: obligationId },
    data: {
      // Nunca liquidar mais que o devido: o CHECK do banco recusaria, e um pagamento a
      // maior acontece de verdade quando o CSV traz dois meses juntos.
      settledAmount: deCentavos(Math.min(pago, total)),
      settledAt:
        quitou && obrigacao.status !== 'CANCELLED'
          ? (pagamentos[pagamentos.length - 1]?.paidAt ?? new Date())
          : null,
      status,
    },
  });

  /**
   * A fatura acompanha a situação do título dela.
   *
   * `sincronizarFatura` marcava a fatura como paga, mas ela roda quando a **fatura** muda —
   * importação, edição de linha, exclusão — e nunca quando alguém dá baixa no título. Dar
   * baixa quitava a obrigação e deixava a fatura "Em aberto" na tela, até a próxima
   * importação encostar nela por acaso.
   *
   * O caminho de volta também é daqui: estornar a baixa devolve a fatura para aberta. Sem
   * isso, um estorno deixaria uma fatura marcada como paga sem pagamento nenhum — pior que
   * o problema original, porque some da lista de quem tem contas a pagar.
   *
   * Fica em `recalcularSituacao`, e não em `darBaixa`, porque este é o funil por onde passam
   * **todos** os caminhos que mudam a situação: baixa, estorno, confirmação de pagamento
   * declarado e remoção de um pagamento. Em qualquer outro lugar, um deles ficaria de fora.
   */
  if (obrigacao.originType === 'INVOICE' && obrigacao.originId) {
    const fatura = await tx.invoice.findUnique({
      where: { id: obrigacao.originId },
      select: { id: true, status: true },
    });

    if (fatura) {
      const novoStatus =
        status === 'SETTLED' ? 'PAID' : fatura.status === 'PAID' ? 'OPEN' : fatura.status;

      if (novoStatus !== fatura.status) {
        await tx.invoice.update({ where: { id: fatura.id }, data: { status: novoStatus } });
      }
    }
  }

  // O mesmo vale para o fechamento do grupo: o estorno do acerto reabre o período, e a
  // confirmação do último acerto pendente o fecha (EXP-016).
  if (obrigacao.originType === 'GROUP_EXPENSE' && obrigacao.originId) {
    await sincronizarPeriodoDaCota(tx, obrigacao.originId);
  }
}

export interface DadosDoPagamento {
  valor: string;
  pagoEm: Date;
  /**
   * Se o pagamento já vale, ou se aguarda a palavra de quem recebe.
   *
   * Sem valor padrão de propósito: quem cria um pagamento precisa ter decidido de que lado
   * da dívida está quem está registrando. Um `confirmed = true` implícito faria o caminho
   * do devedor nascer confirmado no primeiro lugar onde alguém esquecesse de passar o
   * campo — e o esquecimento não apareceria em teste nenhum, porque tudo continuaria
   * funcionando, só que sem a confirmação.
   */
  confirmed: boolean;
  /** Conta por onde o dinheiro passou. Nulo quando não se sabe. */
  accountId?: string | null;
  /** Acerto, e não dinheiro: abate a dívida e fica fora do saldo da conta. */
  adjustment?: boolean;
  observacao?: string | null;
  dedupeHash?: string | null;
  importBatchId?: string | null;
}

export async function registrarPagamento(
  tx: Cliente,
  obligationId: string,
  dados: DadosDoPagamento,
) {
  const pagamento = await tx.payment.create({
    data: {
      obligationId,
      amount: dados.valor,
      paidAt: dados.pagoEm,
      note: dados.observacao ?? null,
      confirmed: dados.confirmed,
      accountId: dados.accountId ?? null,
      adjustment: dados.adjustment ?? false,
      dedupeHash: dados.dedupeHash ?? null,
      importBatchId: dados.importBatchId ?? null,
    },
  });

  await recalcularSituacao(tx, obligationId);

  return pagamento;
}

export async function removerPagamento(tx: Cliente, pagamentoId: string) {
  const pagamento = await tx.payment.delete({ where: { id: pagamentoId } });

  await recalcularSituacao(tx, pagamento.obligationId);

  return pagamento;
}

/**
 * Confirma um pagamento declarado pelo devedor.
 *
 * `updateMany` com `confirmed: false` no filtro, e não `update` depois de um `if`: dois
 * cliques no botão de confirmar chegariam juntos e passariam pelos dois `if`, e o segundo
 * recalcularia a situação de um pagamento que já valia. Aqui o segundo simplesmente não
 * acha o que atualizar.
 */
export async function confirmarPagamento(tx: Cliente, pagamentoId: string, obligationId: string) {
  const { count } = await tx.payment.updateMany({
    where: { id: pagamentoId, obligationId, confirmed: false },
    data: { confirmed: true },
  });

  if (count > 0) {
    await recalcularSituacao(tx, obligationId);
  }

  return count > 0;
}

export function paraSaidaDePagamento(pagamento: {
  id: string;
  amount: Prisma.Decimal;
  paidAt: Date;
  note: string | null;
  confirmed: boolean;
}) {
  return {
    id: pagamento.id,
    valor: pagamento.amount.toString(),
    pagoEm: pagamento.paidAt,
    observacao: pagamento.note,
    confirmado: pagamento.confirmed,
  };
}
