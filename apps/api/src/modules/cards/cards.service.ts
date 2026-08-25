import type { Prisma, PrismaClient } from '@prisma/client';
import type { AtualizarCartao, CriarCartao, RatearLancamento } from '@controle/shared';
import {
  corDaPaleta,
  deCentavos,
  dividirEmPartesIguais,
  paraCentavos,
  somarCentavos,
} from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { normalizarDescricao } from '../../lib/dedupe.js';
import { carregarFornecedores } from '../fornecedores/fornecedores.service.js';
import {
  calcularFechamento,
  calcularVencimento,
  cancelarCota,
  carregarCartaoDoDono,
  sincronizarFatura,
  sincronizarRateio,
} from './faturas.service.js';

interface CartaoDoBanco {
  id: string;
  name: string;
  brand: string | null;
  lastFour: string | null;
  closingDay: number;
  dueDay: number;
  active: boolean;
  shared: boolean;
  color: string | null;
}

function paraSaida(cartao: CartaoDoBanco) {
  return {
    id: cartao.id,
    nome: cartao.name,
    bandeira: cartao.brand,
    finalDoCartao: cartao.lastFour,
    diaDeFechamento: cartao.closingDay,
    diaDeVencimento: cartao.dueDay,
    ativo: cartao.active,
    compartilhado: cartao.shared,
    cor: cartao.color,
  };
}

export async function listar(prisma: PrismaClient, donoId: string) {
  const cartoes = await prisma.creditCard.findMany({
    where: { ownerUserId: donoId },
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
  });

  return cartoes.map(paraSaida);
}

export async function criar(prisma: PrismaClient, donoId: string, dados: CriarCartao) {
  // A cor gira a paleta pela ordem de cadastro, como a das pessoas: sortear faria dois
  // cartões cadastrados em seguida saírem iguais, e a cor existe para distingui-los.
  const quantos = await prisma.creditCard.count({ where: { ownerUserId: donoId } });

  const cartao = await prisma.creditCard.create({
    data: {
      ownerUserId: donoId,
      name: dados.nome,
      brand: dados.bandeira ?? null,
      lastFour: dados.finalDoCartao ?? null,
      closingDay: dados.diaDeFechamento,
      dueDay: dados.diaDeVencimento,
      shared: dados.compartilhado,
      color: dados.cor ?? corDaPaleta(quantos),
    },
  });

  return paraSaida(cartao);
}

export async function atualizar(
  prisma: PrismaClient,
  cartaoId: string,
  donoId: string,
  dados: AtualizarCartao,
) {
  const anterior = await carregarCartaoDoDono(prisma, cartaoId, donoId);

  const cartao = await prisma.$transaction(async (tx) => {
    const atualizado = await tx.creditCard.update({
      where: { id: cartaoId },
      data: {
        ...(dados.nome !== undefined && { name: dados.nome }),
        ...(dados.bandeira !== undefined && { brand: dados.bandeira || null }),
        ...(dados.finalDoCartao !== undefined && { lastFour: dados.finalDoCartao || null }),
        ...(dados.diaDeFechamento !== undefined && { closingDay: dados.diaDeFechamento }),
        ...(dados.diaDeVencimento !== undefined && { dueDay: dados.diaDeVencimento }),
        ...(dados.ativo !== undefined && { active: dados.ativo }),
        ...(dados.compartilhado !== undefined && { shared: dados.compartilhado }),
        ...(dados.cor !== undefined && { color: dados.cor }),
      },
    });

    const mudouOsDias =
      atualizado.closingDay !== anterior.closingDay || atualizado.dueDay !== anterior.dueDay;

    if (mudouOsDias) {
      await recalcularDatasDasFaturasAbertas(tx, atualizado);
    }

    return atualizado;
  });

  return paraSaida(cartao);
}

/**
 * Reaplica os dias do cartão às faturas que ainda estão abertas.
 *
 * A fatura guarda as datas calculadas na criação, e não uma referência ao cartão. Sem este
 * passo, corrigir o dia de vencimento não mudaria nada na tela — a pessoa veria o cartão
 * dizendo "vence dia 10" e a fatura do mês dizendo dia 15, e concluiria, com razão, que a
 * edição não funciona.
 *
 * Fatura fechada ou paga fica como está: a data dela é o que de fato aconteceu, e reescrever
 * o passado para combinar com uma configuração de hoje seria falsificar o histórico. A
 * obrigação da fatura é sincronizada junto, porque o vencimento dela sai daqui.
 */
