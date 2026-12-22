import type { Prisma, PrismaClient } from '@prisma/client';
import type { AtualizarRecorrencia, CriarRecorrencia } from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { autoresPara, type Acesso, type Contexto } from '../../lib/contexto.js';
import { calcularDedupeHash } from '../../lib/dedupe.js';
import { obterOuCriarFatura, sincronizarFatura } from '../cards/faturas.service.js';
import { fichaDoUsuario, garantirCategoriaDoUsuario } from './entries.service.js';

type Transacao = Prisma.TransactionClient;

interface RecorrenciaDoBanco {
  id: string;
  categoryId?: string | null;
  category?: { name: string } | null;
  _count?: { obligations: number };
  direction: 'RECEIVABLE' | 'PAYABLE';
  description: string;
  amount: Prisma.Decimal;
  dayOfMonth: number;
  paymentMethod: 'CASH' | 'BARTER' | 'MEAL_VOUCHER' | 'CREDIT_CARD';
  counterpartyLabel: string | null;
  startsOn: string;
  endsOn: string | null;
  active: boolean;
  cardId?: string | null;
  card?: { name: string } | null;
}

function paraSaida(recorrencia: RecorrenciaDoBanco, hoje = new Date()) {
  return {
    id: recorrencia.id,
    direcao: recorrencia.direction,
    descricao: recorrencia.description,
    valor: recorrencia.amount.toString(),
    diaDoVencimento: recorrencia.dayOfMonth,
    formaDePagamento: recorrencia.paymentMethod,
    contraparte: recorrencia.counterpartyLabel,
    inicioEm: recorrencia.startsOn.trim(),
    fimEm: recorrencia.endsOn?.trim() ?? null,
    ativa: recorrencia.active,
    categoriaId: recorrencia.categoryId ?? null,
    categoria: recorrencia.category?.name ?? null,
    cartaoId: recorrencia.cardId ?? null,
    cartao: recorrencia.card?.name ?? null,
    parcelasGeradas: recorrencia._count?.obligations ?? 0,
    // O próximo vencimento é o que responde "quando isso cai de novo", e é a informação
    // que falta numa lista de recorrências sem ela: o dia do mês sozinho não diz se a
    // vigência já acabou.
    proximoVencimento: proximoVencimento(recorrencia, hoje),
  };
}

/** O vencimento seguinte dentro da vigência, ou nulo quando a recorrência já se esgotou. */
function proximoVencimento(
  recorrencia: { active: boolean; dayOfMonth: number; startsOn: string; endsOn: string | null },
  hoje: Date,
): Date | null {
  if (!recorrencia.active) return null;

  const mesDeHoje = `${hoje.getUTCFullYear()}-${String(hoje.getUTCMonth() + 1).padStart(2, '0')}`;
  const inicio = recorrencia.startsOn.trim();
  const fim = recorrencia.endsOn?.trim();
  const candidato = inicio > mesDeHoje ? inicio : mesDeHoje;

  if (fim && candidato > fim) return null;

  const nesteMes = vencimentoNoMes(candidato, recorrencia.dayOfMonth);

  // Passado o dia neste mês, o próximo é o do mês seguinte — desde que caiba na vigência.
  if (candidato === mesDeHoje && nesteMes < hoje) {
    const [ano, numero] = candidato.split('-').map(Number);
    const seguinte = new Date(Date.UTC(ano!, numero!, 1));
    const mesSeguinte = `${seguinte.getUTCFullYear()}-${String(seguinte.getUTCMonth() + 1).padStart(2, '0')}`;

    if (fim && mesSeguinte > fim) return null;

    return vencimentoNoMes(mesSeguinte, recorrencia.dayOfMonth);
  }

  return nesteMes;
}

/**
 * Vencimento da parcela no mês.
 *
 * `Math.min` com o último dia porque nem todo mês tem dia 31: um salário no dia 31 cairia
 * em 3 de março se o `Date` "corrigisse" 31 de fevereiro sozinho, e a parcela mudaria de mês.
 */
export function vencimentoNoMes(mes: string, diaDoVencimento: number): Date {
  const ano = Number(mes.slice(0, 4));
  const numeroDoMes = Number(mes.slice(5));
  const ultimoDia = new Date(Date.UTC(ano, numeroDoMes, 0)).getUTCDate();

  return new Date(Date.UTC(ano, numeroDoMes - 1, Math.min(diaDoVencimento, ultimoDia)));
}

/**
 * Confirma que o cartão é de quem pediu, no espaço ativo.
 *
 * Do próprio usuário, e não de quem liberou a visão: a assinatura projetada vira dívida na
 * fatura do cartão, e ver o cartão do outro não dá o direito de lançar cobrança nele.
 *
 * Devolve 404 e não 403 quando é de outro dono: responder "existe, mas não é seu" permite
 * varrer ids para descobrir os cartões que há no sistema.
 */
