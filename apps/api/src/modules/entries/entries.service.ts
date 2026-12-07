import type { Direction, OriginType, PaymentMethod, Prisma, PrismaClient } from '@prisma/client';
import type {
  AdiarLancamento,
  AtualizarLancamento,
  CriarLancamento,
  DarBaixa,
  Direcao,
} from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import { normalizarDescricao } from '../../lib/dedupe.js';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { garantirContaDoUsuario } from '../accounts/accounts.service.js';
import {
  confirmarPagamento,
  paraSaidaDePagamento,
  recalcularSituacao,
  registrarPagamento,
} from './pagamentos.service.js';

/** Exportado para o fechamento por participante montar a mesma saída de lançamento. */
export const CAMPOS = {
  id: true,
  description: true,
  amount: true,
  settledAmount: true,
  dueDate: true,
  settledAt: true,
  status: true,
  paymentMethod: true,
  originType: true,
  counterpartyLabel: true,
  debtorId: true,
  creditorId: true,
  categoryId: true,
  note: true,
  postponedFrom: true,
  postponedCount: true,
  createdAt: true,
  originId: true,
  // A recorrência e o mês da parcela: é por esse par que se marca um mês como pulado.
  recurrenceId: true,
  referenceMonth: true,
  debtor: { select: { name: true, userId: true } },
  creditor: { select: { name: true, userId: true } },
  category: { select: { name: true, color: true } },
  payments: {
    select: { id: true, amount: true, paidAt: true, note: true, confirmed: true },
    orderBy: { paidAt: 'asc' },
  },
} as const;

type ObrigacaoDoBanco = Prisma.ObligationGetPayload<{ select: typeof CAMPOS }>;

/** Ficha espelho do usuário: é ela que aparece como devedora ou credora do que ele lança. */
export async function fichaDoUsuario(
  prisma: PrismaClient | Prisma.TransactionClient,
  userId: string,
) {
  return prisma.person.findFirstOrThrow({
    where: { userId, ownerId: userId },
    select: { id: true },
  });
}

/** Todas as fichas que apontam para a conta — inclusive as criadas por terceiros. */
export async function fichasDoUsuario(prisma: PrismaClient, userId: string): Promise<string[]> {
  const fichas = await prisma.person.findMany({ where: { userId }, select: { id: true } });

  return fichas.map((ficha) => ficha.id);
}

/**
 * De onde a compra veio, para as obrigações que nasceram de uma linha de fatura.
 *
 * A obrigação guarda `originId` como texto solto, sem chave estrangeira — ela aponta ora
 * para uma cota, ora para uma despesa de grupo, ora para uma fatura, e um `originId` por
 * tipo multiplicaria colunas que ficariam nulas na maior parte das linhas. O preço é este:
 * a origem do cartão se resolve numa consulta à parte, e não numa relação do Prisma.
 */
export interface OrigemNoCartao {
  data: Date;
  cartaoId: string;
  cartao: string;
  cartaoCor: string | null;
  /** Em que fatura a compra caiu, em YYYY-MM. */
  mesDaFatura: string;
  /**
   * O nome que o dono do cartão deu ao fornecedor da compra, quando deu.
   *
   * A descrição da obrigação continua sendo a do banco — é ela que aparece no extrato, e a
   * conferência depende disso. O apelido é só o que se lê em destaque, com a descrição
   * embaixo. Nulo para o que não é uma compra do extrato.
   */
  apelido: string | null;
  /**
   * Quanto da fatura ainda é **estimativa**: a assinatura projetada que nenhum extrato
   * confirmou. Nulo para o que não é obrigação de fatura.
   *
   * Existe para a lista de contas mostrar os mesmos dois números que a lista de faturas do
   * cartão. Um valor só na tela de contas e outro ao abrir a fatura é o tipo de divergência
   * que faz alguém parar de confiar no sistema, mesmo quando os dois estão certos.
   */
  previsto: string | null;
  /** Se essa estimativa já está dentro do valor da obrigação. */
  previstoNoValor: boolean;
  /**
   * A fatura não tem **nenhuma** linha vinda de extrato: é só planejamento.
   *
   * É o que autoriza apagá-la pela lista de contas. Com uma linha do extrato dentro, apagar
   * pela lista destruiria compra de verdade a partir de uma tela que nem as mostra.
   */
  soProjecoes: boolean;
  /** Quanto da fatura foi rateado com outras pessoas. Nulo quando não há rateio. */
  deTerceiros: string | null;
  /** Quanto é de cada terceiro, do maior para o menor. Sem a sua parte, que sai do valor. */
  partes: { pessoaId: string; nome: string; cor: string | null; valor: string }[];
  /** Nome e cor da sua ficha, para a sua linha da divisão. */
  dono: { nome: string; cor: string | null } | null;
}

/**
 * Resolve, de uma vez, o cartão e a data de compra das obrigações de cartão da lista.
 *
 * Uma consulta para todas em vez de uma por linha: um fechamento com trinta compras faria
 * trinta idas ao banco, e o tempo apareceria na tela.
 *
 * `CARD_ENTRY` aponta para a **cota** (`EntryShare`), e não para o lançamento: com N cotas
 * por compra, apontar para o lançamento tornaria impossível saber qual obrigação é de quem.
 * `INVOICE` aponta para a fatura inteira.
 */