async function recalcularDatasDasFaturasAbertas(
  tx: Prisma.TransactionClient,
  cartao: { id: string; closingDay: number; dueDay: number },
) {
  const abertas = await tx.invoice.findMany({
    where: { cardId: cartao.id, status: 'OPEN' },
    select: { id: true, referenceMonth: true },
  });

  for (const fatura of abertas) {
    await tx.invoice.update({
      where: { id: fatura.id },
      data: {
        closingDate: calcularFechamento(fatura.referenceMonth, cartao.closingDay),
        dueDate: calcularVencimento(fatura.referenceMonth, cartao.dueDay),
      },
    });

    await sincronizarFatura(tx, fatura.id);
  }
}

export async function listarFaturas(prisma: PrismaClient, cartaoId: string, donoId: string) {
  await carregarCartaoDoDono(prisma, cartaoId, donoId);

  const faturas = await prisma.invoice.findMany({
    where: { cardId: cartaoId },
    orderBy: { referenceMonth: 'desc' },
    select: {
      id: true,
      cardId: true,
      referenceMonth: true,
      closingDate: true,
      dueDate: true,
      status: true,
      total: true,
    },
  });

  // Quanto já foi pago vem da obrigação da fatura, que é onde os pagamentos vivem desde
  // que passaram a ser um conceito único no sistema.
  const obrigacoes = await prisma.obligation.findMany({
    where: { originType: 'INVOICE', originId: { in: faturas.map((fatura) => fatura.id) } },
    select: { originId: true, settledAmount: true },
  });

  const pagoPorFatura = new Map(
    obrigacoes.map((obrigacao) => [obrigacao.originId, obrigacao.settledAmount.toString()]),
  );

  const naturezas = await somasPorNatureza(
    prisma,
    faturas.map((fatura) => fatura.id),
  );

  return faturas.map((fatura) => ({
    id: fatura.id,
    cartaoId: fatura.cardId,
    mesDeReferencia: fatura.referenceMonth,
    fechamento: fatura.closingDate,
    vencimento: fatura.dueDate,
    status: fatura.status,
    total: fatura.total.toString(),
    ...(naturezas.get(fatura.id) ?? { totalRealizado: '0.00', totalPrevisto: '0.00' }),
    totalPago: pagoPorFatura.get(fatura.id) ?? '0',
  }));
}

/**
 * Quanto de cada fatura já veio de extrato e quanto ainda é previsão.
 *
 * Um `groupBy` para a lista inteira, e não uma consulta por fatura: a tela do cartão mostra
 * doze meses de uma vez, e somar linha a linha ali seriam doze idas ao banco para desenhar
 * uma lista.
 */
async function somasPorNatureza(prisma: PrismaClient, faturaIds: string[]) {
  const mapa = new Map<string, { totalRealizado: string; totalPrevisto: string }>();

  if (faturaIds.length === 0) return mapa;

  const somas = await prisma.invoiceEntry.groupBy({
    by: ['invoiceId', 'projected'],
    where: { invoiceId: { in: faturaIds } },
    _sum: { amount: true },
  });

  for (const soma of somas) {
    const atual = mapa.get(soma.invoiceId) ?? { totalRealizado: '0.00', totalPrevisto: '0.00' };
    const valor = deCentavos(paraCentavos((soma._sum.amount ?? 0).toString()));

    mapa.set(soma.invoiceId, {
      ...atual,
      ...(soma.projected ? { totalPrevisto: valor } : { totalRealizado: valor }),
    });
  }

  return mapa;
}

/**
 * Uma fatura só, com o nome do cartão a que pertence.
 *
 * O total pago sai da obrigação da fatura, e não da soma dos pagamentos, pelo mesmo motivo
 * de `listarFaturas`: a obrigação é onde os pagamentos vivem, e ler de dois lugares
 * diferentes é como as duas telas passariam a mostrar números diferentes.
 */