async function garantirCartaoDoDono(prisma: PrismaClient, cartaoId: string, ctx: Contexto) {
  const cartao = await prisma.creditCard.findFirst({
    where: { id: cartaoId, spaceId: ctx.espacoId, ownerUserId: ctx.userId },
    select: { id: true },
  });

  if (!cartao) throw new ErroNaoEncontrado('Cartão não encontrado');

  return cartao;
}

/** A recorrência tem autor: no espaço, cada um vê as suas e as de quem liberou a visão. */
async function filtroVisivel(prisma: PrismaClient | Transacao, ctx: Contexto, acesso: Acesso) {
  // Visão é só visão: a recorrência de quem liberou aparece, mas só o autor a altera.
  return { spaceId: ctx.espacoId, ownerUserId: { in: await autoresPara(prisma, ctx, acesso) } };
}

export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const recorrencias = await prisma.recurrence.findMany({
    where: await filtroVisivel(prisma, ctx, 'leitura'),
    include: {
      category: { select: { name: true } },
      card: { select: { name: true } },
      _count: { select: { obligations: true } },
    },
    orderBy: [{ active: 'desc' }, { description: 'asc' }],
  });

  return recorrencias.map((recorrencia) => paraSaida(recorrencia));
}

export async function criar(prisma: PrismaClient, ctx: Contexto, dados: CriarRecorrencia) {
  if (dados.fimEm && dados.fimEm < dados.inicioEm) {
    throw new ErroDeRegra('O fim da vigência não pode ser antes do início');
  }

  const ficha = await fichaDoUsuario(prisma, ctx);

  if (dados.cartaoId) await garantirCartaoDoDono(prisma, dados.cartaoId, ctx);
  if (dados.categoriaId) await garantirCategoriaDoUsuario(prisma, dados.categoriaId, ctx);

  const recorrencia = await prisma.recurrence.create({
    data: {
      ownerUserId: ctx.userId,
      spaceId: ctx.espacoId,
      personId: ficha.id,
      direction: dados.direcao,
      description: dados.descricao,
      amount: dados.valor,
      // Assinatura no cartão é cobrada no cartão, e a forma de pagamento tem de dizer isso:
      // ela é o eixo por que a home separa os blocos de a pagar, e uma assinatura marcada
      // como dinheiro apareceria no bloco errado.
      paymentMethod: dados.cartaoId ? 'CREDIT_CARD' : dados.formaDePagamento,
      counterpartyLabel: dados.contraparte ?? null,
      dayOfMonth: dados.diaDoVencimento,
      startsOn: dados.inicioEm,
      endsOn: dados.fimEm ?? null,
      categoryId: dados.categoriaId ?? null,
      cardId: dados.cartaoId ?? null,
    },
    include: {
      category: { select: { name: true } },
      card: { select: { name: true } },
      _count: { select: { obligations: true } },
    },
  });

  return paraSaida(recorrencia);
}

export async function atualizar(
  prisma: PrismaClient,
  id: string,
  ctx: Contexto,
  dados: AtualizarRecorrencia,
) {
  // Visão é só visão: quem tem a visão liberada vê a recorrência alheia, mas só o autor a
  // edita — a mesma regra do lançamento.
  const existente = await prisma.recurrence.findFirst({
    where: { id, ...(await filtroVisivel(prisma, ctx, 'escrita')) },
    select: { id: true, startsOn: true },
  });

  if (!existente) {
    throw new ErroNaoEncontrado('Recorrência não encontrada');
  }

  if (dados.fimEm && dados.fimEm < existente.startsOn.trim()) {
    throw new ErroDeRegra('O fim da vigência não pode ser antes do início');
  }

  if (dados.cartaoId) await garantirCartaoDoDono(prisma, dados.cartaoId, ctx);
  if (dados.categoriaId) await garantirCategoriaDoUsuario(prisma, dados.categoriaId, ctx);

  const recorrencia = await prisma.recurrence.update({
    where: { id },
    data: {
      ...(dados.descricao !== undefined && { description: dados.descricao }),
      ...(dados.valor !== undefined && { amount: dados.valor }),
      ...(dados.diaDoVencimento !== undefined && { dayOfMonth: dados.diaDoVencimento }),
      ...(dados.formaDePagamento !== undefined && { paymentMethod: dados.formaDePagamento }),
      ...(dados.contraparte !== undefined && { counterpartyLabel: dados.contraparte || null }),
      ...(dados.fimEm !== undefined && { endsOn: dados.fimEm || null }),
      ...(dados.ativa !== undefined && { active: dados.ativa }),
      ...(dados.categoriaId !== undefined && { categoryId: dados.categoriaId || null }),
      ...(dados.cartaoId !== undefined && {
        cardId: dados.cartaoId,
        // Passar a ser cobrada no cartão muda a forma de pagamento junto, senão a assinatura
        // ficaria no bloco de dinheiro da home cobrando numa fatura.
        ...(dados.cartaoId && { paymentMethod: 'CREDIT_CARD' as const }),
      }),
    },
    include: {
      category: { select: { name: true } },
      card: { select: { name: true } },
      _count: { select: { obligations: true } },
    },
  });

  return paraSaida(recorrencia);
}

