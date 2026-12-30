import type { Prisma, PrismaClient } from '@prisma/client';
import type { AtualizarCartao, CriarCartao, RatearLancamento } from '@controle/shared';
import { CAMPOS_DO_NOME, nomeDaFicha } from '../../lib/nome-da-ficha.js';
import { levarCotasAsParcelasFuturas } from './parcelas-futuras.js';
import {
  corDaPaleta,
  deCentavos,
  dividirEmPartesIguais,
  paraCentavos,
  somarCentavos,
} from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import type { Acesso, Contexto } from '../../lib/contexto.js';
import { normalizarDescricao } from '../../lib/dedupe.js';
import { carregarFornecedores } from '../fornecedores/fornecedores.service.js';
import {
  calcularFechamento,
  calcularVencimento,
  cancelarCota,
  carregarCartaoDoDono,
  filtroDeCartoesVisiveis,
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
  creditLimit: Prisma.Decimal | null;
}

/** O que o cartão tem tomado hoje, de quem é, e o que ainda vai tomar. */
interface UsoDoCartao {
  usado: number;
  parcelasAVencer: number;
  /** Quanto do `usado` é de cada terceiro. A sua parte sai por subtração. */
  deTerceiros: Map<
    string,
    { pessoaId: string; nome: string; cor: string | null; centavos: number }
  >;
}

/**
 * Quando cada cartão recebeu a última importação de fatura (CSV ou OFX).
 *
 * Sai do `ImportBatch`, que já guarda cada envio: quem olha o cartão — o titular ou quem tem
 * a visão liberada — precisa saber se os números são de hoje ou de três semanas atrás.
 */
async function ultimasImportacoes(
  prisma: PrismaClient,
  cartaoIds: string[],
): Promise<Map<string, Date>> {
  if (cartaoIds.length === 0) return new Map();

  const linhas = await prisma.importBatch.groupBy({
    by: ['cardId'],
    where: { cardId: { in: cartaoIds } },
    _max: { createdAt: true },
  });

  return new Map(
    linhas.flatMap((linha) => (linha._max.createdAt ? [[linha.cardId, linha._max.createdAt]] : [])),
  );
}

function paraSaida(
  cartao: CartaoDoBanco,
  uso: UsoDoCartao = { usado: 0, parcelasAVencer: 0, deTerceiros: new Map() },
  dono: { nome: string; cor: string | null } | null = null,
  ultimaImportacao: Date | null = null,
) {
  const limite = cartao.creditLimit ? paraCentavos(cartao.creditLimit.toString()) : null;

  const deTerceiros = [...uso.deTerceiros.values()];
  const somaDosTerceiros = somarCentavos(deTerceiros.map((parte) => parte.centavos));

  /**
   * A divisão só existe quando há rateio, e traz a sua linha junto.
   *
   * A sua parte sai por subtração — o que sobra do tomado depois das cotas dos outros — e não
   * de uma soma própria: as duas contas precisam fechar com o `usado`, e somar os dois lados
   * separadamente deixaria centavo de arredondamento sobrando entre elas.
   */
  const partes = deTerceiros.length
    ? [
        {
          pessoaId: null,
          nome: dono?.nome ?? 'Eu',
          cor: dono?.cor ?? null,
          valor: deCentavos(uso.usado - somaDosTerceiros),
          sua: true,
        },
        ...deTerceiros.map((parte) => ({
          pessoaId: parte.pessoaId,
          nome: parte.nome,
          cor: parte.cor,
          valor: deCentavos(parte.centavos),
          sua: false,
        })),
      ].sort((a, b) => paraCentavos(b.valor) - paraCentavos(a.valor))
    : [];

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
    limite: limite === null ? null : deCentavos(limite),
    usado: deCentavos(uso.usado),
    // O banco reserva a compra parcelada inteira no limite: as parcelas que ainda vão vencer
    // já estão tomadas, e só voltam ao disponível conforme cada uma é paga. Descontar só o
    // cobrado mostrava R$ 4.438,42 livres num cartão em que o banco dizia R$ 260,44.
    // Pode passar do limite, e o número negativo é a informação: cartão estourado é coisa
    // que se precisa ver, não arredondar para zero.
    disponivel: limite === null ? null : deCentavos(limite - uso.usado - uso.parcelasAVencer),
    parcelasAVencer: deCentavos(uso.parcelasAVencer),
    partes,
    ultimaImportacao,
  };
}