export async function buscarFatura(prisma: PrismaClient, faturaId: string, donoId: string) {
  const fatura = await prisma.invoice.findFirst({
    where: { id: faturaId, card: { ownerUserId: donoId } },
    select: {
      id: true,
      cardId: true,
      referenceMonth: true,
      closingDate: true,
      dueDate: true,
      status: true,
      total: true,
      card: { select: { name: true } },
    },
  });

  if (!fatura) throw new ErroNaoEncontrado('Fatura não encontrada');

  const obrigacao = await prisma.obligation.findFirst({
    where: { originType: 'INVOICE', originId: fatura.id },
    select: { settledAmount: true },
  });

  const naturezas = await somasPorNatureza(prisma, [fatura.id]);

  return {
    id: fatura.id,
    cartaoId: fatura.cardId,
    cartao: fatura.card.name,
    mesDeReferencia: fatura.referenceMonth,
    fechamento: fatura.closingDate,
    vencimento: fatura.dueDate,
    status: fatura.status,
    total: fatura.total.toString(),
    ...(naturezas.get(fatura.id) ?? { totalRealizado: '0.00', totalPrevisto: '0.00' }),
    totalPago: obrigacao?.settledAmount.toString() ?? '0',
  };
}

async function carregarFaturaDoDono(prisma: PrismaClient, faturaId: string, donoId: string) {
  const fatura = await prisma.invoice.findFirst({
    where: { id: faturaId, card: { ownerUserId: donoId } },
    select: { id: true, status: true },
  });

  if (!fatura) {
    throw new ErroNaoEncontrado('Fatura não encontrada');
  }

  return fatura;
}

export async function listarLancamentos(prisma: PrismaClient, faturaId: string, donoId: string) {
  await carregarFaturaDoDono(prisma, faturaId, donoId);

  const lancamentos = await prisma.invoiceEntry.findMany({
    where: { invoiceId: faturaId },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      date: true,
      description: true,
      amount: true,
      installmentNumber: true,
      installmentTotal: true,
      projected: true,
      note: true,
      categoryId: true,
      category: { select: { id: true, name: true, color: true } },
      cotas: {
        select: {
          personId: true,
          amount: true,
          person: { select: { name: true, color: true } },
        },
        orderBy: { person: { name: 'asc' } },
      },
    },
  });

  const fornecedores = await carregarFornecedores(prisma, donoId);

  return lancamentos.map((lancamento) => ({
    id: lancamento.id,
    data: lancamento.date,
    descricao: lancamento.description,
    valor: lancamento.amount.toString(),
    parcelaNumero: lancamento.installmentNumber,
    parcelaTotal: lancamento.installmentTotal,
    projetado: lancamento.projected,
    observacao: lancamento.note,
    categoriaId: lancamento.categoryId,
    categoriaNome: lancamento.category?.name ?? null,
    categoriaCor: lancamento.category?.color ?? null,
    cotas: lancamento.cotas.map((cota) => ({
      pessoaId: cota.personId,
      nome: cota.person.name,
      cor: cota.person.color,
      valor: cota.amount.toString(),
    })),
    // O que resta depois das cotas é seu. A soma das cotas nunca passa do valor da compra,
    // então isto nunca fica negativo.
    suaParte: deCentavos(
      paraCentavos(lancamento.amount.toString()) -
        somarCentavos(lancamento.cotas.map((cota) => paraCentavos(cota.amount.toString()))),
    ),
    apelido: fornecedores.get(normalizarDescricao(lancamento.description))?.nickname ?? null,
  }));
}

/**
 * Escreve ou apaga a observação de uma linha da fatura.
 *
 * A descrição vem do banco e não dá para mudar: ela entra no `dedupeHash`, e reescrevê-la
 * faria a reimportação do mesmo extrato criar uma linha nova. A observação é o campo que
 * sobra para o contexto.
 *
 * O repasse é sincronizado depois porque a obrigação do terceiro herda a observação: é o
 * mesmo gasto visto do outro lado.
 */
export async function observarLancamento(
  prisma: PrismaClient,
  lancamentoId: string,
  donoId: string,
  observacao: string | null,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: { id: lancamentoId, invoice: { card: { ownerUserId: donoId } } },
    select: { id: true, _count: { select: { cotas: true } } },
  });

  if (!lancamento) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  await prisma.$transaction(async (tx) => {
    await tx.invoiceEntry.update({
      where: { id: lancamentoId },
      data: { note: observacao || null },
    });

    if (lancamento._count.cotas > 0) await sincronizarRateio(tx, lancamentoId);
  });

  return { ok: true };
}

