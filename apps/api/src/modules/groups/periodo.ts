import type { Prisma } from '@prisma/client';
import { travarGrupos } from '../../lib/travas.js';

type Transacao = Prisma.TransactionClient;

/** Primeiro instante do mês e o primeiro do mês seguinte, em UTC. */
export function intervaloDoPeriodo(periodo: string) {
  const [ano, mes] = periodo.split('-').map(Number);

  return {
    inicio: new Date(Date.UTC(ano!, mes! - 1, 1)),
    fim: new Date(Date.UTC(ano!, mes!, 1)),
  };
}

/** O período (`AAAA-MM`) a que uma data de rolê pertence, em UTC — a mesma régua de `apurar`. */
export function periodoDaData(data: Date) {
  return `${data.getUTCFullYear().toString().padStart(4, '0')}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Trava o grupo até o fim da transação.
 *
 * Fechar o período, lançar despesa e excluir despesa mexem nas mesmas obrigações do mesmo
 * período. Sem a trava, dois fechamentos simultâneos (duplo clique, ou dois membros ao mesmo
 * tempo) apuravam o mesmo "sem pagamento" e cada um gravava o acerto inteiro: o título
 * ficava com o dobro pago. Com ela, o segundo espera o primeiro terminar e apura de novo —
 * em READ COMMITTED cada comando enxerga o que o primeiro gravou.
 *
 * É o primeiro degrau da ordem de travas do sistema (`lib/travas.ts`): grupo → obrigações.
 */
export async function travarGrupo(tx: Transacao, grupoId: string) {
  await travarGrupos(tx, [grupoId]);
}

/**
 * Mantém o status gravado do fechamento do período igual ao que as obrigações dizem.
 *
 * Um período `CLOSED` é a promessa de que não sobrou nada a acertar. O estorno do acerto e a
 * despesa lançada depois do fechamento quebram a promessa; deixar o status gravado mentindo
 * fazia a prévia oferecer "Fechar" e o fechamento responder "já foi fechado" (EXP-016). O
 * caminho inverso também vale: o fechamento parcial que ficou `OPEN` esperando o credor
 * confirmar o acerto pendente fecha quando a última obrigação do período é quitada.
 *
 * Só mexe em fechamento que já existe: quem cria o fechamento é `fecharPeriodo`.
 *
 * Roda com o grupo travado (EXP-024). Sem a trava, duas baixas em obrigações diferentes do
 * mesmo período contavam cada uma a outra como aberta, e nenhuma fechava o período; baixa e
 * estorno ao mesmo tempo gravavam um status velho. Todo caminho que muda obrigação de grupo
 * já trava o grupo antes (`travarParaPagamento`), e aqui a trava é repetida por garantia —
 * para quem já a tem, não custa nada. Por vir depois dela, a contagem lê o estado final.
 */
export async function sincronizarPeriodo(tx: Transacao, grupoId: string, periodo: string) {
  await travarGrupo(tx, grupoId);

  const fechamento = await tx.settlement.findUnique({
    where: { groupId_period: { groupId: grupoId, period: periodo } },
    select: { id: true, status: true },
  });

  if (!fechamento) return;

  const { inicio, fim } = intervaloDoPeriodo(periodo);
  const cotas = await tx.expenseShare.findMany({
    where: { expense: { event: { groupId: grupoId, date: { gte: inicio, lt: fim } } } },
    select: { id: true },
  });
  const abertas = cotas.length
    ? await tx.obligation.count({
        where: {
          originType: 'GROUP_EXPENSE',
          originId: { in: cotas.map((cota) => cota.id) },
          status: { in: ['OPEN', 'PARTIAL'] },
        },
      })
    : 0;

  if (abertas > 0 && fechamento.status === 'CLOSED') {
    await tx.settlement.update({
      where: { id: fechamento.id },
      data: { status: 'OPEN', closedAt: null },
    });
  } else if (abertas === 0 && fechamento.status === 'OPEN') {
    await tx.settlement.update({
      where: { id: fechamento.id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
  }
}

/** O mesmo, a partir da cota que originou a obrigação (`originId` de `GROUP_EXPENSE`). */
export async function sincronizarPeriodoDaCota(tx: Transacao, cotaId: string) {
  const cota = await tx.expenseShare.findUnique({
    where: { id: cotaId },
    select: { expense: { select: { event: { select: { groupId: true, date: true } } } } },
  });

  if (!cota) return;

  const { groupId, date } = cota.expense.event;

  await sincronizarPeriodo(tx, groupId, periodoDaData(date));
}