/**
 * Quanto de cada cartão está tomado, e quanto ainda vai tomar.
 *
 * **Usado** é o que o banco já cobrou e ainda não recebeu: as linhas não projetadas das
 * faturas que não estão pagas, menos o que já foi pago nelas. Na fatura atual (a próxima a
 * pagar) entram também as parcelas do mês. Parcela de fatura futura e assinatura
 * projetada ficam de fora — o banco não cobrou nenhuma das duas, e contá-las faria o
 * disponível parecer menor do que o cartão de fato aceita hoje.
 *
 * **Parcelas a vencer** é o outro lado: o que já está contratado e vai ser cobrado nos meses
 * seguintes. Fica separado do usado porque não é gasto deste mês, mas **toma limite**: o
 * banco reserva a compra parcelada inteira, e o disponível desconta as duas coisas.
 *
 * Uma consulta para todos os cartões, e não uma por cartão: a lista mostra todos de uma vez.
 */
async function usoDosCartoes(
  prisma: PrismaClient,
  cartaoIds: string[],
): Promise<Map<string, UsoDoCartao>> {
  const uso = new Map<string, UsoDoCartao>();

  if (cartaoIds.length === 0) return uso;

  const faturas = await prisma.invoice.findMany({
    where: { cardId: { in: cartaoIds } },
    select: {
      id: true,
      cardId: true,
      status: true,
      referenceMonth: true,
      entries: {
        select: {
          amount: true,
          projected: true,
          installmentId: true,
          // As cotas dizem de quem é o que está tomado. Sem elas, um cartão compartilhado
          // mostra R$ 3.029,62 em faturas abertas sem contar que R$ 2.800 são de outra
          // pessoa — e o número sozinho parece apertar um mês que não é seu.
          cotas: {
            select: { amount: true, person: { select: { id: true, name: true, color: true } } },
          },
        },
      },
    },
  });

  // O pago não fica na fatura: quem recebe baixa é a **obrigação** dela. `settledAmount` é o
  // cache que `recalcularSituacao` mantém a partir dos pagamentos confirmados, e é o mesmo
  // número que a tela de contas mostra como baixado.
  const titulos = await prisma.obligation.findMany({
    where: { originType: 'INVOICE', originId: { in: faturas.map((fatura) => fatura.id) } },
    select: { originId: true, settledAmount: true },
  });

  const pagoPorFatura = new Map(
    titulos.map((titulo) => [titulo.originId!, paraCentavos(titulo.settledAmount.toString())]),
  );

  // A fatura que a pessoa vai pagar a seguir: a mais antiga ainda não paga de cada cartão.
  // Ela é a conta de verdade — o que está nela vai ser cobrado, venha o extrato ou não.
  const atualDoCartao = new Map<string, string>();

  for (const fatura of [...faturas].sort((a, b) =>
    a.referenceMonth.localeCompare(b.referenceMonth),
  )) {
    if (fatura.status !== 'PAID' && !atualDoCartao.has(fatura.cardId)) {
      atualDoCartao.set(fatura.cardId, fatura.id);
    }
  }

  for (const fatura of faturas) {
    const atual = uso.get(fatura.cardId) ?? {
      usado: 0,
      parcelasAVencer: 0,
      deTerceiros: new Map<
        string,
        { pessoaId: string; nome: string; cor: string | null; centavos: number }
      >(),
    };

    // Na fatura que está para ser paga, a parcela do mês já é cobrança: é o mesmo número que
    // a tela do cartão chama de "Fatura atual", e mostrar zero de gasto ao lado dele faria o
    // cartão parecer vazio com a fatura na mão. Nas faturas seguintes ela continua sendo
    // compromisso futuro, que aparece em `parcelasAVencer`.
    const ehAtual = atualDoCartao.get(fatura.cardId) === fatura.id;

    const jaCobrada = (linha: { projected: boolean; installmentId: string | null }) =>
      !linha.projected || (ehAtual && linha.installmentId !== null);

    const cobrado = somarCentavos(
      fatura.entries.filter(jaCobrada).map((linha) => paraCentavos(linha.amount.toString())),
    );

    // Só o que é parcela contratada e ainda não virou cobrança. A assinatura projetada não
    // entra: ela pode nem ser cobrada, e somá-la aqui transformaria um palpite em compromisso.
    const contratado = somarCentavos(
      fatura.entries
        .filter((linha) => linha.projected && linha.installmentId !== null && !jaCobrada(linha))
        .map((linha) => paraCentavos(linha.amount.toString())),
    );

    const pago = pagoPorFatura.get(fatura.id) ?? 0;

    // Fatura paga não toma limite, mesmo que o pagamento registrado não bata exatamente com
    // o total: quem marcou como paga disse que o banco recebeu.
    if (fatura.status !== 'PAID') {
      atual.usado += Math.max(cobrado - pago, 0);

      // As cotas acompanham a fatura: quitada, ela deixa de tomar limite de todo mundo.
      for (const linha of fatura.entries) {
        if (!jaCobrada(linha)) continue;

        for (const cota of linha.cotas) {
          const anterior = atual.deTerceiros.get(cota.person.id);

          atual.deTerceiros.set(cota.person.id, {
            pessoaId: cota.person.id,
            nome: cota.person.name,
            cor: cota.person.color,
            centavos: (anterior?.centavos ?? 0) + paraCentavos(cota.amount.toString()),
          });
        }
      }
    }

    atual.parcelasAVencer += contratado;
    uso.set(fatura.cardId, atual);
  }

  return uso;
}

