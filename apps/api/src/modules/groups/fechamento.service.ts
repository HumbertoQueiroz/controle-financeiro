import type { Prisma, PrismaClient } from '@prisma/client';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { resolverTransferencias, type SaldoDeParticipante } from '../../lib/netting.js';
import { ErroDeRegra } from '../../lib/erros.js';
import { carregarGrupoDoEspaco } from './groups.service.js';
import { fichasPara, type Contexto } from '../../lib/contexto.js';
import { confirmarPagamento, registrarPagamento } from '../entries/pagamentos.service.js';
import { nasceConfirmado } from '../entries/entries.service.js';
import { travarObrigacoes } from '../../lib/travas.js';
import { intervaloDoPeriodo, travarGrupo } from './periodo.js';
import { CAMPOS_DO_NOME, nomeDaFicha } from '../../lib/nome-da-ficha.js';

type Transacao = Prisma.TransactionClient;

interface ApuracaoDoPeriodo {
  totalEmCentavos: number;
  saldos: {
    pessoaId: string;
    nome: string;
    pagouEmCentavos: number;
    deveriaEmCentavos: number;
    saldoEmCentavos: number;
  }[];
  /** Obrigações abertas do período, para serem liquidadas no fechamento. */
  obrigacoes: ObrigacaoAberta[];
}

interface ObrigacaoAberta {
  id: string;
  amount: Prisma.Decimal;
  debtorId: string | null;
  creditorId: string | null;
  debtor: { userId: string | null } | null;
  creditor: { userId: string | null } | null;
  payments: { id: string; amount: Prisma.Decimal; confirmed: boolean }[];
  /** Quem lançou a despesa da cota, para as obrigações entre fichas sem conta. */
  autorDaDespesa: string | null;
}

/**
 * Apura o período: quanto cada um pagou, quanto deveria ter pago, e o saldo.
 *
 * O saldo sai da diferença entre o que a pessoa desembolsou e a soma das cotas dela. É essa
 * conta que o README chama de "o que tem que abater": quem pagou pelos outros tem a
 * receber a diferença, não o valor cheio que colocou.
 */
async function apurar(
  tx: Transacao | PrismaClient,
  grupoId: string,
  periodo: string,
  /** Quem vê: a ficha "Eu" de outra conta aparece com o nome dela (EXP-019). */
  eu: string,
): Promise<ApuracaoDoPeriodo> {
  const { inicio, fim } = intervaloDoPeriodo(periodo);

  const despesas = await tx.groupExpense.findMany({
    where: { event: { groupId: grupoId, date: { gte: inicio, lt: fim } } },
    select: {
      amount: true,
      payerPersonId: true,
      payer: { select: CAMPOS_DO_NOME },
      createdByUserId: true,
      shares: {
        select: { id: true, personId: true, amount: true, person: { select: CAMPOS_DO_NOME } },
      },
    },
  });

  const pagou = new Map<string, number>();
  const deveria = new Map<string, number>();
  const nomes = new Map<string, string>();
  const idsDasCotas: string[] = [];
  const autorPorCota = new Map<string, string | null>();

  for (const despesa of despesas) {
    const valor = paraCentavos(despesa.amount.toString());

    pagou.set(despesa.payerPersonId, (pagou.get(despesa.payerPersonId) ?? 0) + valor);
    nomes.set(despesa.payerPersonId, nomeDaFicha(despesa.payer, eu));

    for (const cota of despesa.shares) {
      const cotaEmCentavos = paraCentavos(cota.amount.toString());

      deveria.set(cota.personId, (deveria.get(cota.personId) ?? 0) + cotaEmCentavos);
      nomes.set(cota.personId, nomeDaFicha(cota.person, eu));
      idsDasCotas.push(cota.id);
      autorPorCota.set(cota.id, despesa.createdByUserId);
    }
  }

  const obrigacoes = idsDasCotas.length
    ? await tx.obligation.findMany({
        where: {
          originType: 'GROUP_EXPENSE',
          originId: { in: idsDasCotas },
          status: { in: ['OPEN', 'PARTIAL'] },
        },
        select: {
          id: true,
          amount: true,
          originId: true,
          debtorId: true,
          creditorId: true,
          debtor: { select: { userId: true } },
          creditor: { select: { userId: true } },
          payments: { select: { id: true, amount: true, confirmed: true } },
        },
      })
    : [];

  const participantes = new Set([...pagou.keys(), ...deveria.keys()]);

  const saldos = [...participantes]
    .map((pessoaId) => {
      const pagouTotal = pagou.get(pessoaId) ?? 0;
      const deveriaTotal = deveria.get(pessoaId) ?? 0;

      return {
        pessoaId,
        nome: nomes.get(pessoaId) ?? 'Participante',
        pagouEmCentavos: pagouTotal,
        deveriaEmCentavos: deveriaTotal,
        saldoEmCentavos: pagouTotal - deveriaTotal,
      };
    })
    .sort((a, b) => b.saldoEmCentavos - a.saldoEmCentavos || a.nome.localeCompare(b.nome));

  return {
    totalEmCentavos: somarCentavos(
      despesas.map((despesa) => paraCentavos(despesa.amount.toString())),
    ),
    saldos,
    obrigacoes: obrigacoes.map(({ originId, ...obrigacao }) => ({
      ...obrigacao,
      autorDaDespesa: (originId && autorPorCota.get(originId)) ?? null,
    })),
  };
}