/**
 * Classifica ou reclassifica a categoria de uma linha da fatura.
 *
 * A categoria vive na linha do extrato, e não na obrigação: a pergunta que ela responde é
 * em que se gastou, e isso a importação nem sempre sabe de cara. Poder corrigi-la aqui
 * depois é o que evita reimportar a fatura só para trocar "Outros" por "Farmácia".
 */
export async function categorizarLancamento(
  prisma: PrismaClient,
  lancamentoId: string,
  donoId: string,
  categoriaId: string | null,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: { id: lancamentoId, invoice: { card: { ownerUserId: donoId } } },
    select: { id: true },
  });

  if (!lancamento) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  if (categoriaId) {
    const categoria = await prisma.category.findFirst({
      where: { id: categoriaId, ownerId: donoId },
      select: { id: true },
    });

    if (!categoria) {
      throw new ErroNaoEncontrado('Categoria não encontrada');
    }
  }

  await prisma.invoiceEntry.update({
    where: { id: lancamentoId },
    data: { categoryId: categoriaId },
  });

  return { ok: true };
}

/**
 * Rateia uma compra da fatura entre pessoas — ou desfaz o rateio.
 *
 * É aqui que nasce o "a receber" do README, agora com N participantes em vez de um. O gasto
 * continua sendo dívida do dono com a fatura, e **cada cota** passa a ser dívida de uma
 * pessoa com o dono. As duas coexistem: abater uma da outra faria a fatura parecer menor.
 *
 * A divisão igual é feita **aqui**, e não na tela, para usar a mesma regra de centavo do
 * rateio de grupo: a sobra vai para o primeiro participante, sempre o mesmo, em vez de
 * depender da ordem em que a tela mandou a lista.
 */
export async function ratearLancamento(
  prisma: PrismaClient,
  lancamentoId: string,
  donoId: string,
  dados: RatearLancamento,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: { id: lancamentoId, invoice: { card: { ownerUserId: donoId } } },
    select: { id: true, amount: true, cotas: { select: { id: true, personId: true } } },
  });

  if (!lancamento) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  const cotas = await calcularCotas(prisma, lancamento.amount, donoId, dados);

  // Estorno é crédito, não gasto: ratear um valor negativo criaria cobranças invertidas, em
  // que o outro passaria a ter a receber por uma compra que não fez.
  if (cotas.length > 0 && lancamento.amount.isNegative()) {
    throw new ErroDeRegra('Um estorno não pode ser rateado');
  }

  const total = somarCentavos(cotas.map((cota) => cota.valor));

  if (total > paraCentavos(lancamento.amount.toString())) {
    throw new ErroDeRegra(
      `As cotas somam ${deCentavos(total)} e a compra é de ${lancamento.amount.toString()}`,
    );
  }

  await prisma.$transaction(async (tx) => {
    const querem = new Set(cotas.map((cota) => cota.pessoaId));

    // As cotas que saem são canceladas **antes** de apagadas: com a cota fora do banco, o
    // `originId` da obrigação não aponta para nada e sobraria cobrança órfã.
    for (const cota of lancamento.cotas) {
      if (querem.has(cota.personId)) continue;

      await cancelarCota(tx, cota.id);
      await tx.entryShare.delete({ where: { id: cota.id } });
    }

    for (const cota of cotas) {
      await tx.entryShare.upsert({
        where: { entryId_personId: { entryId: lancamentoId, personId: cota.pessoaId } },
        create: { entryId: lancamentoId, personId: cota.pessoaId, amount: deCentavos(cota.valor) },
        update: { amount: deCentavos(cota.valor) },
      });
    }

    await sincronizarRateio(tx, lancamentoId);
  });

  return { ok: true };
}

/**
 * As cotas em centavos, já validadas contra a agenda de quem rateia.
 *
 * No modo igual, a sua parte entra na divisão mas **não** vira cota: ninguém deve a si
 * mesmo, e uma cota sua criaria uma obrigação de você para você.
 */