export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const cartoes = await prisma.creditCard.findMany({
    where: await filtroDeCartoesVisiveis(prisma, ctx, 'leitura'),
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
  });

  const [uso, fichas, importacoes] = await Promise.all([
    usoDosCartoes(
      prisma,
      cartoes.map((cartao) => cartao.id),
    ),
    // A ficha espelho do dono: é dela que sai o nome da **sua** linha na divisão. Deixar a
    // tela inventar o rótulo faria a mesma pessoa aparecer com nomes diferentes em duas
    // telas do mesmo app.
    //
    // Com a liberação de outro membro, a lista mistura cartões de titulares diferentes:
    // cada um leva a ficha do **seu** titular, e não a de quem está olhando.
    prisma.person.findMany({
      where: {
        spaceId: ctx.espacoId,
        userId: { in: [...new Set(cartoes.map((cartao) => cartao.ownerUserId))] },
      },
      select: { color: true, ...CAMPOS_DO_NOME },
    }),
    ultimasImportacoes(
      prisma,
      cartoes.map((cartao) => cartao.id),
    ),
  ]);

  // O cartão de outro membro leva o nome dele, e não o "Eu" da ficha dele (EXP-019).
  const fichaPorTitular = new Map(
    fichas.map((ficha) => [
      ficha.userId,
      { nome: nomeDaFicha(ficha, ctx.userId), cor: ficha.color },
    ]),
  );

  return cartoes.map((cartao) =>
    paraSaida(
      cartao,
      uso.get(cartao.id),
      fichaPorTitular.get(cartao.ownerUserId) ?? null,
      importacoes.get(cartao.id) ?? null,
    ),
  );
}

export async function criar(prisma: PrismaClient, ctx: Contexto, dados: CriarCartao) {
  // A cor gira a paleta pela ordem de cadastro, como a das pessoas: sortear faria dois
  // cartões cadastrados em seguida saírem iguais, e a cor existe para distingui-los.
  const quantos = await prisma.creditCard.count({
    where: { spaceId: ctx.espacoId, ownerUserId: ctx.userId },
  });

  const cartao = await prisma.creditCard.create({
    data: {
      ownerUserId: ctx.userId,
      spaceId: ctx.espacoId,
      name: dados.nome,
      brand: dados.bandeira ?? null,
      lastFour: dados.finalDoCartao ?? null,
      closingDay: dados.diaDeFechamento,
      dueDay: dados.diaDeVencimento,
      shared: dados.compartilhado,
      creditLimit: dados.limite ?? null,
      color: dados.cor ?? corDaPaleta(quantos),
    },
  });

  return paraSaida(cartao);
}