export async function origensNoCartao(
  prisma: PrismaClient,
  obrigacoes: { originType: OriginType; originId: string | null }[],
): Promise<Map<string, OrigemNoCartao>> {
  const porCota = obrigacoes
    .filter((item) => item.originType === 'CARD_ENTRY' && item.originId)
    .map((item) => item.originId!);

  const porFatura = obrigacoes
    .filter((item) => item.originType === 'INVOICE' && item.originId)
    .map((item) => item.originId!);

  const mapa = new Map<string, OrigemNoCartao>();

  if (porCota.length === 0 && porFatura.length === 0) return mapa;

  const cartao = { select: { id: true, name: true, color: true } };

  const [cotas, faturas] = await Promise.all([
    porCota.length > 0
      ? prisma.entryShare.findMany({
          where: { id: { in: porCota } },
          select: {
            id: true,
            entry: {
              select: {
                date: true,
                description: true,
                invoice: {
                  select: {
                    referenceMonth: true,
                    card: { select: { id: true, name: true, color: true, ownerUserId: true } },
                  },
                },
              },
            },
          },
        })
      : [],
    porFatura.length > 0
      ? prisma.invoice.findMany({
          where: { id: { in: porFatura } },
          select: { id: true, closingDate: true, referenceMonth: true, card: cartao },
        })
      : [],
  ]);

  // O mesmo corte da tela do cartão: projetada **e** sem parcelamento. A parcela futura é
  // compromisso contratado e conta como firme; a assinatura projetada é a aposta de que o
  // mês repete o passado.
  const [estimadas, comExtrato] =
    porFatura.length > 0
      ? await Promise.all([
          prisma.invoiceEntry.groupBy({
            by: ['invoiceId'],
            where: { invoiceId: { in: porFatura }, projected: true, installmentId: null },
            _sum: { amount: true },
          }),
          prisma.invoiceEntry.groupBy({
            by: ['invoiceId'],
            where: { invoiceId: { in: porFatura }, projected: false },
            _count: { _all: true },
          }),
        ])
      : [[], []];

  // O mesmo critério de `sincronizarFatura`: a estimativa está **fora** do título quando o
  // extrato daquela fatura já chegou. Dentro dele, quem lê precisa saber disso — exibi-la
  // como soma faria a linha ser lida como o dobro do que é.
  const foraDoTitulo = new Set(comExtrato.map((soma) => soma.invoiceId));

  /**
   * Quanto de cada fatura foi repassado.
   *
   * Consultado pelas cotas, e não pelo somatório das obrigações de repasse: a cota é o dado
   * primário, e a obrigação dela pode estar cancelada por um rateio desfeito. Somar as
   * obrigações traria de volta um repasse que já não existe.
   *
   * A soma acontece aqui e não no banco porque `groupBy` não atravessa relação — e são
   * dezenas de cotas por fatura, não milhares.
   */
  const cotasDasFaturas =
    porFatura.length > 0
      ? await prisma.entryShare.findMany({
          where: { entry: { invoiceId: { in: porFatura } } },
          select: {
            amount: true,
            entry: { select: { invoiceId: true } },
            person: { select: { id: true, name: true, color: true } },
          },
        })
      : [];

  const terceirosPorFatura = new Map<string, number>();
  const partesPorFatura = new Map<
    string,
    Map<string, { pessoaId: string; nome: string; cor: string | null; centavos: number }>
  >();

  for (const cota of cotasDasFaturas) {
    const faturaId = cota.entry.invoiceId;
    const centavos = paraCentavos(cota.amount.toString());

    terceirosPorFatura.set(faturaId, (terceirosPorFatura.get(faturaId) ?? 0) + centavos);

    const porPessoa = partesPorFatura.get(faturaId) ?? new Map();
    const atual = porPessoa.get(cota.person.id);

    porPessoa.set(cota.person.id, {
      pessoaId: cota.person.id,
      nome: cota.person.name,
      cor: cota.person.color,
      centavos: (atual?.centavos ?? 0) + centavos,
    });

    partesPorFatura.set(faturaId, porPessoa);
  }

  /**
   * A ficha espelho de quem é dono de cada cartão, para a **sua** linha da divisão.
   *
   * Buscada aqui e não montada na tela: a lista de contas não tem a fatura aberta, e deixá-la
   * inventar o próprio rótulo faria a mesma pessoa aparecer com nomes diferentes em duas telas
   * do mesmo app.
   */
  const donos = new Map<string, { nome: string; cor: string | null }>();

  if (faturas.length > 0) {
    const cartoes = await prisma.creditCard.findMany({
      where: { id: { in: faturas.map((fatura) => fatura.card.id) } },
      select: { id: true, ownerUserId: true },
    });

    const fichas = await prisma.person.findMany({
      where: {
        userId: { in: cartoes.map((cartao) => cartao.ownerUserId) },
        ownerId: { in: cartoes.map((cartao) => cartao.ownerUserId) },
      },
      select: { userId: true, ownerId: true, name: true, color: true },
    });

    const porUsuario = new Map(
      fichas
        .filter((ficha) => ficha.userId === ficha.ownerId)
        .map((ficha) => [ficha.userId!, { nome: ficha.name, cor: ficha.color }]),
    );

    for (const cartao of cartoes) {
      const dono = porUsuario.get(cartao.ownerUserId);

      if (dono) donos.set(cartao.id, dono);
    }
  }

  const previstoPorFatura = new Map(
    estimadas.map((soma) => [
      soma.invoiceId,
      deCentavos(paraCentavos((soma._sum.amount ?? 0).toString())),
    ]),
  );

  // Os apelidos são do **dono do cartão**, e não de quem está olhando o fechamento: o
  // fornecedor é dele, e a pessoa com quem se acerta vê a compra com o nome que ele deu.
  const apelidos = new Map<string, string>();

  if (cotas.length > 0) {
    const fornecedores = await prisma.merchant.findMany({
      where: {
        ownerId: { in: [...new Set(cotas.map((cota) => cota.entry.invoice.card.ownerUserId))] },
        descriptionKey: {
          in: [...new Set(cotas.map((cota) => normalizarDescricao(cota.entry.description)))],
        },
        nickname: { not: null },
      },
      select: { ownerId: true, descriptionKey: true, nickname: true },
    });

    for (const fornecedor of fornecedores) {
      apelidos.set(`${fornecedor.ownerId}|${fornecedor.descriptionKey}`, fornecedor.nickname!);
    }
  }

  for (const cota of cotas) {
    const dono = cota.entry.invoice.card;
    mapa.set(cota.id, {
      data: cota.entry.date,
      cartaoId: dono.id,
      cartao: dono.name,
      cartaoCor: dono.color,
      // `trim` porque a coluna é `CHAR(7)` e o Postgres devolve o texto preenchido à direita.
      mesDaFatura: cota.entry.invoice.referenceMonth.trim(),
      apelido:
        apelidos.get(`${dono.ownerUserId}|${normalizarDescricao(cota.entry.description)}`) ?? null,
      // A cota é de uma compra do extrato: não há estimativa a separar.
      previsto: null,
      previstoNoValor: false,
      soProjecoes: false,
      deTerceiros: null,
      partes: [],
      dono: null,
    });
  }

  for (const fatura of faturas) {
    // A fatura não tem data de compra: ela é o agregado do mês. O fechamento dela é o que
    // mais se aproxima de "quando isto foi lançado".
    mapa.set(fatura.id, {
      data: fatura.closingDate,
      cartaoId: fatura.card.id,
      cartao: fatura.card.name,
      cartaoCor: fatura.card.color,
      mesDaFatura: fatura.referenceMonth.trim(),
      apelido: null,
      previsto: previstoPorFatura.get(fatura.id) ?? null,
      previstoNoValor: !foraDoTitulo.has(fatura.id),
      soProjecoes: !foraDoTitulo.has(fatura.id),
      deTerceiros: terceirosPorFatura.has(fatura.id)
        ? deCentavos(terceirosPorFatura.get(fatura.id)!)
        : null,
      partes: [...(partesPorFatura.get(fatura.id)?.values() ?? [])]
        .map((parte) => ({
          pessoaId: parte.pessoaId,
          nome: parte.nome,
          cor: parte.cor,
          valor: deCentavos(parte.centavos),
        }))
        .sort((a, b) => paraCentavos(b.valor) - paraCentavos(a.valor)),
      dono: donos.get(fatura.card.id) ?? null,
    });
  }

  return mapa;
}