/**
 * Encerra a recorrência sem apagar o que ela já gerou.
 *
 * As parcelas passadas são lançamentos de verdade, com baixa e histórico. Apagá-las
 * junto faria o caixa dos meses anteriores mudar retroativamente.
 */
export async function excluir(prisma: PrismaClient, id: string, ctx: Contexto) {
  const existente = await prisma.recurrence.findFirst({
    where: { id, ...(await filtroVisivel(prisma, ctx, 'escrita')) },
    select: { id: true },
  });

  if (!existente) {
    throw new ErroNaoEncontrado('Recorrência não encontrada');
  }

  await prisma.$transaction(async (tx) => {
    // As parcelas futuras ainda sem baixa somem: elas eram só previsão.
    await tx.obligation.deleteMany({
      where: { recurrenceId: id, settledAmount: 0, dueDate: { gt: new Date() } },
    });

    // As projeções na fatura seguem a mesma regra, e por isso saem também: são previsão de
    // uma cobrança que não vai mais acontecer, e deixá-las manteria a assinatura cancelada
    // pesando no orçamento dos próximos meses.
    //
    // Só as **projetadas**: a linha que já veio de extrato é cobrança real e fica, senão
    // cancelar a Netflix hoje mudaria o total de uma fatura que já foi conferida.
    const projecoes = await tx.invoiceEntry.findMany({
      where: { recurrenceId: id, projected: true, date: { gt: new Date() } },
      select: { id: true, invoiceId: true },
    });

    if (projecoes.length > 0) {
      await tx.invoiceEntry.deleteMany({
        where: { id: { in: projecoes.map((projecao) => projecao.id) } },
      });

      for (const faturaId of new Set(projecoes.map((projecao) => projecao.invoiceId))) {
        await sincronizarFatura(tx, faturaId);
      }
    }

    await tx.recurrence.update({ where: { id }, data: { active: false } });
  });

  return { ok: true };
}

function estaVigente(recorrencia: { startsOn: string; endsOn: string | null }, mes: string) {
  const inicio = recorrencia.startsOn.trim();
  const fim = recorrencia.endsOn?.trim();

  return inicio <= mes && (!fim || fim >= mes);
}

/**
 * Garante que as parcelas do mês existam.
 *
 * Chamada quando o orçamento ou a lista do mês é aberta. É idempotente pelo único
 * (recorrência, mês) no banco combinado com `skipDuplicates`: abrir a tela duas vezes não
 * lança o salário duas vezes, nem sob concorrência — checar antes e criar depois teria
 * corrida entre duas abas abertas ao mesmo tempo.
 *
 * As parcelas nascem como obrigações de verdade porque precisam receber baixa e correção
 * individual. Calcular na exibição impediria dizer "este mês recebi menos".
 */