export async function atualizar(
  prisma: PrismaClient,
  cartaoId: string,
  ctx: Contexto,
  dados: AtualizarCartao,
) {
  const anterior = await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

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
        // `null` limpa o limite; ausente não mexe. Sem a distinção, apagar o campo na tela
        // não teria como apagar o número no banco.
        ...(dados.limite !== undefined && { creditLimit: dados.limite }),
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

  const importacoes = await ultimasImportacoes(prisma, [cartao.id]);

  return paraSaida(cartao, undefined, null, importacoes.get(cartao.id) ?? null);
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
        closingDate: calcularFechamento(fatura.referenceMonth, cartao.closingDay, cartao.dueDay),
        dueDate: calcularVencimento(fatura.referenceMonth, cartao.dueDay),
      },
    });

    await sincronizarFatura(tx, fatura.id);
  }
}

export async function listarFaturas(prisma: PrismaClient, cartaoId: string, ctx: Contexto) {
  await carregarCartaoDoDono(prisma, cartaoId, ctx, 'leitura');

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
 * O filtro do que é **estimativa** numa fatura: projetado e sem parcelamento por trás.
 *
 * Nem tudo que ainda não veio no extrato é incerto. A parcela 4/10 de um sofá já foi
 * contratada — ela vai ser cobrada, no valor que está ali, e não depende de mais nenhuma
 * decisão de ninguém. A assinatura recorrente projetada é outra coisa: é a aposta de que o
 * mês que vem repete o passado, e um corte de cabelo que talvez não seja pago no cartão.
 *
 * Por isso a divisão da tela não é `projected` puro. `projected` responde "já apareceu em
 * extrato?", que é o que a reconciliação da importação precisa saber; realizado × previsto
 * responde "posso contar com este número?", e para essa pergunta a parcela futura conta.
 */
const ESTIMATIVA = { projected: true, installmentId: null } as const;

/**
 * Quanto de cada fatura é compromisso firme e quanto ainda é estimativa.
 *
 * Duas consultas para a lista inteira, e não uma por fatura: a tela do cartão mostra doze
 * meses de uma vez, e somar linha a linha ali seriam doze idas ao banco para desenhar uma
 * lista. São duas — e não um `groupBy` por `projected` — porque o corte é a combinação de
 * dois campos ({@link ESTIMATIVA}), que `groupBy` não sabe expressar.
 */
export async function somasPorNatureza(
  prisma: Pick<PrismaClient, 'invoiceEntry'>,
  faturaIds: string[],
) {
  const mapa = new Map<string, { totalRealizado: string; totalPrevisto: string }>();

  if (faturaIds.length === 0) return mapa;

  const somar = (where: Prisma.InvoiceEntryWhereInput) =>
    prisma.invoiceEntry.groupBy({
      by: ['invoiceId'],
      where: { invoiceId: { in: faturaIds }, ...where },
      _sum: { amount: true },
    });

  const [firmes, estimadas] = await Promise.all([somar({ NOT: ESTIMATIVA }), somar(ESTIMATIVA)]);

  const acumular = (
    somas: Awaited<ReturnType<typeof somar>>,
    campo: 'totalRealizado' | 'totalPrevisto',
  ) => {
    for (const soma of somas) {
      const atual = mapa.get(soma.invoiceId) ?? { totalRealizado: '0.00', totalPrevisto: '0.00' };

      mapa.set(soma.invoiceId, {
        ...atual,
        [campo]: deCentavos(paraCentavos((soma._sum.amount ?? 0).toString())),
      });
    }
  };

  acumular(firmes, 'totalRealizado');
  acumular(estimadas, 'totalPrevisto');

  return mapa;
}

/**
 * Uma fatura só, com o nome do cartão a que pertence.
 *
 * O total pago sai da obrigação da fatura, e não da soma dos pagamentos, pelo mesmo motivo
 * de `listarFaturas`: a obrigação é onde os pagamentos vivem, e ler de dois lugares
 * diferentes é como as duas telas passariam a mostrar números diferentes.
 */
export async function buscarFatura(prisma: PrismaClient, faturaId: string, ctx: Contexto) {
  const fatura = await prisma.invoice.findFirst({
    where: { id: faturaId, card: await filtroDeCartoesVisiveis(prisma, ctx, 'leitura') },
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

async function carregarFaturaDoDono(
  prisma: PrismaClient,
  faturaId: string,
  ctx: Contexto,
  acesso: Acesso,
) {
  const fatura = await prisma.invoice.findFirst({
    where: { id: faturaId, card: await filtroDeCartoesVisiveis(prisma, ctx, acesso) },
    select: { id: true, status: true },
  });

  if (!fatura) {
    throw new ErroNaoEncontrado('Fatura não encontrada');
  }

  return fatura;
}

export async function listarLancamentos(prisma: PrismaClient, faturaId: string, ctx: Contexto) {
  await carregarFaturaDoDono(prisma, faturaId, ctx, 'leitura');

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
      installmentId: true,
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

  const fornecedores = await carregarFornecedores(prisma, ctx);

  return lancamentos.map((lancamento) => ({
    id: lancamento.id,
    data: lancamento.date,
    descricao: lancamento.description,
    valor: lancamento.amount.toString(),
    parcelaNumero: lancamento.installmentNumber,
    parcelaTotal: lancamento.installmentTotal,
    projetado: lancamento.projected,
    // Projetada com parcelamento por trás não é estimativa: ver ESTIMATIVA.
    estimado: lancamento.projected && lancamento.installmentId === null,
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
  ctx: Contexto,
  observacao: string | null,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: {
      id: lancamentoId,
      invoice: { card: await filtroDeCartoesVisiveis(prisma, ctx, 'escrita') },
    },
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
  ctx: Contexto,
  categoriaId: string | null,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: {
      id: lancamentoId,
      invoice: { card: await filtroDeCartoesVisiveis(prisma, ctx, 'escrita') },
    },
    select: { id: true },
  });

  if (!lancamento) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  if (categoriaId) {
    const categoria = await prisma.category.findFirst({
      where: { id: categoriaId, spaceId: ctx.espacoId },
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
  ctx: Contexto,
  dados: RatearLancamento,
) {
  const lancamento = await prisma.invoiceEntry.findFirst({
    where: {
      id: lancamentoId,
      invoice: { card: await filtroDeCartoesVisiveis(prisma, ctx, 'escrita') },
    },
    select: { id: true, amount: true, cotas: { select: { id: true, personId: true } } },
  });

  if (!lancamento) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  const cotas = await calcularCotas(prisma, lancamento.amount, ctx, dados);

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
    // Compra parcelada é uma compra só: a divisão vale também para as parcelas que vêm.
    await levarCotasAsParcelasFuturas(tx, lancamentoId);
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
  ctx: Contexto,
  dados: RatearLancamento,
): Promise<{ pessoaId: string; valor: number }[]> {
  const pessoaIds =
    dados.modo === 'IGUAL' ? dados.pessoaIds : dados.cotas.map((cota) => cota.pessoaId);

  if (pessoaIds.length === 0) return [];

  if (new Set(pessoaIds).size !== pessoaIds.length) {
    throw new ErroDeRegra('A mesma pessoa aparece duas vezes no rateio');
  }

  const daAgenda = await prisma.person.count({
    where: { id: { in: pessoaIds }, spaceId: ctx.espacoId },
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
export async function excluirLancamento(prisma: PrismaClient, lancamentoId: string, ctx: Contexto) {
  await prisma.$transaction((tx) => apagarLancamento(tx, lancamentoId, ctx));

  return { ok: true };
}

/**
 * O corpo da exclusão, para quem já está numa transação.
 *
 * A importação apaga a compra que o banco cancelou dentro da própria transação dela: abrir
 * outra ali dentro não é possível, e apagar por fora deixaria a janela em que a fatura já
 * mudou e a exclusão ainda não — com o total errado no meio do caminho.
 */
export async function apagarLancamento(
  tx: Prisma.TransactionClient,
  lancamentoId: string,
  ctx: Contexto,
) {
  {
    const lancamento = await tx.invoiceEntry.findFirst({
      where: {
        id: lancamentoId,
        invoice: { card: await filtroDeCartoesVisiveis(tx, ctx, 'escrita') },
      },
      select: {
        id: true,
        invoiceId: true,
        projected: true,
        recurrenceId: true,
        invoice: { select: { referenceMonth: true } },
        cotas: { select: { id: true } },
      },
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

    /**
     * A assinatura projetada sai com a **marca de pular aquele mês**.
     *
     * Só apagar não funcionava: `projetarNaFatura` é idempotente pelo único
     * `(invoiceId, recurrenceId)` somado a `skipDuplicates`, e apagar a linha apaga
     * justamente a marca que impede a recriação. A próxima abertura do orçamento projetava
     * de novo, e a linha voltava — excluir devolvia sucesso e não mudava nada.
     *
     * É a mesma marca da conta avulsa de recorrência, e de propósito: "esta assinatura não
     * é deste mês" é uma coisa só, tenha ela caído em fatura ou em título solto.
     *
     * A recorrência segue viva: o mês seguinte continua sendo projetado.
     */
    if (lancamento.projected && lancamento.recurrenceId) {
      const mes = lancamento.invoice.referenceMonth.trim();

      await tx.recurrenceSkip.upsert({
        where: {
          recurrenceId_referenceMonth: {
            recurrenceId: lancamento.recurrenceId,
            referenceMonth: mes,
          },
        },
        create: { recurrenceId: lancamento.recurrenceId, referenceMonth: mes },
        update: {},
      });
    }

    await tx.invoiceEntry.delete({ where: { id: lancamentoId } });

    await sincronizarFatura(tx, lancamento.invoiceId);
  }
}

export async function fecharFatura(prisma: PrismaClient, faturaId: string, ctx: Contexto) {
  const fatura = await carregarFaturaDoDono(prisma, faturaId, ctx, 'escrita');

  if (fatura.status !== 'OPEN') {
    throw new ErroDeRegra('Esta fatura não está aberta');
  }

  await prisma.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id: faturaId }, data: { status: 'CLOSED' } });
    await sincronizarFatura(tx, faturaId);
  });

  return { ok: true };
}

/**
 * Quem da casa pode receber a liberação do cartão, e o que já recebeu.
 *
 * Todos os outros membros, e não só quem já tem compra repassada: liberar antes da primeira
 * compra é o caso de quem entrega o cartão adicional no mesmo dia. Só o titular consulta.
 */
export async function listarAcessos(prisma: PrismaClient, cartaoId: string, ctx: Contexto) {
  const cartao = await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

  const [membros, acessos] = await Promise.all([
    prisma.member.findMany({
      where: { spaceId: cartao.spaceId, userId: { not: cartao.ownerUserId } },
      select: { userId: true },
    }),
    prisma.cardAccess.findMany({ where: { cardId: cartao.id } }),
  ]);

  const fichas = await prisma.person.findMany({
    where: { spaceId: cartao.spaceId, userId: { in: membros.map((membro) => membro.userId) } },
    select: { color: true, ...CAMPOS_DO_NOME },
  });

  const porUsuario = new Map(acessos.map((acesso) => [acesso.userId, acesso]));

  return fichas
    .map((ficha) => ({
      usuarioId: ficha.userId!,
      nome: nomeDaFicha(ficha, ctx.userId),
      cor: ficha.color,
      verVencimento: porUsuario.get(ficha.userId!)?.showDueDate ?? false,
      verLimite: porUsuario.get(ficha.userId!)?.showLimit ?? false,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** O titular libera, ou recolhe, o vencimento e o limite do cartão para um membro. */
export async function atualizarAcesso(
  prisma: PrismaClient,
  cartaoId: string,
  usuarioId: string,
  ctx: Contexto,
  dados: { verVencimento: boolean; verLimite: boolean },
) {
  const cartao = await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

  // Só membro da casa do cartão: liberar para qualquer id deixaria um titular expor o cartão
  // a quem nem está na família.
  const membro = await prisma.member.findFirst({
    where: { spaceId: cartao.spaceId, userId: usuarioId },
    select: { userId: true },
  });

  if (!membro || usuarioId === cartao.ownerUserId) {
    throw new ErroNaoEncontrado('Membro não encontrado');
  }

  await prisma.cardAccess.upsert({
    where: { cardId_userId: { cardId: cartao.id, userId: usuarioId } },
    create: {
      cardId: cartao.id,
      userId: usuarioId,
      showDueDate: dados.verVencimento,
      showLimit: dados.verLimite,
    },
    update: { showDueDate: dados.verVencimento, showLimit: dados.verLimite },
  });

  return (await listarAcessos(prisma, cartaoId, ctx)).find((item) => item.usuarioId === usuarioId)!;
}

/**
 * Os cartões de outros membros da casa em que você tem compra em aberto: o resumo do familiar.
 *
 * Nome do cartão, titular e a sua parte. Vencimento e limite disponível só saem com a
 * liberação do titular para você — e saem nulos sem ela, para não depender da tela.
 */
export async function listarCartoesQueUso(prisma: PrismaClient, ctx: Contexto) {
  const ficha = await prisma.person.findFirst({
    where: { userId: ctx.userId, spaceId: ctx.espacoId },
    select: { id: true },
  });

  if (!ficha) return [];

  const minhas = await prisma.obligation.findMany({
    where: {
      debtorId: ficha.id,
      originType: 'CARD_ENTRY',
      status: { in: ['OPEN', 'PARTIAL'] },
    },
    select: { originId: true, amount: true, settledAmount: true, dueDate: true },
  });

  if (minhas.length === 0) return [];

  const cotas = await prisma.entryShare.findMany({
    where: { id: { in: minhas.map((item) => item.originId!).filter(Boolean) } },
    select: { id: true, entry: { select: { invoice: { select: { cardId: true } } } } },
  });
  const cartaoDaCota = new Map(cotas.map((cota) => [cota.id, cota.entry.invoice.cardId]));

  const cartoes = await prisma.creditCard.findMany({
    where: {
      id: { in: [...new Set(cartaoDaCota.values())] },
      spaceId: ctx.espacoId,
      ownerUserId: { not: ctx.userId },
    },
    include: { acessos: { where: { userId: ctx.userId } } },
  });

  if (cartoes.length === 0) return [];

  const [uso, titulares, importacoes] = await Promise.all([
    usoDosCartoes(
      prisma,
      cartoes.map((cartao) => cartao.id),
    ),
    prisma.person.findMany({
      where: {
        spaceId: ctx.espacoId,
        userId: { in: cartoes.map((cartao) => cartao.ownerUserId) },
      },
      select: CAMPOS_DO_NOME,
    }),
    ultimasImportacoes(
      prisma,
      cartoes.map((cartao) => cartao.id),
    ),
  ]);

  const nomeDoTitular = new Map(
    titulares.map((titular) => [titular.userId, nomeDaFicha(titular, ctx.userId)]),
  );

  return cartoes.map((cartao) => {
    const acesso = cartao.acessos[0];
    const doCartao = minhas.filter(
      (item) => item.originId && cartaoDaCota.get(item.originId) === cartao.id,
    );
    const suaParte = somarCentavos(
      doCartao.map(
        (item) =>
          paraCentavos(item.amount.toString()) - paraCentavos(item.settledAmount.toString()),
      ),
    );
    // A parte de cada fatura, pelo mês do vencimento: a tela mostra a do mês atual, que é a
    // conta que vem agora, e não a soma de meses que só vencem lá na frente. Só o mês sai
    // daqui, e o mês a pessoa já vê sem a liberação do vencimento.
    const porMes = new Map<string, number>();
    for (const item of doCartao) {
      const mes = item.dueDate.toISOString().slice(0, 7);
      const restante =
        paraCentavos(item.amount.toString()) - paraCentavos(item.settledAmount.toString());
      porMes.set(mes, (porMes.get(mes) ?? 0) + restante);
    }
    const vencimento = doCartao
      .map((item) => item.dueDate)
      .reduce<Date | null>((menor, data) => (!menor || data < menor ? data : menor), null);
    const limite = cartao.creditLimit ? paraCentavos(cartao.creditLimit.toString()) : null;

    return {
      id: cartao.id,
      nome: cartao.name,
      cor: cartao.color,
      titular: nomeDoTitular.get(cartao.ownerUserId) ?? 'Titular',
      suaParte: deCentavos(suaParte),
      porMes: [...porMes.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mes, centavos]) => ({ mes, valor: deCentavos(centavos) })),
      vencimento: acesso?.showDueDate ? vencimento : null,
      disponivel:
        acesso?.showLimit && limite !== null
          ? deCentavos(
              limite -
                (uso.get(cartao.id)?.usado ?? 0) -
                (uso.get(cartao.id)?.parcelasAVencer ?? 0),
            )
          : null,
      verVencimento: acesso?.showDueDate ?? false,
      verLimite: acesso?.showLimit ?? false,
      ultimaImportacao: importacoes.get(cartao.id) ?? null,
    };
  });
}