export function paraSaida(
  obrigacao: ObrigacaoDoBanco,
  idsDasFichas: string[],
  origens?: Map<string, OrigemNoCartao>,
) {
  const origem = obrigacao.originId ? origens?.get(obrigacao.originId) : undefined;

  const ehReceber = obrigacao.creditorId !== null && idsDasFichas.includes(obrigacao.creditorId);
  const valor = paraCentavos(obrigacao.amount.toString());
  const liquidado = paraCentavos(obrigacao.settledAmount.toString());

  return {
    id: obrigacao.id,
    direcao: (ehReceber ? 'RECEIVABLE' : 'PAYABLE') as Direcao,
    descricao: obrigacao.description,
    valor: obrigacao.amount.toString(),
    /**
     * A parte da fatura que ainda é estimativa, quando há.
     *
     * Fora de `valor` de propósito: chegado o extrato, a projeção que ele não trouxe deixa de
     * ser dívida e sai do título. Ela continua aparecendo aqui porque some da fatura não —
     * e a lista de contas precisa dizer os mesmos dois números que a lista de faturas diz.
     */
    valorPrevisto: origem?.previsto && origem.previsto !== '0.00' ? origem.previsto : null,
    previstoNoValor: origem?.previstoNoValor ?? false,
    valorDeTerceiros:
      origem?.deTerceiros && origem.deTerceiros !== '0.00' ? origem.deTerceiros : null,
    /**
     * A divisão da fatura, com a sua linha junto e na ordem do maior para o menor.
     *
     * Só existe quando há rateio: uma fatura inteiramente sua não precisa de uma lista de um
     * item para dizer que é toda sua.
     */
    partesDaFatura: origem?.partes.length
      ? [
          {
            pessoaId: null,
            nome: origem.dono?.nome ?? 'Eu',
            cor: origem.dono?.cor ?? null,
            valor: deCentavos(
              valor - somarCentavos(origem.partes.map((parte) => paraCentavos(parte.valor))),
            ),
            sua: true,
          },
          ...origem.partes.map((parte) => ({ ...parte, sua: false })),
        ].sort((a, b) => paraCentavos(b.valor) - paraCentavos(a.valor))
      : [],
    valorLiquidado: obrigacao.settledAmount.toString(),
    restante: deCentavos(valor - liquidado),
    vencimento: obrigacao.dueDate,
    dataDaBaixa: obrigacao.settledAt,
    status: obrigacao.status,
    formaDePagamento: obrigacao.paymentMethod,
    origem: obrigacao.originType,
    contraparte:
      obrigacao.counterpartyLabel ??
      (ehReceber ? (obrigacao.debtor?.name ?? null) : (obrigacao.creditor?.name ?? null)),
    // A ficha do outro lado, quando há uma. É o que distingue "cobrar do Bruno" de "receber
    // da Empresa X": o segundo tem contraparte escrita e pessoa nenhuma.
    contraparteId: ehReceber ? obrigacao.debtorId : obrigacao.creditorId,
    // Só o que foi lançado à mão se edita aqui. Fatura, rateio e repasse se corrigem na
    // origem — editar a obrigação deixaria o valor divergente do que a originou.
    editavel: obrigacao.originType === 'MANUAL' || obrigacao.originType === 'RECURRENCE',
    // A fatura só de projeções entra aqui: é planejamento, e planejamento se desfaz.
    removivel:
      obrigacao.originType === 'MANUAL' ||
      obrigacao.originType === 'RECURRENCE' ||
      (obrigacao.originType === 'INVOICE' && (origem?.soProjecoes ?? false)),
    atrasado: obrigacao.status !== 'SETTLED' && obrigacao.dueDate < new Date(),
    pagamentos: obrigacao.payments.map(paraSaidaDePagamento),
    // Quem confirma é quem recebe, e "eu sou o credor" é exatamente o que `ehReceber` já
    // decidiu. A tela usa isto para mostrar o botão; a autorização de verdade está na rota.
    podeConfirmarPagamentos: ehReceber,
    categoriaId: obrigacao.categoryId,
    categoria: obrigacao.category?.name ?? null,
    categoriaCor: obrigacao.category?.color ?? null,
    observacao: obrigacao.note,
    adiadoDe: obrigacao.postponedFrom,
    vezesAdiado: obrigacao.postponedCount,
    // A data da compra quando ela existe; senão, quando o título foi cadastrado. As duas
    // respondem a mesma pergunta — quando este valor entrou na conta.
    dataDoLancamento: origem?.data ?? obrigacao.createdAt,
    cartaoId: origem?.cartaoId ?? null,
    cartao: origem?.cartao ?? null,
    cartaoCor: origem?.cartaoCor ?? null,
    mesDaFatura: origem?.mesDaFatura ?? null,
    apelido: origem?.apelido ?? null,
  };
}