/**
 * Se a obrigação é de quem fecha: cada um quita o que é seu.
 *
 * É dele a obrigação em que a ficha própria nesta casa é devedora ou credora — a régua de
 * escrita de todo lançamento. A obrigação entre fichas sem conta (o amigo que deve a outro
 * amigo) não é de membro nenhum; quem a quita é quem lançou a despesa, e, nas despesas
 * anteriores ao autor gravado, quem fecha.
 *
 * Quitar a de outro membro seria escrever no extrato dele — inclusive num lançamento que
 * ele mantém privado e que quem fecha nem enxerga.
 */
function ehDeQuemFecha(obrigacao: ObrigacaoAberta, minhaFicha: string | null, userId: string) {
  if (minhaFicha && (obrigacao.debtorId === minhaFicha || obrigacao.creditorId === minhaFicha)) {
    return true;
  }

  const semConta = !obrigacao.debtor?.userId && !obrigacao.creditor?.userId;

  return semConta && (obrigacao.autorDaDespesa === null || obrigacao.autorDaDespesa === userId);
}

/**
 * O que ainda falta acertar na obrigação, descontando também o que já foi **declarado** e
 * aguarda confirmação — o acerto pendente de quem já fechou a parte dele quita a obrigação
 * do lado dele.
 */
function restanteEmCentavos(obrigacao: ObrigacaoAberta) {
  const declarado = somarCentavos(
    obrigacao.payments.map((pagamento) => paraCentavos(pagamento.amount.toString())),
  );

  return paraCentavos(obrigacao.amount.toString()) - declarado;
}

/**
 * Se fechar agora mexeria nesta obrigação: há restante a acertar, ou quem fecha está do lado
 * que confirma e há pagamento pendente. É a mesma conta de `quitarNoFechamento`, para a
 * prévia não oferecer "Fechar a minha parte" a quem já fechou e só espera a confirmação.
 */
function fecharMexeria(obrigacao: ObrigacaoAberta, userId: string) {
  if (restanteEmCentavos(obrigacao) > 0) return true;

  return (
    nasceConfirmado(obrigacao, userId) &&
    obrigacao.payments.some((pagamento) => !pagamento.confirmed)
  );
}

/**
 * Quita uma obrigação no fechamento, como **pagamento**, para que o estorno funcione.
 *
 * O pagamento é um acerto (`adjustment`): quem moveu dinheiro foram as transferências do
 * plano, e a obrigação foi absorvida por elas. Gravar o valor direto em `settledAmount`
 * deixaria o título quitado sem pagamento nenhum — e o estorno responde "não há baixa".
 *
 * A confirmação segue a régua da baixa (`nasceConfirmado`). Quem fecha estando do lado que
 * deve, a outra conta, declara: o acerto nasce pendente e quem recebe confirma (ou fecha o
 * período, que confirma o que estava pendente). Quem fecha do lado que recebe confirma o
 * que o devedor já tinha declarado e acerta o restante.
 *
 * Devolve se mexeu em algo, para o fechamento saber se havia o que fazer.
 */
async function quitarNoFechamento(
  tx: Transacao,
  obrigacao: ObrigacaoAberta,
  userId: string,
  periodo: string,
  pagoEm: Date,
): Promise<boolean> {
  const confirmado = nasceConfirmado(obrigacao, userId);
  let mexeu = false;

  if (confirmado) {
    for (const pagamento of obrigacao.payments.filter((item) => !item.confirmed)) {
      mexeu = (await confirmarPagamento(tx, pagamento.id, obrigacao.id)) || mexeu;
    }
  }

  const restante = restanteEmCentavos(obrigacao);

  if (restante > 0) {
    await registrarPagamento(tx, obrigacao.id, {
      valor: deCentavos(restante),
      pagoEm,
      observacao: `Fechamento do grupo (${periodo})`,
      confirmed: confirmado,
      adjustment: true,
    });
    mexeu = true;
  }

  return mexeu;
}

