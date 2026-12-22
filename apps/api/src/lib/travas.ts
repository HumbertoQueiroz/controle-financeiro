import { Prisma } from '@prisma/client';

/**
 * A ordem única das travas de linha do sistema (`SELECT … FOR UPDATE`).
 *
 * Todo caminho que mexe em pagamento trava nesta ordem, e só nela:
 *
 * 1. **Grupo** (`Group`), em ordem de id — quando alguma obrigação envolvida nasceu de despesa
 *    de grupo, ou quando o caminho é do grupo (lançar, excluir despesa, fechar o período).
 * 2. **Obrigações** (`Obligation`), em ordem de id.
 * 3. O resto, que só se toca já com as duas acima na mão: o `Settlement` do período
 *    (`sincronizarPeriodo`) e o contador de fechamento do `Space`.
 *
 * Dois caminhos que travam as mesmas linhas na mesma ordem fazem fila; em ordens diferentes,
 * cada um segura o que o outro espera e o Postgres derruba um deles com deadlock (um 500).
 * Por isso nenhum caminho trava a obrigação antes do grupo dela, e nenhum trava duas
 * obrigações fora da ordem de id.
 */
type Transacao = Prisma.TransactionClient;

function ordenadosSemRepetir(ids: Iterable<string>) {
  return [...new Set(ids)].sort();
}

/** Trava os grupos, em ordem de id. */
export async function travarGrupos(tx: Transacao, grupoIds: Iterable<string>) {
  const ids = ordenadosSemRepetir(grupoIds);

  if (ids.length === 0) return;

  await tx.$queryRaw`SELECT id FROM "Group" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
}

/**
 * Trava as obrigações, em ordem de id, e devolve as que ainda existem.
 *
 * A que sumiu (despesa excluída por outro pedido) não volta na lista: quem chamou responde
 * 404 em vez de tropeçar nela mais adiante.
 */
export async function travarObrigacoes(tx: Transacao, obrigacaoIds: Iterable<string>) {
  const ids = ordenadosSemRepetir(obrigacaoIds);

  if (ids.length === 0) return new Set<string>();

  const travadas = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Obligation" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;

  return new Set(travadas.map((linha) => linha.id));
}

/** Os grupos das obrigações que nasceram de despesa de grupo. */
async function gruposDasObrigacoes(tx: Transacao, obrigacaoIds: string[]) {
  const deGrupo = await tx.obligation.findMany({
    where: { id: { in: obrigacaoIds }, originType: 'GROUP_EXPENSE', originId: { not: null } },
    select: { originId: true },
  });

  if (deGrupo.length === 0) return [];

  const cotas = await tx.expenseShare.findMany({
    where: { id: { in: deGrupo.map((obrigacao) => obrigacao.originId!) } },
    select: { expense: { select: { event: { select: { groupId: true } } } } },
  });

  return cotas.map((cota) => cota.expense.event.groupId);
}

/**
 * Trava o que um pagamento precisa, na ordem do sistema: os grupos das obrigações (as que
 * vêm de despesa de grupo) e depois as obrigações. Devolve as obrigações que ainda existem.
 *
 * O grupo de uma obrigação não muda, então descobri-lo antes da trava é seguro; se a
 * obrigação sumir no meio do caminho, ela simplesmente não volta travada.
 */
export async function travarParaPagamento(tx: Transacao, obrigacaoIds: Iterable<string>) {
  const ids = ordenadosSemRepetir(obrigacaoIds);

  await travarGrupos(tx, await gruposDasObrigacoes(tx, ids));

  return travarObrigacoes(tx, ids);
}