/**
 * Uma baixa registrada por quem **deve** nasce pendente de confirmação.
 *
 * Quem paga sabe que pagou; quem recebe sabe se o dinheiro chegou. Só a segunda afirmação
 * abate a dívida, senão o devedor quitaria o próprio débito sozinho e o título sumiria da
 * lista de a receber do credor sem nada ter entrado.
 *
 * A pendência só faz sentido quando há **outra conta** para confirmar. Se o credor é a
 * instituição do cartão, uma pessoa sem conta no sistema, ou o próprio usuário, não existe
 * ninguém do outro lado — e um pagamento pendente ali ficaria pendente para sempre,
 * travando um título que nunca mais quitaria.
 */
export function nasceConfirmado(
  obrigacao: Pick<ObrigacaoDoBanco, 'debtor' | 'creditor'>,
  userId: string,
): boolean {
  const souODevedor = obrigacao.debtor?.userId === userId;
  const credorEhOutraConta = Boolean(
    obrigacao.creditor?.userId && obrigacao.creditor.userId !== userId,
  );

  return !(souODevedor && credorEhOutraConta);
}

async function carregarDoUsuario(prisma: PrismaClient, id: string, userId: string) {
  const idsDasFichas = await fichasDoUsuario(prisma, userId);

  const obrigacao = await prisma.obligation.findFirst({
    where: {
      id,
      OR: [{ debtorId: { in: idsDasFichas } }, { creditorId: { in: idsDasFichas } }],
    },
    select: CAMPOS,
  });

  if (!obrigacao) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  return { obrigacao, idsDasFichas };
}

