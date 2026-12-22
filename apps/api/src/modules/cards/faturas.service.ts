import { Prisma, type PrismaClient } from '@prisma/client';
import { ErroNaoEncontrado } from '../../lib/erros.js';
import { autoresPara, type Acesso, type Contexto } from '../../lib/contexto.js';
import { recalcularSituacao } from '../entries/pagamentos.service.js';

type Transacao = Prisma.TransactionClient;
type Cliente = PrismaClient | Prisma.TransactionClient;

/**
 * Um dia dentro de um mês, sem estourar para o mês seguinte.
 *
 * `Math.min` com o último dia porque nem todo mês tem dia 31: um cartão que vence dia 31
 * venceria em 3 de março se o `Date` "corrigisse" 31 de fevereiro sozinho.
 */
function diaNoMes(mes: string, dia: number): Date {
  const [ano, numero] = mes.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano!, numero!, 0)).getUTCDate();

  return new Date(Date.UTC(ano!, numero! - 1, Math.min(dia, ultimoDia)));
}

/** Anda `quantidade` meses a partir de um AAAA-MM. Negativo volta. */
export function somarMeses(mes: string, quantidade: number): string {
  const [ano, numero] = mes.split('-').map(Number);
  const data = new Date(Date.UTC(ano!, numero! - 1 + quantidade, 1));

  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * O mês de referência de uma fatura é o mês em que ela **vence**.
 *
 * É como o banco a chama e como se fala dela: a fatura que fecha em 30/08 e é paga em 06/09 é
 * "a fatura de setembro". Quem pensa no mês das compras chama a mesma de agosto, e as duas
 * leituras convivem — por isso a tela diz as duas (`Venc. setembro · ref. agosto`).
 *
 * Já foi o contrário aqui, e o erro era sutil: o vencimento saía no mês de referência e o
 * fechamento também, então a fatura vencia **antes** de fechar. A primeira correção mandou o
 * vencimento para o mês seguinte, o que arruma o sinal e erra a metade: quem se move é o
 * fechamento, para trás.
 */
export function calcularVencimento(mesDeReferencia: string, diaDeVencimento: number): Date {
  return diaNoMes(mesDeReferencia, diaDeVencimento);
}

/**
 * Quando a fatura fecha: depois disso a compra vai para a próxima.
 *
 * Com o dia de fechamento **antes** do de vencimento — `fecha 9, vence 10` — os dois caem no
 * mesmo mês. Com ele depois — `fecha 30, vence 6`, o arranjo mais comum — o fechamento é no
 * mês anterior: a fatura de setembro fecha em 30/08 e é paga em 06/09.
 *
 * O empate (`fecha 10, vence 10`) vai para o mês anterior junto: fechar e vencer no mesmo dia
 * não daria tempo de pagar o que acabou de entrar.
 */
export function calcularFechamento(
  mesDeReferencia: string,
  diaDeFechamento: number,
  diaDeVencimento: number,
): Date {
  const mes = diaDeFechamento < diaDeVencimento ? mesDeReferencia : somarMeses(mesDeReferencia, -1);

  return diaNoMes(mes, diaDeFechamento);
}

/**
 * Encontra ou cria a fatura do mês, sempre em transação com quem chamou.
 *
 * `upsert` sobre o único (cartão, mês) em vez de buscar-e-criar: duas importações
 * simultâneas do mesmo mês criariam duas faturas, e os lançamentos se dividiriam entre
 * elas sem nenhuma delas bater com o extrato.
 */
export async function obterOuCriarFatura(
  tx: Transacao,
  cartaoId: string,
  mesDeReferencia: string,
  cartao: { dueDay: number; closingDay: number },
) {
  return tx.invoice.upsert({
    where: { cardId_referenceMonth: { cardId: cartaoId, referenceMonth: mesDeReferencia } },
    create: {
      cardId: cartaoId,
      referenceMonth: mesDeReferencia,
      closingDate: calcularFechamento(mesDeReferencia, cartao.closingDay, cartao.dueDay),
      dueDate: calcularVencimento(mesDeReferencia, cartao.dueDay),
    },
    update: {},
  });
}

/**
 * Recalcula o total da fatura e sincroniza a obrigação do dono.
 *
 * É **uma** obrigação por fatura, não uma por lançamento: ninguém paga cada compra, paga a
 * fatura. Uma por lançamento duplicaria a dívida (a fatura já é o agregado) e faria o
 * estorno precisar cancelar obrigação individual, em vez de só reduzir o total daqui.
 *
 * Chamada depois de qualquer alteração em lançamentos ou pagamentos.
 */
export async function sincronizarFatura(tx: Transacao, faturaId: string) {
  const fatura = await tx.invoice.findUniqueOrThrow({
    where: { id: faturaId },
    select: {
      id: true,
      referenceMonth: true,
      dueDate: true,
      status: true,
      card: { select: { name: true, ownerUserId: true, spaceId: true } },
    },
  });

  const somaLancamentos = await tx.invoiceEntry.aggregate({
    where: { invoiceId: faturaId },
    _sum: { amount: true },
  });

  const total = somaLancamentos._sum.amount ?? new Prisma.Decimal(0);

  /**
   * A estimativa sai do título quando o extrato daquela fatura já chegou.
   *
   * A assinatura projetada entra no total para o orçamento do mês que vem não ser
   * surpreendido — enquanto não há extrato, ela é a melhor informação disponível. Chegado o
   * extrato, ele é a verdade sobre o que o banco vai cobrar, e uma projeção que ele não
   * trouxe deixou de ser dívida: o corte de cabelo de R$ 40,00 não foi pago no cartão.
   *
   * Mantê-la no título tinha efeito prático, não só estético: a fatura de setembro pedia
   * R$ 3.636,73 enquanto o banco cobrava R$ 3.596,73, e pagar o que o banco cobra deixava o
   * título em `PARTIAL` com R$ 40,00 em aberto **para sempre** — nunca quitava.
   *
   * A linha continua na fatura, como previsto. Ela não virou mentira, virou estimativa que
   * não se confirmou naquele mês, e some da tela não ajudaria ninguém a entender isso.
   *
   * O corte é o mesmo da tela (`projected` **e** sem parcelamento): a parcela futura é
   * compromisso contratado e continua no título, tenha o extrato chegado ou não.
   */
  /*
   * "Já chegou extrato desta fatura" é ter ao menos uma linha **não projetada** — é isso que
   * `projected: false` significa: apareceu num extrato.
   *
   * `importBatchId` não serve de sinal, e foi o primeiro erro: a parcela projetada nos meses
   * seguintes é criada pelo lote da importação que criou o parcelamento e carrega o id dele,
   * então setembro parecia ter extrato por causa da parcela 4/10 lançada em agosto.
   *
   * **A data de fechamento também não serve**, e foi o segundo. "Já passou do fechamento"
   * parece o sinal certo — o ciclo acabou, o banco não vai cobrar mais nada ali — mas é uma
   * regra que depende do relógio sobre um valor que fica **gravado**: a obrigação mudaria de
   * significado com a virada do dia, sem nenhuma escrita que a recalculasse, e o mesmo
   * código daria respostas diferentes conforme a hora do teste. Pior, apagaria justamente o
   * que a projeção existe para fazer: pôr a assinatura do mês no orçamento antes do extrato.
   *
   * Uma fatura sem extrato com assinatura projetada continua, portanto, gerando título. Se a
   * cobrança não vai acontecer, quem sabe disso é a pessoa — e apagar a linha projetada na
   * tela da fatura resolve, agora que apagar de fato gruda.
   */
  const comExtrato = await tx.invoiceEntry.count({
    where: { invoiceId: faturaId, projected: false },
  });

  const estimado =
    comExtrato > 0
      ? ((
          await tx.invoiceEntry.aggregate({
            where: { invoiceId: faturaId, projected: true, installmentId: null },
            _sum: { amount: true },
          })
        )._sum.amount ?? new Prisma.Decimal(0))
      : new Prisma.Decimal(0);

  const cobravel = total.minus(estimado);

  // Estorno pode deixar o total negativo (mais crédito que compra no mês). A obrigação
  // não aceita valor negativo, e nem faria sentido: não se "deve menos que zero".
  const totalDevido = cobravel.isNegative() ? new Prisma.Decimal(0) : cobravel;

  // A ficha do titular **no espaço do cartão**: o mesmo usuário tem uma ficha em cada casa
  // de que participa, e a dívida da fatura é da casa onde o cartão está.
  const dono = await tx.person.findFirstOrThrow({
    where: { userId: fatura.card.ownerUserId, spaceId: fatura.card.spaceId },
    select: { id: true },
  });

  const existente = await tx.obligation.findFirst({
    where: { originType: 'INVOICE', originId: faturaId },
    select: { id: true, settledAmount: true },
  });

  const dados = {
    description: `Fatura ${fatura.card.name} ${fatura.referenceMonth}`,
    amount: totalDevido,
    dueDate: fatura.dueDate,
    paymentMethod: 'CREDIT_CARD' as const,
    // O `settledAmount` vem junto, preso ao novo total, porque ele é cache do que os
    // pagamentos dizem e ainda guarda o valor da fatura anterior. Quando o total encolhe —
    // um estorno, ou a exclusão da importação —, o banco recusa o estado intermediário
    // pelo CHECK de `settledAmount <= amount`, e a operação inteira falha antes de o
    // `recalcularSituacao` abaixo ter a chance de corrigir o cache.
    ...(existente
      ? {
          settledAmount: existente.settledAmount.greaterThan(totalDevido)
            ? totalDevido
            : existente.settledAmount,
        }
      : {}),
  };

  // A situação da obrigação não é decidida aqui: ela é recalculada a partir dos
  // pagamentos, que são a fonte única da verdade sobre o que foi pago.
  const obrigacaoId = existente
    ? (await tx.obligation.update({ where: { id: existente.id }, data: dados })).id
    : (
        await tx.obligation.create({
          data: {
            ...dados,
            debtorId: dono.id,
            // Nulo porque a contraparte é a instituição do cartão, não uma pessoa.
            creditorId: null,
            originType: 'INVOICE',
            originId: faturaId,
          },
        })
      ).id;

  await recalcularSituacao(tx, obrigacaoId);

  const quitada = await tx.obligation.findUniqueOrThrow({
    where: { id: obrigacaoId },
    select: { status: true },
  });

  await tx.invoice.update({
    where: { id: faturaId },
    data: {
      total,
      // A fatura só vira PAID sozinha; fechar é decisão de quem administra o cartão.
      ...(quitada.status === 'SETTLED' && fatura.status === 'OPEN'
        ? { status: 'PAID' as const }
        : {}),
    },
  });
}

/**
 * Cria, atualiza e cancela os "a receber" das cotas de um lançamento rateado.
 *
 * O lançamento rateado gera obrigações que **coexistem** com a da fatura e não a anulam: o
 * dono continua devendo o valor cheio ao cartão, e cada participante passa a dever a sua
 * cota ao dono. Abater uma da outra faria a fatura parecer menor do que é.
 *
 * Uma obrigação por cota, com `originId` apontando para a **cota**. Com N cotas por compra,
 * apontar para o lançamento tornaria impossível saber qual obrigação é de qual pessoa — e
 * era exatamente o que o modelo antigo, de uma pessoa só, permitia.
 *
 * Cota que deixou de existir tem a obrigação **cancelada**, não apagada: se já houve
 * pagamento parcial, apagar sumiria com o registro de um dinheiro que trocou de mãos.
 */
export async function sincronizarRateio(tx: Transacao, lancamentoId: string) {
  const lancamento = await tx.invoiceEntry.findUniqueOrThrow({
    where: { id: lancamentoId },
    select: {
      id: true,
      description: true,
      categoryId: true,
      note: true,
      cotas: { select: { id: true, personId: true, amount: true } },
      invoice: {
        select: { dueDate: true, card: { select: { ownerUserId: true, spaceId: true } } },
      },
    },
  });

  const dono = await tx.person.findFirstOrThrow({
    where: {
      userId: lancamento.invoice.card.ownerUserId,
      spaceId: lancamento.invoice.card.spaceId,
    },
    select: { id: true },
  });

  const idsDasCotas = lancamento.cotas.map((cota) => cota.id);

  const existentes = await tx.obligation.findMany({
    where: { originType: 'CARD_ENTRY', originId: { in: idsDasCotas } },
    select: { id: true, originId: true, settledAmount: true },
  });

  const porCota = new Map(existentes.map((obrigacao) => [obrigacao.originId, obrigacao]));

  for (const cota of lancamento.cotas) {
    const dados = {
      description: lancamento.description,
      amount: cota.amount,
      dueDate: lancamento.invoice.dueDate,
      paymentMethod: 'CREDIT_CARD' as const,
      // A cota herda a categoria **e a observação** da compra: é o mesmo gasto visto do
      // outro lado, e escrever duas vezes a mesma coisa só cria chance de divergir.
      categoryId: lancamento.categoryId,
      note: lancamento.note,
    };

    const existente = porCota.get(cota.id);

    if (existente) {
      await tx.obligation.update({
        where: { id: existente.id },
        data: {
          ...dados,
          debtorId: cota.personId,
          creditorId: dono.id,
          // O valor liquidado é cache dos pagamentos e pode passar da cota nova quando ela
          // encolhe; sem prendê-lo, o CHECK do banco derruba a transação.
          settledAmount: existente.settledAmount.greaterThan(cota.amount)
            ? cota.amount
            : existente.settledAmount,
          status: existente.settledAmount.greaterThan(0) ? 'PARTIAL' : 'OPEN',
          // Reabrir a cota limpa a baixa: o que estava quitado voltou a ser devido.
          settledAt: null,
        },
      });

      continue;
    }

    await tx.obligation.create({
      data: {
        ...dados,
        debtorId: cota.personId,
        creditorId: dono.id,
        originType: 'CARD_ENTRY',
        originId: cota.id,
      },
    });
  }
}

/**
 * Cancela a obrigação de uma cota que está saindo do rateio.
 *
 * Chamada **antes** de a cota ser apagada, e não depois: com a cota fora do banco, o
 * `originId` da obrigação não aponta mais para nada e não há como saber a qual lançamento
 * ela pertencia. Sobrariam cobranças órfãs contra pessoas que já não devem.
 *
 * Cancela, não apaga: se já houve pagamento parcial, apagar sumiria com o registro de um
 * dinheiro que trocou de mãos.
 */
export async function cancelarCota(tx: Transacao, cotaId: string) {
  await tx.obligation.updateMany({
    where: { originType: 'CARD_ENTRY', originId: cotaId },
    data: { status: 'CANCELLED', settledAt: null },
  });
}

/**
 * O filtro dos cartões que o pedinte enxerga: do espaço ativo e de um autor visível.
 *
 * Cartão é coisa **com autor**, e não cadastro da casa: estar no mesmo espaço não basta,
 * nem para o dono do espaço. Sem a liberação do titular (`ViewGrant`), a fatura dele
 * continua dele — e quem não vê também não edita.
 */
export async function filtroDeCartoesVisiveis(
  prisma: Cliente,
  ctx: Contexto,
  acesso: Acesso,
): Promise<Prisma.CreditCardWhereInput> {
  // Visão é só visão: a liberação mostra a fatura do titular, mas só ele mexe no cartão,
  // importa, rateia, categoriza, fecha ou apaga.
  return { spaceId: ctx.espacoId, ownerUserId: { in: await autoresPara(prisma, ctx, acesso) } };
}

export async function carregarCartaoDoDono(
  prisma: Cliente,
  cartaoId: string,
  ctx: Contexto,
  acesso: Acesso,
) {
  const cartao = await prisma.creditCard.findFirst({
    where: { id: cartaoId, ...(await filtroDeCartoesVisiveis(prisma, ctx, acesso)) },
  });

  if (!cartao) {
    throw new ErroNaoEncontrado('Cartão não encontrado');
  }

  return cartao;
}
