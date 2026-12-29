import type { Prisma, PrismaClient } from '@prisma/client';
import { cancelarCota, sincronizarRateio } from './faturas.service.js';

type Transacao = Prisma.TransactionClient;

/**
 * Leva a divisão de uma parcela às parcelas futuras do mesmo parcelamento.
 *
 * Uma compra parcelada é uma compra só: dividir a 2/3 com a Diene e deixar a 3/3 inteira com
 * o titular cobrava dela uma parcela e esquecia a outra. A importação já copiava quem paga
 * para todas as parcelas; o rateio feito depois, na fatura, mexia só na linha do mês.
 *
 * Só as **projetadas** e posteriores recebem a divisão: as que já vieram em extrato são fato
 * de outra fatura, e quem quiser dividi-las diferente divide cada uma. Parcela de valor
 * diferente fica de fora, porque as cotas são em reais e não caberiam nela. E parcela futura
 * com cota já paga também fica: refazer a cota apagaria o registro de um dinheiro que trocou
 * de mãos.
 *
 * Com `soSemCota`, só completa parcela que ainda não tem divisão nenhuma — é o modo do
 * preenchimento das compras antigas, que não pode desfazer uma divisão feita de propósito.
 */
export async function levarCotasAsParcelasFuturas(
  tx: Transacao,
  lancamentoId: string,
  { soSemCota = false }: { soSemCota?: boolean } = {},
): Promise<number> {
  const origem = await tx.invoiceEntry.findUniqueOrThrow({
    where: { id: lancamentoId },
    select: {
      installmentId: true,
      installmentNumber: true,
      amount: true,
      cotas: { select: { personId: true, amount: true } },
    },
  });

  if (!origem.installmentId || origem.installmentNumber === null) return 0;

  const futuras = await tx.invoiceEntry.findMany({
    where: {
      installmentId: origem.installmentId,
      projected: true,
      installmentNumber: { gt: origem.installmentNumber },
      amount: origem.amount,
    },
    select: { id: true, cotas: { select: { id: true, personId: true } } },
  });

  const querem = new Map(origem.cotas.map((cota) => [cota.personId, cota.amount]));
  let alteradas = 0;

  for (const futura of futuras) {
    if (soSemCota && futura.cotas.length > 0) continue;

    const comPagamento = await tx.obligation.count({
      where: {
        originType: 'CARD_ENTRY',
        originId: { in: futura.cotas.map((cota) => cota.id) },
        settledAmount: { gt: 0 },
      },
    });

    if (comPagamento > 0) continue;

    for (const cota of futura.cotas) {
      if (querem.has(cota.personId)) continue;

      await cancelarCota(tx, cota.id);
      await tx.entryShare.delete({ where: { id: cota.id } });
    }

    for (const [personId, amount] of querem) {
      await tx.entryShare.upsert({
        where: { entryId_personId: { entryId: futura.id, personId } },
        create: { entryId: futura.id, personId, amount },
        update: { amount },
      });
    }

    await sincronizarRateio(tx, futura.id);
    alteradas += 1;
  }

  return alteradas;
}

/**
 * Completa as compras parceladas que já estavam divididas só numa parcela.
 *
 * Roda na publicação, depois das migrations, e pode rodar quantas vezes for: só preenche
 * parcela futura **sem cota nenhuma**, a partir da última parcela cobrada que tem divisão.
 */
export async function completarParcelasFuturas(prisma: PrismaClient): Promise<number> {
  const origens = await prisma.invoiceEntry.findMany({
    where: { installmentId: { not: null }, projected: false, cotas: { some: {} } },
    select: { id: true, installmentId: true, installmentNumber: true },
    orderBy: { installmentNumber: 'desc' },
  });

  // A parcela cobrada mais recente de cada parcelamento: ela tem a divisão em vigor.
  const porParcelamento = new Map<string, string>();
  for (const origem of origens) {
    if (!porParcelamento.has(origem.installmentId!)) {
      porParcelamento.set(origem.installmentId!, origem.id);
    }
  }

  let total = 0;
  for (const lancamentoId of porParcelamento.values()) {
    total += await prisma.$transaction((tx) =>
      levarCotasAsParcelasFuturas(tx, lancamentoId, { soSemCota: true }),
    );
  }

  return total;
}