export async function listar(
  prisma: PrismaClient,
  userId: string,
  filtro: {
    direcao: Direcao;
    mes?: string;
    situacao: 'ABERTAS' | 'BAIXADAS' | 'TODAS';
    origem?: OriginType;
    formaDePagamento?: PaymentMethod[];
    incluirAtrasados?: boolean;
  },
) {
  const idsDasFichas = await fichasDoUsuario(prisma, userId);

  const periodo = filtro.mes
    ? {
        gte: new Date(Date.UTC(Number(filtro.mes.slice(0, 4)), Number(filtro.mes.slice(5)) - 1, 1)),
        lt: new Date(Date.UTC(Number(filtro.mes.slice(0, 4)), Number(filtro.mes.slice(5)), 1)),
      }
    : undefined;

  /**
   * O recorte de data: o mês pedido, e — se pedido — o que ficou para trás sem pagar.
   *
   * O ramo dos anteriores é restrito a `OPEN`/`PARTIAL` **dentro dele mesmo**, e não pelo
   * filtro de situação geral: com `situacao=TODAS`, sem essa restrição, abrir setembro
   * arrastaria o histórico inteiro de contas pagas dos meses anteriores.
   *
   * Em `BAIXADAS` o ramo não existe: atrasado é, por definição, o que não teve baixa.
   */
  const recorteDeData: Prisma.ObligationWhereInput =
    periodo && filtro.incluirAtrasados && filtro.situacao !== 'BAIXADAS'
      ? {
          OR: [
            { dueDate: periodo },
            { dueDate: { lt: periodo.gte }, status: { in: ['OPEN', 'PARTIAL'] } },
          ],
        }
      : periodo
        ? { dueDate: periodo }
        : {};

  const obrigacoes = await prisma.obligation.findMany({
    where: {
      // O lado define a direção: a receber é o que cai numa ficha minha como credora.
      ...(filtro.direcao === 'RECEIVABLE'
        ? { creditorId: { in: idsDasFichas } }
        : { debtorId: { in: idsDasFichas } }),
      ...recorteDeData,
      ...(filtro.situacao === 'ABERTAS' ? { status: { in: ['OPEN', 'PARTIAL'] } } : {}),
      ...(filtro.situacao === 'BAIXADAS' ? { status: 'SETTLED' } : {}),
      // Os dois recortes que o dashboard usa para abrir "a lista deste número". Sem eles,
      // tocar em "faturas de cartão R$ 2.060,00" levaria à lista inteira de R$ 4.190,00, e
      // o total da tela de destino não bateria com o do card.
      ...(filtro.origem ? { originType: filtro.origem } : {}),
      ...(filtro.formaDePagamento?.length
        ? { paymentMethod: { in: filtro.formaDePagamento } }
        : {}),
      NOT: { status: 'CANCELLED' },
    },
    select: CAMPOS,
    orderBy: [{ dueDate: 'asc' }, { description: 'asc' }],
  });

  const origens = await origensNoCartao(prisma, obrigacoes);

  return obrigacoes.map((obrigacao) => paraSaida(obrigacao, idsDasFichas, origens));
}

export async function criar(prisma: PrismaClient, userId: string, dados: CriarLancamento) {
  const ficha = await fichaDoUsuario(prisma, userId);

  if (dados.pessoaId) {
    const pessoa = await prisma.person.findFirst({
      where: { id: dados.pessoaId, ownerId: userId },
      select: { id: true },
    });

    if (!pessoa) {
      throw new ErroNaoEncontrado('Pessoa não encontrada');
    }
  }

  if (dados.categoriaId) {
    await garantirCategoriaDoUsuario(prisma, dados.categoriaId, userId);
  }

  const contraparte = dados.pessoaId ?? null;

  const obrigacao = await prisma.obligation.create({
    data: {
      // A receber: eu sou o credor e a contraparte é quem deve. A pagar, o inverso.
      ...(dados.direcao === 'RECEIVABLE'
        ? { creditorId: ficha.id, debtorId: contraparte }
        : { debtorId: ficha.id, creditorId: contraparte }),
      counterpartyLabel: dados.contraparte ?? null,
      description: dados.descricao,
      amount: dados.valor,
      dueDate: dados.vencimento,
      paymentMethod: dados.formaDePagamento,
      originType: 'MANUAL',
      categoryId: dados.categoriaId ?? null,
      note: dados.observacao ?? null,
    },
    select: CAMPOS,
  });

  return paraSaida(obrigacao, await fichasDoUsuario(prisma, userId));
}