function montarSaida(
  periodo: string,
  apuracao: ApuracaoDoPeriodo,
  transferencias: { dePessoaId: string; paraPessoaId: string; centavos: number }[],
) {
  const nomePor = new Map(apuracao.saldos.map((saldo) => [saldo.pessoaId, saldo.nome]));

  return {
    periodo,
    totalDoPeriodo: deCentavos(apuracao.totalEmCentavos),
    saldos: apuracao.saldos.map((saldo) => ({
      pessoaId: saldo.pessoaId,
      nome: saldo.nome,
      pagou: deCentavos(saldo.pagouEmCentavos),
      deveria: deCentavos(saldo.deveriaEmCentavos),
      saldo: deCentavos(saldo.saldoEmCentavos),
    })),
    transferencias: transferencias.map((transferencia) => ({
      dePessoaId: transferencia.dePessoaId,
      de: nomePor.get(transferencia.dePessoaId) ?? 'Participante',
      paraPessoaId: transferencia.paraPessoaId,
      para: nomePor.get(transferencia.paraPessoaId) ?? 'Participante',
      valor: deCentavos(transferencia.centavos),
    })),
  };
}

/**
 * Prévia do fechamento, sem gravar nada.
 *
 * Existe porque fechar o mês liquida obrigações, e ninguém deve descobrir o resultado
 * depois de ele já ter acontecido.
 */
export async function preverFechamento(
  prisma: PrismaClient,
  grupoId: string,
  ctx: Contexto,
  periodo: string,
) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const apuracao = await apurar(prisma, grupoId, periodo, ctx.userId);
  const saldosParaNetting: SaldoDeParticipante[] = apuracao.saldos.map((saldo) => ({
    pessoaId: saldo.pessoaId,
    saldoEmCentavos: saldo.saldoEmCentavos,
  }));

  const [minhaFicha = null] = await fichasPara(prisma, ctx, 'escrita');

  return {
    ...montarSaida(periodo, apuracao, resolverTransferencias(saldosParaNetting)),
    // Cada um quita o que é seu: a prévia diz quantas obrigações abertas fechar agora quitaria
    // (as de quem pede) e quantas estão abertas no período ao todo.
    // Só conta a que fechar de fato mexeria (EXP-018): a obrigação com o acerto pendente de
    // quem já fechou não é mais "sua em aberto" para ele.
    obrigacoesSuas: apuracao.obrigacoes.filter(
      (obrigacao) =>
        ehDeQuemFecha(obrigacao, minhaFicha, ctx.userId) && fecharMexeria(obrigacao, ctx.userId),
    ).length,
    obrigacoesEmAberto: apuracao.obrigacoes.length,
  };
}

/**
 * Fecha o período **para quem fecha**: grava o plano de transferências e quita as obrigações
 * dele no período (`ehDeQuemFecha`). As dos outros membros ficam abertas até cada um fechar.
 *
 * O período só fica `CLOSED` quando não sobra obrigação aberta nele; até lá ele continua
 * `OPEN`, com o plano gravado, e outro membro pode fechar a parte dele. O plano sai das
 * despesas, e não das obrigações abertas, então é o mesmo em todo fechamento parcial.
 *
 * Tudo numa transação. Um fechamento pela metade — plano gravado, obrigações de quem fechou
 * ainda abertas — faria o mês seguinte cobrar de novo o que já foi acertado.
 */
