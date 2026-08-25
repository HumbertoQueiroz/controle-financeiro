import type { Direction, OriginType, PaymentMethod, Prisma, PrismaClient } from '@prisma/client';
import type {
  AdiarLancamento,
  AtualizarLancamento,
  CriarLancamento,
  DarBaixa,
  Direcao,
} from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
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
                invoice: { select: { referenceMonth: true, card: cartao } },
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

  for (const cota of cotas) {
    const dono = cota.entry.invoice.card;
    mapa.set(cota.id, {
      data: cota.entry.date,
      cartaoId: dono.id,
      cartao: dono.name,
      cartaoCor: dono.color,
      // `trim` porque a coluna é `CHAR(7)` e o Postgres devolve o texto preenchido à direita.
      mesDaFatura: cota.entry.invoice.referenceMonth.trim(),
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

  if (obrigacao.originType !== 'MANUAL' && obrigacao.originType !== 'RECURRENCE') {
    throw new ErroDeRegra('Este lançamento vem de outra tela e precisa ser removido lá');
  }

  if (paraCentavos(obrigacao.settledAmount.toString()) > 0) {
    // Apagar depois da baixa sumiria com o registro de um dinheiro que trocou de mãos.
    throw new ErroDeRegra('Estorne a baixa antes de excluir');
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