export async function atualizar(
  prisma: PrismaClient,
  id: string,
  userId: string,
  dados: AtualizarLancamento,
) {
  const { obrigacao, idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  if (obrigacao.originType !== 'MANUAL' && obrigacao.originType !== 'RECURRENCE') {
    throw new ErroDeRegra('Este lançamento vem de outra tela e precisa ser corrigido lá');
  }

  if (dados.valor !== undefined && paraCentavos(obrigacao.settledAmount.toString()) > 0) {
    // Baixar R$ 100 e depois dizer que a conta era de R$ 50 deixaria liquidado maior que
    // o valor — o banco recusaria, e a mensagem seria incompreensível.
    throw new ErroDeRegra('Estorne a baixa antes de alterar o valor');
  }

  if (dados.pessoaId) {
    const pessoa = await prisma.person.findFirst({
      where: { id: dados.pessoaId, ownerId: userId },
      select: { id: true },
    });

    if (!pessoa) {
      throw new ErroNaoEncontrado('Pessoa não encontrada');
    }
  }

  /**
   * Trocar a contraparte é trocar **o outro lado** da obrigação, não um campo qualquer.
   *
   * Qual lado depende da direção: num a receber eu sou o credor e a contraparte é quem deve;
   * num a pagar, o inverso. Era o campo que faltava — a tela oferecia escolher a pessoa e o
   * serviço ignorava em silêncio, então corrigir "de quem é esta conta" não fazia nada.
   */
  const ehReceber = obrigacao.creditorId !== null && idsDasFichas.includes(obrigacao.creditorId);

  const trocaDeContraparte =
    dados.pessoaId === undefined
      ? {}
      : {
          ...(ehReceber ? { debtorId: dados.pessoaId } : { creditorId: dados.pessoaId }),
          // Escolher alguém da agenda substitui o rótulo escrito à mão, quando o próprio
          // PATCH não manda um novo. `paraSaida` dá precedência ao rótulo, então mantê-lo
          // faria a lista seguir mostrando "Empresa X" depois de a conta passar para a Carla
          // — e a troca pareceria não ter funcionado.
          ...(dados.contraparte === undefined ? { counterpartyLabel: null } : {}),
        };

  const atualizada = await prisma.obligation.update({
    where: { id },
    data: {
      ...trocaDeContraparte,
      ...(dados.descricao !== undefined && { description: dados.descricao }),
      ...(dados.valor !== undefined && { amount: dados.valor }),
      ...(dados.vencimento !== undefined && { dueDate: dados.vencimento }),
      ...(dados.formaDePagamento !== undefined && { paymentMethod: dados.formaDePagamento }),
      ...(dados.contraparte !== undefined && { counterpartyLabel: dados.contraparte || null }),
      ...(dados.categoriaId !== undefined && { categoryId: dados.categoriaId || null }),
      ...(dados.observacao !== undefined && { note: dados.observacao || null }),
    },
    select: CAMPOS,
  });

  return paraSaida(atualizada, idsDasFichas);
}

/**
 * Adia o título para outro mês, preservando o dia do vencimento.
 *
 * Move o `dueDate` em vez de criar um título novo: o combinado com a outra ponta mudou a
 * data, não gerou uma dívida nova. Dois títulos fariam o mesmo valor aparecer duas vezes num
 * relatório de período longo, e o saldo de quem deve sairia dobrado.
 *
 * Vale para os dois lados. Adiar um a pagar é "não paguei este mês"; adiar um a receber é o
 * amigo que combinou de te pagar mês que vem. O mecanismo é o mesmo porque a pagar e a
 * receber são a mesma linha vista das duas pontas.
 *
 * Título com baixa não se adia: o dinheiro já se moveu, e mudar o vencimento depois disso
 * jogaria um pagamento de agosto no orçamento de setembro.
 */
export async function adiar(
  prisma: PrismaClient,
  id: string,
  userId: string,
  dados: AdiarLancamento,
) {
  const { obrigacao, idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  if (obrigacao.status === 'SETTLED') {
    throw new ErroDeRegra('Este título já foi quitado');
  }

  if (paraCentavos(obrigacao.settledAmount.toString()) > 0) {
    throw new ErroDeRegra('Estorne a baixa antes de adiar');
  }

  // A obrigação da fatura não se adia: o vencimento dela vem do dia de vencimento do cartão,
  // e `sincronizarFatura` o reescreveria na próxima alteração da fatura. Quem quer mudar
  // aquela data muda o cartão.
  if (obrigacao.originType === 'INVOICE') {
    throw new ErroDeRegra('A fatura vence no dia do cartão. Ajuste o cartão para mudar a data');
  }

  const vencimentoAtual = obrigacao.dueDate;
  const mesAtual = mesDaData(vencimentoAtual);
  const destino = dados.para ?? somarMesAoMes(mesAtual, 1);

  if (destino <= mesAtual) {
    throw new ErroDeRegra('Só dá para adiar para um mês à frente do vencimento');
  }

  const novoVencimento = mesmoDiaNoMes(destino, vencimentoAtual.getUTCDate());

  const atualizada = await prisma.obligation.update({
    where: { id },
    data: {
      dueDate: novoVencimento,
      // O mês de origem é gravado **uma vez**: adiar duas vezes deve continuar dizendo de
      // onde a conta veio originalmente, não do mês do último adiamento.
      postponedFrom: obrigacao.postponedFrom ?? mesAtual,
      postponedCount: { increment: 1 },
      ...(dados.motivo && {
        note: obrigacao.note ? `${obrigacao.note}\n${dados.motivo}` : dados.motivo,
      }),
    },
    select: CAMPOS,
  });

  return paraSaida(atualizada, idsDasFichas);
}

/** O mês YYYY-MM de uma data, em UTC — o mesmo fuso em que os vencimentos são gravados. */
function mesDaData(data: Date): string {
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}

function somarMesAoMes(mes: string, passos: number): string {
  const [ano, numero] = mes.split('-').map(Number);
  const data = new Date(Date.UTC(ano!, numero! - 1 + passos, 1));

  return mesDaData(data);
}

/**
 * O mesmo dia do mês, no mês de destino.
 *
 * Mês curto usa o último dia disponível, a mesma regra da recorrência: uma conta do dia 31
 * adiada para fevereiro precisa cair no dia 28, e não transbordar para março — que é o que
 * `new Date(ano, 1, 31)` faz sozinho.
 */
function mesmoDiaNoMes(mes: string, dia: number): Date {
  const [ano, numero] = mes.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano!, numero!, 0)).getUTCDate();

  return new Date(Date.UTC(ano!, numero! - 1, Math.min(dia, ultimoDia)));
}