async function calcularCotas(
  prisma: PrismaClient,
  valorDaCompra: Prisma.Decimal,
  donoId: string,
  dados: RatearLancamento,
): Promise<{ pessoaId: string; valor: number }[]> {
  const pessoaIds =
    dados.modo === 'IGUAL' ? dados.pessoaIds : dados.cotas.map((cota) => cota.pessoaId);

  if (pessoaIds.length === 0) return [];

  if (new Set(pessoaIds).size !== pessoaIds.length) {
    throw new ErroDeRegra('A mesma pessoa aparece duas vezes no rateio');
  }

  const daAgenda = await prisma.person.count({
    where: { id: { in: pessoaIds }, ownerId: donoId },
  });

  if (daAgenda !== pessoaIds.length) {
    throw new ErroNaoEncontrado('Pessoa não encontrada');
  }

  if (dados.modo === 'VALORES') {
    return dados.cotas.map((cota) => ({
      pessoaId: cota.pessoaId,
      valor: paraCentavos(cota.valor),
    }));
  }

  // A sua parte entra na contagem, e não na lista de cotas: dividir R$ 30 entre você e dois
  // amigos dá R$ 10 para cada, e só os R$ 20 deles viram dívida.
  const partes = dividirEmPartesIguais(
    paraCentavos(valorDaCompra.toString()),
    pessoaIds.length + (dados.incluirVoce ? 1 : 0),
  );

  return pessoaIds.map((pessoaId, indice) => ({ pessoaId, valor: partes[indice]! }));
}

/**
 * Apaga uma linha da fatura.
 *
 * Existe porque o extrato erra: uma cobrança indevida, uma linha que o CSV trouxe duplicada
 * de um jeito que a deduplicação não pegou. Sem isto, a única saída seria desfazer a
 * importação inteira e perder a classificação e o rateio de todas as outras linhas.
 *
 * As cotas são canceladas **antes** de apagadas, como no rateio: a obrigação do terceiro
 * aponta para o id da cota em `originId`, que não é chave estrangeira, e apagar a cota sem
 * cancelar deixaria cobrança órfã contra quem já não deve nada.
 *
 * A fatura é sincronizada no fim porque o total e a obrigação do dono saem da soma das
 * linhas — sem isso a fatura continuaria cobrando um gasto que já não existe.
 */
export async function excluirLancamento(
  prisma: PrismaClient,
  lancamentoId: string,
  donoId: string,
) {
  await prisma.$transaction(async (tx) => {
    const lancamento = await tx.invoiceEntry.findFirst({
      where: { id: lancamentoId, invoice: { card: { ownerUserId: donoId } } },
      select: { id: true, invoiceId: true, cotas: { select: { id: true } } },
    });

    if (!lancamento) {
      throw new ErroNaoEncontrado('Lançamento não encontrado');
    }

    const idsDasCotas = lancamento.cotas.map((cota) => cota.id);

    // Dinheiro que trocou de mãos não se desfaz por aqui. Se alguém já pagou a cota desta
    // compra, apagar o título sumiria com o registro desse pagamento — e a pessoa que pagou
    // ficaria sem prova nenhuma. Cancelar o rateio à mão é o caminho.
    const cotasPagas =
      idsDasCotas.length > 0
        ? await tx.obligation.count({
            where: {
              originType: 'CARD_ENTRY',
              originId: { in: idsDasCotas },
              OR: [{ settledAmount: { gt: 0 } }, { status: 'SETTLED' }],
            },
          })
        : 0;

    if (cotasPagas > 0) {
      throw new ErroDeRegra(
        'Este lançamento tem rateio com pagamento registrado. Estorne o pagamento antes de excluí-lo.',
      );
    }

    for (const cota of lancamento.cotas) {
      await cancelarCota(tx, cota.id);
      await tx.entryShare.delete({ where: { id: cota.id } });
    }

    await tx.invoiceEntry.delete({ where: { id: lancamentoId } });

    await sincronizarFatura(tx, lancamento.invoiceId);
  });

  return { ok: true };
}

export async function fecharFatura(prisma: PrismaClient, faturaId: string, donoId: string) {
  const fatura = await carregarFaturaDoDono(prisma, faturaId, donoId);

  if (fatura.status !== 'OPEN') {
    throw new ErroDeRegra('Esta fatura não está aberta');
  }

  await prisma.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id: faturaId }, data: { status: 'CLOSED' } });
    await sincronizarFatura(tx, faturaId);
  });

  return { ok: true };
}