export async function gerarParcelasDoMes(
  prisma: PrismaClient | Transacao,
  ctx: Contexto,
  mes: string,
): Promise<number> {
  // Só as recorrências do próprio usuário. Gerar a parcela é **escrever** no extrato do
  // autor, e visão é só visão: com a liberação, abrir um mês (uma leitura) gravava parcelas
  // no extrato de quem liberou, em qualquer mês que se pedisse. As parcelas que o outro já
  // gerou continuam aparecendo pela leitura normal; as que faltam nascem quando ele abrir o mês.
  const recorrencias = await prisma.recurrence.findMany({
    where: { ...(await filtroVisivel(prisma, ctx, 'escrita')), active: true },
    select: {
      id: true,
      personId: true,
      direction: true,
      description: true,
      amount: true,
      paymentMethod: true,
      counterpartyLabel: true,
      dayOfMonth: true,
      startsOn: true,
      endsOn: true,
      categoryId: true,
      cardId: true,
    },
  });

  const emVigencia = recorrencias.filter((recorrencia) => estaVigente(recorrencia, mes));

  if (emVigencia.length === 0) return 0;

  /**
   * O mês que a pessoa mandou pular não nasce de novo.
   *
   * Excluir a conta do mês apagava a linha — e apagar a linha apaga justamente a marca que
   * torna esta função idempotente, o único (recorrência, mês). A próxima abertura de tela
   * recriava tudo, então excluir respondia sucesso e não mudava nada.
   */
  const pulados = await prisma.recurrenceSkip.findMany({
    where: { recurrenceId: { in: emVigencia.map((item) => item.id) }, referenceMonth: mes },
    select: { recurrenceId: true },
  });

  const pular = new Set(pulados.map((item) => item.recurrenceId));
  const vigentes = emVigencia.filter((recorrencia) => !pular.has(recorrencia.id));

  if (vigentes.length === 0) return 0;

  // A assinatura cobrada no cartão não é obrigação avulsa: ela é uma linha da fatura daquele
  // cartão. Duas coisas seriam duas cobranças do mesmo streaming no mesmo mês.
  const noCartao = vigentes.filter((recorrencia) => recorrencia.cardId !== null);
  const avulsas = vigentes.filter((recorrencia) => recorrencia.cardId === null);

  const projetadas = await projetarNaFatura(prisma, noCartao, mes);

  if (avulsas.length === 0) return projetadas;

  const { count } = await prisma.obligation.createMany({
    data: avulsas.map((recorrencia) => ({
      ...(recorrencia.direction === 'RECEIVABLE'
        ? { creditorId: recorrencia.personId, debtorId: null }
        : { debtorId: recorrencia.personId, creditorId: null }),
      counterpartyLabel: recorrencia.counterpartyLabel,
      description: recorrencia.description,
      amount: recorrencia.amount,
      dueDate: vencimentoNoMes(mes, recorrencia.dayOfMonth),
      paymentMethod: recorrencia.paymentMethod,
      originType: 'RECURRENCE' as const,
      recurrenceId: recorrencia.id,
      referenceMonth: mes,
      // A parcela herda a categoria do molde: classificar o salário uma vez basta.
      categoryId: recorrencia.categoryId,
    })),
    skipDuplicates: true,
  });

  return count + projetadas;
}

/**
 * Lança as assinaturas do mês como linhas **projetadas** da fatura do cartão.
 *
 * Projetada e não confirmada: a cobrança ainda não apareceu em extrato nenhum. O valor entra
 * no total da fatura — e portanto no **previsto** do mês — enquanto o `settledAmount` da
 * obrigação da fatura segue onde estava, que é o **realizado**. É esse par que responde
 * "quanto do mês que vem já está comprometido" antes de o extrato existir.
 *
 * Idempotente pelo único (fatura, recorrência) no banco somado a `skipDuplicates`: abrir o
 * orçamento duas vezes não cobra a Netflix duas vezes, nem sob concorrência entre duas abas.
 *
 * A data é o vencimento da assinatura no mês, e não a data de fechamento da fatura: é o dia
 * em que a cobrança de fato cai, e é por ele que a linha se ordena junto das compras reais.
 */
async function projetarNaFatura(
  prisma: PrismaClient | Transacao,
  recorrencias: {
    id: string;
    cardId: string | null;
    description: string;
    amount: Prisma.Decimal;
    dayOfMonth: number;
    categoryId: string | null;
  }[],
  mes: string,
): Promise<number> {
  if (recorrencias.length === 0) return 0;

  const cartoes = await prisma.creditCard.findMany({
    where: { id: { in: recorrencias.map((recorrencia) => recorrencia.cardId!) } },
    select: { id: true, closingDay: true, dueDay: true },
  });

  const porId = new Map(cartoes.map((cartao) => [cartao.id, cartao]));
  let criadas = 0;

  for (const recorrencia of recorrencias) {
    const cartao = porId.get(recorrencia.cardId!);

    // Cartão apagado deixa a assinatura sem destino. O `onDelete: SetNull` já a devolve para
    // avulsa, então isto só cobre a corrida entre a leitura e a exclusão.
    if (!cartao) continue;

    const fatura = await obterOuCriarFatura(prisma as Transacao, cartao.id, mes, cartao);
    const data = vencimentoNoMes(mes, recorrencia.dayOfMonth);

    const { count } = await prisma.invoiceEntry.createMany({
      data: [
        {
          invoiceId: fatura.id,
          date: data,
          description: recorrencia.description,
          amount: recorrencia.amount,
          projected: true,
          recurrenceId: recorrencia.id,
          categoryId: recorrencia.categoryId,
          dedupeHash: calcularDedupeHash({
            cartaoId: cartao.id,
            mesDeReferencia: mes,
            data,
            descricao: recorrencia.description,
            valor: recorrencia.amount.toString(),
            ocorrencia: 0,
          }),
        },
      ],
      skipDuplicates: true,
    });

    if (count === 0) continue;

    criadas += count;
    await sincronizarFatura(prisma as Transacao, fatura.id);
  }

  return criadas;
}