export async function excluir(prisma: PrismaClient, id: string, userId: string) {
  const { obrigacao } = await carregarDoUsuario(prisma, id, userId);

  /**
   * A fatura feita **só de projeções** também sai daqui.
   *
   * Ela nunca se edita nesta tela — o valor vem das linhas do extrato —, mas uma fatura que
   * nenhum extrato confirmou é planejamento, não dívida: a assinatura de R$ 40,00 projetada
   * num mês que veio e passou sem cobrança nenhuma ficava para sempre na lista, marcada como
   * atrasada, sem nada que a resolvesse. "Vem de outra tela" era uma resposta correta que não
   * levava a lugar nenhum.
   *
   * Com **uma** linha de extrato dentro, a recusa continua valendo: apagar por aqui
   * destruiria compra de verdade a partir de uma tela que nem as mostra uma a uma.
   */
  if (obrigacao.originType === 'INVOICE' && obrigacao.originId) {
    const faturaId = obrigacao.originId;

    const fatura = await prisma.invoice.findFirst({
      where: { id: faturaId, card: { ownerUserId: userId } },
      select: { id: true, referenceMonth: true },
    });

    if (!fatura) {
      throw new ErroDeRegra('Este lançamento vem de outra tela e precisa ser removido lá');
    }

    const doExtrato = await prisma.invoiceEntry.count({
      where: { invoiceId: faturaId, projected: false },
    });

    if (doExtrato > 0) {
      throw new ErroDeRegra(
        'Esta fatura tem lançamentos vindos do extrato. Apague-os na tela da fatura',
      );
    }

    await prisma.$transaction(async (tx) => {
      const projetadas = await tx.invoiceEntry.findMany({
        where: { invoiceId: faturaId },
        select: { id: true, recurrenceId: true },
      });

      // A marca de pular, pela mesma razão de sempre: sem ela, abrir o orçamento projetaria
      // tudo de novo e a fatura renasceria com o mesmo valor.
      for (const linha of projetadas) {
        if (!linha.recurrenceId) continue;

        await tx.recurrenceSkip.upsert({
          where: {
            recurrenceId_referenceMonth: {
              recurrenceId: linha.recurrenceId,
              referenceMonth: fatura.referenceMonth.trim(),
            },
          },
          create: {
            recurrenceId: linha.recurrenceId,
            referenceMonth: fatura.referenceMonth.trim(),
          },
          update: {},
        });
      }

      // A obrigação antes da fatura: o `originId` não é chave estrangeira, e apagar a fatura
      // primeiro deixaria um título apontando para o vazio se a segunda operação falhasse.
      await tx.obligation.delete({ where: { id } });
      // As linhas somem por cascata da fatura.
      await tx.invoice.delete({ where: { id: faturaId } });
    });

    return { ok: true };
  }

  if (obrigacao.originType !== 'MANUAL' && obrigacao.originType !== 'RECURRENCE') {
    throw new ErroDeRegra('Este lançamento vem de outra tela e precisa ser removido lá');
  }

  if (paraCentavos(obrigacao.settledAmount.toString()) > 0) {
    // Apagar depois da baixa sumiria com o registro de um dinheiro que trocou de mãos.
    throw new ErroDeRegra('Estorne a baixa antes de excluir');
  }

  /**
   * A parcela de uma recorrência sai junto com a **marca de pular aquele mês**.
   *
   * Só apagar não funcionava, e falhava em silêncio: `gerarParcelasDoMes` é idempotente pelo
   * único `(recurrenceId, referenceMonth)` somado a `skipDuplicates`, e apagar a linha apaga
   * justamente a marca que impede a recriação. A próxima abertura da tela trazia o título de
   * volta — excluir devolvia sucesso e não mudava nada, o que se lê como botão quebrado.
   *
   * O molde não é tocado: excluir a conta de agosto não encerra a recorrência, e setembro
   * continua nascendo. Encerrar de vez é outra ação, na tela de recorrências.
   */
  if (obrigacao.originType === 'RECURRENCE' && obrigacao.recurrenceId) {
    const mes = obrigacao.referenceMonth?.trim() ?? mesDaData(obrigacao.dueDate);

    await prisma.$transaction(async (tx) => {
      await tx.recurrenceSkip.upsert({
        where: {
          recurrenceId_referenceMonth: {
            recurrenceId: obrigacao.recurrenceId!,
            referenceMonth: mes,
          },
        },
        create: { recurrenceId: obrigacao.recurrenceId!, referenceMonth: mes },
        update: {},
      });

      await tx.obligation.delete({ where: { id } });
    });

    return { ok: true };
  }

  await prisma.obligation.delete({ where: { id } });

  return { ok: true };
}

/**
 * Dá baixa: registra que o dinheiro se moveu, e quando.
 *
 * A data vem de quem lança e não é assumida como hoje — quem registra no domingo o que
 * pagou na sexta precisa que o caixa mostre sexta, senão o fechamento erra na virada do mês.
 */