export async function fecharPeriodo(
  prisma: PrismaClient,
  grupoId: string,
  ctx: Contexto,
  periodo: string,
) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const [minhaFicha = null] = await fichasPara(prisma, ctx, 'escrita');

  return prisma.$transaction(async (tx) => {
    // Serializa os fechamentos do grupo (EXP-015): o segundo pedido espera o primeiro e apura
    // depois dele, com os acertos já gravados. Tudo o que decide vem **depois** da trava.
    await travarGrupo(tx, grupoId);

    const preliminar = await apurar(tx, grupoId, periodo, ctx.userId);

    // Depois do grupo, as obrigações abertas do período, em ordem de id — a ordem do sistema
    // (`lib/travas.ts`). A baixa, o estorno e a quitação por participante também travam o
    // grupo do título antes dele, então fazem fila com o fechamento (EXP-022). Depois, apura
    // de novo com tudo travado.
    const ids = preliminar.obrigacoes.map((obrigacao) => obrigacao.id);

    await travarObrigacoes(tx, ids);

    const apuracao = ids.length > 0 ? await apurar(tx, grupoId, periodo, ctx.userId) : preliminar;

    // "Já foi fechado" só quando de fato não sobra nada (EXP-016). Um período fechado que
    // voltou a ter obrigação aberta — estorno do acerto, despesa lançada depois — fecha de
    // novo, como a prévia oferece.
    if (apuracao.obrigacoes.length === 0) {
      const gravado = await tx.settlement.findUnique({
        where: { groupId_period: { groupId: grupoId, period: periodo } },
        select: { status: true },
      });

      throw new ErroDeRegra(
        gravado?.status === 'CLOSED'
          ? 'Este período já foi fechado'
          : 'Não há nada em aberto para fechar neste período',
      );
    }

    const minhas = apuracao.obrigacoes.filter((obrigacao) =>
      ehDeQuemFecha(obrigacao, minhaFicha, ctx.userId),
    );

    const transferencias = resolverTransferencias(
      apuracao.saldos.map((saldo) => ({
        pessoaId: saldo.pessoaId,
        saldoEmCentavos: saldo.saldoEmCentavos,
      })),
    );

    // A baixa é datada no fechamento, e não no vencimento de cada despesa: foi o fechamento
    // que resolveu quem paga quem, e é ele o momento em que aquelas dívidas deixaram de
    // existir individualmente.
    const agora = new Date();
    let quitadas = 0;

    for (const obrigacao of minhas) {
      if (await quitarNoFechamento(tx, obrigacao, ctx.userId, periodo, agora)) quitadas += 1;
    }

    if (quitadas === 0) {
      throw new ErroDeRegra(
        'Você não tem nada em aberto neste período. Cada um quita o que é seu: o restante fica para quem está nas outras despesas.',
      );
    }

    const restantes = await tx.obligation.count({
      where: {
        id: { in: apuracao.obrigacoes.map((obrigacao) => obrigacao.id) },
        status: { in: ['OPEN', 'PARTIAL'] },
      },
    });
    const fechado = restantes === 0;

    const fechamento = await tx.settlement.upsert({
      where: { groupId_period: { groupId: grupoId, period: periodo } },
      create: {
        groupId: grupoId,
        period: periodo,
        status: fechado ? 'CLOSED' : 'OPEN',
        closedAt: fechado ? agora : null,
      },
      update: { status: fechado ? 'CLOSED' : 'OPEN', closedAt: fechado ? agora : null },
      select: { id: true, closedAt: true },
    });

    // Refazer um fechamento aberto não pode empilhar planos antigos ao lado do novo.
    await tx.settlementTransfer.deleteMany({ where: { settlementId: fechamento.id } });

    for (const transferencia of transferencias) {
      await tx.settlementTransfer.create({
        data: {
          settlementId: fechamento.id,
          fromPersonId: transferencia.dePessoaId,
          toPersonId: transferencia.paraPessoaId,
          amount: deCentavos(transferencia.centavos),
        },
      });
    }

    return {
      ...montarSaida(periodo, apuracao, transferencias),
      id: fechamento.id,
      fechadoEm: fechamento.closedAt,
      // O resumo diz o que este fechamento fez, para a tela não anunciar como quitado o que
      // ficou para os outros membros.
      fechado,
      obrigacoesQuitadas: quitadas,
      obrigacoesEmAberto: restantes,
    };
  });
}

export async function listarFechamentos(prisma: PrismaClient, grupoId: string, ctx: Contexto) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const fechamentos = await prisma.settlement.findMany({
    where: { groupId: grupoId },
    orderBy: { period: 'desc' },
    select: {
      id: true,
      period: true,
      status: true,
      closedAt: true,
      transfers: {
        select: {
          fromPersonId: true,
          toPersonId: true,
          amount: true,
          from: { select: CAMPOS_DO_NOME },
          to: { select: CAMPOS_DO_NOME },
        },
      },
    },
  });

  return fechamentos.map((fechamento) => ({
    id: fechamento.id,
    periodo: fechamento.period,
    fechadoEm: fechamento.closedAt,
    // Fechado por inteiro, ou só pela parte de quem já fechou (cada um quita o que é seu).
    fechado: fechamento.status === 'CLOSED',
    transferencias: fechamento.transfers.map((transferencia) => ({
      dePessoaId: transferencia.fromPersonId,
      de: nomeDaFicha(transferencia.from, ctx.userId),
      paraPessoaId: transferencia.toPersonId,
      para: nomeDaFicha(transferencia.to, ctx.userId),
      valor: transferencia.amount.toString(),
    })),
  }));
}