export async function darBaixa(prisma: PrismaClient, id: string, userId: string, dados: DarBaixa) {
  const { obrigacao, idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  if (obrigacao.status === 'SETTLED') {
    throw new ErroDeRegra('Este lançamento já teve baixa');
  }

  if (obrigacao.status === 'CANCELLED') {
    throw new ErroDeRegra('Este lançamento está cancelado');
  }

  const valorTotal = paraCentavos(obrigacao.amount.toString());

  // O teto é o que já foi **declarado**, e não só o que foi confirmado. Um pagamento
  // pendente ainda não abate a dívida, mas já foi anunciado: sem contá-lo aqui, quem deve
  // poderia declarar o valor cheio três vezes seguidas enquanto o credor não olha.
  const jaDeclarado = somarCentavos(
    obrigacao.payments.map((pagamento) => paraCentavos(pagamento.amount.toString())),
  );
  const restante = valorTotal - jaDeclarado;
  const pago = dados.valorPago ? paraCentavos(dados.valorPago) : restante;

  if (restante <= 0) {
    throw new ErroDeRegra('Já existe pagamento declarado para o valor todo deste lançamento');
  }

  // Pagar **mais** que o título é caso comum e não é erro: são juros e multa de quem pagou
  // atrasado. O valor entra inteiro, porque foi ele que saiu do banco; o `settledAmount`
  // continua limitado ao devido, que é o que o CHECK do banco exige.
  if (dados.contaId) {
    await garantirContaDoUsuario(prisma, dados.contaId, userId);
  }

  const atualizada = await prisma.$transaction(async (tx) => {
    await registrarPagamento(tx, id, {
      valor: deCentavos(pago),
      pagoEm: dados.dataDaBaixa,
      observacao: dados.observacao ?? null,
      confirmed: nasceConfirmado(obrigacao, userId),
      accountId: dados.contaId ?? null,
    });

    // O desconto é uma segunda linha, e não um valor menor no título: mexer no valor
    // apagaria quanto a dívida era de verdade, e o histórico deixaria de explicar por que
    // um título de R$ 100 foi quitado com R$ 90.
    const desconto = restante - pago;

    if (dados.quitar && desconto > 0) {
      await registrarPagamento(tx, id, {
        valor: deCentavos(desconto),
        pagoEm: dados.dataDaBaixa,
        observacao: 'Desconto',
        confirmed: nasceConfirmado(obrigacao, userId),
        adjustment: true,
      });
    }

    return tx.obligation.findUniqueOrThrow({ where: { id }, select: CAMPOS });
  });

  return paraSaida(atualizada, idsDasFichas);
}

/** Apaga um pagamento específico, mantendo os demais. */
export async function removerPagamentoDoLancamento(
  prisma: PrismaClient,
  id: string,
  pagamentoId: string,
  userId: string,
) {
  const { idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  const pagamento = await prisma.payment.findFirst({
    where: { id: pagamentoId, obligationId: id },
    select: { id: true },
  });

  if (!pagamento) {
    throw new ErroNaoEncontrado('Pagamento não encontrado');
  }

  const atualizada = await prisma.$transaction(async (tx) => {
    await tx.payment.delete({ where: { id: pagamentoId } });
    await recalcularSituacao(tx, id);

    return tx.obligation.findUniqueOrThrow({ where: { id }, select: CAMPOS });
  });

  return paraSaida(atualizada, idsDasFichas);
}

/**
 * Confirma um pagamento que o devedor declarou.
 *
 * Só quem recebe confirma. Deixar o devedor confirmar o próprio pagamento devolveria o
 * problema ao ponto de partida: seria uma baixa de duas etapas feita pela mesma pessoa.
 */
export async function confirmarPagamentoDoLancamento(
  prisma: PrismaClient,
  id: string,
  pagamentoId: string,
  userId: string,
) {
  const { obrigacao, idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  if (!(obrigacao.creditorId && idsDasFichas.includes(obrigacao.creditorId))) {
    throw new ErroDeRegra('Só quem recebe pode confirmar o pagamento');
  }

  const pagamento = obrigacao.payments.find((item) => item.id === pagamentoId);

  if (!pagamento) {
    throw new ErroNaoEncontrado('Pagamento não encontrado');
  }

  if (pagamento.confirmed) {
    throw new ErroDeRegra('Este pagamento já está confirmado');
  }

  const atualizada = await prisma.$transaction(async (tx) => {
    await confirmarPagamento(tx, pagamentoId, id);

    return tx.obligation.findUniqueOrThrow({ where: { id }, select: CAMPOS });
  });

  return paraSaida(atualizada, idsDasFichas);
}

export async function estornarBaixa(prisma: PrismaClient, id: string, userId: string) {
  const { obrigacao, idsDasFichas } = await carregarDoUsuario(prisma, id, userId);

  // A conta é pelos pagamentos, e não por `settledAmount`: um título com só uma baixa
  // pendente de confirmação tem liquidado zero e mesmo assim tem o que estornar. Estornar
  // ali é como o credor recusa um pagamento que não reconhece.
  if (obrigacao.payments.length === 0) {
    throw new ErroDeRegra('Este lançamento não tem baixa para estornar');
  }

  // Estornar apaga todos os pagamentos e devolve o título ao previsto. Para desfazer só
  // um deles, existe a remoção individual.
  const atualizada = await prisma.$transaction(async (tx) => {
    await tx.payment.deleteMany({ where: { obligationId: id } });
    await recalcularSituacao(tx, id);

    return tx.obligation.findUniqueOrThrow({ where: { id }, select: CAMPOS });
  });

  return paraSaida(atualizada, idsDasFichas);
}

/** Direção do enum do banco a partir da direção do contrato. */
export function paraDirecaoDoBanco(direcao: Direcao): Direction {
  return direcao;
}

/** Recusa uma categoria que não é do usuário antes de gravá-la num lançamento. */
export async function garantirCategoriaDoUsuario(
  prisma: PrismaClient | Prisma.TransactionClient,
  categoriaId: string,
  userId: string,
) {
  const categoria = await prisma.category.findFirst({
    where: { id: categoriaId, ownerId: userId },
    select: { id: true },
  });

  if (!categoria) {
    throw new ErroNaoEncontrado('Categoria não encontrada');
  }

  return categoria;
}
