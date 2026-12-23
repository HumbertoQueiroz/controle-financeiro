import type { PrismaClient } from '@prisma/client';
import { deCentavos, paraCentavos, somarCentavos, type Lancamento } from '@controle/shared';
import { autoresVisiveis, type Contexto } from '../../lib/contexto.js';
import { fichasDoUsuario, listar } from './entries.service.js';
import { gerarParcelasDoMes } from './recorrencias.service.js';

/**
 * Quanto **uma linha** contribui para cada um dos quatro saldos do mês.
 *
 * Os quatro cards da home somam coisas diferentes da mesma lista, e por isso a contribuição de
 * uma linha muda conforme a leitura. É aqui, numa função só, porque o total do card e a lista
 * que o detalha **têm** de sair da mesma conta: somar de um jeito no card e listar de outro é
 * o defeito que faz alguém parar de confiar nos dois números ao mesmo tempo.
 *
 * - `REALIZADO` — o que já teve baixa. Só o dinheiro que se moveu.
 * - `PREVISTO` — o que vence no mês, **sem** a assinatura de cartão que nenhum extrato
 *   confirmou. É o que dá para afirmar.
 * - `COM_ESTIMATIVAS` — o mesmo, somando as assinaturas projetadas. O pior caso realista.
 * - `SO_MEU` — descontando o que não é seu. Nas saídas, a fatura entra sem as cotas
 *   repassadas; o resto das contas já é seu e continua inteiro. Nas entradas, sai tudo que
 *   tem uma **pessoa** do outro lado: o repasse e o acerto de rolê não são dinheiro novo, são
 *   dinheiro seu voltando.
 *
 * O critério das entradas do `SO_MEU` é a pessoa, e não a origem: um título lançado à mão
 * contra o Bruno é tão reembolso quanto a cota de um rolê, e um salário da "Empresa X" tem
 * contraparte escrita e participante nenhum.
 */
export const LEITURAS = ['REALIZADO', 'SO_MEU', 'PREVISTO', 'COM_ESTIMATIVAS'] as const;

export type Leitura = (typeof LEITURAS)[number];

/** A assinatura de cartão que já está dentro do valor do título. */
function estimativaNoTitulo(item: Lancamento): number {
  return item.valorPrevisto && item.previstoNoValor ? paraCentavos(item.valorPrevisto) : 0;
}

/**
 * A assinatura de cartão que **não** está no valor do título.
 *
 * Ela saiu de lá quando o extrato chegou sem trazê-la. Somá-la de volta reconstrói o pior
 * caso sem contar duas vezes o que já estava dentro.
 */
function estimativaDeFora(item: Lancamento): number {
  return item.valorPrevisto && !item.previstoNoValor ? paraCentavos(item.valorPrevisto) : 0;
}

export function contribuicaoDe(
  item: Lancamento,
  leitura: Leitura,
  direcao: 'ENTRADA' | 'SAIDA',
): number {
  const valor = paraCentavos(item.valor);

  switch (leitura) {
    case 'REALIZADO':
      return paraCentavos(item.valorLiquidado);

    case 'PREVISTO':
      return valor - estimativaNoTitulo(item);

    case 'COM_ESTIMATIVAS':
      return valor + estimativaDeFora(item);

    case 'SO_MEU':
      if (direcao === 'ENTRADA') {
        return item.contraparteId === null ? valor : 0;
      }

      return (
        valor -
        (item.valorDeTerceiros ? paraCentavos(item.valorDeTerceiros) : 0) -
        // A estimativa que ainda está no título sai junto, para o card comparar com o
        // `saldoPrevisto` variando num eixo só.
        estimativaNoTitulo(item)
      );
  }
}

/** Soma a contribuição de todas as linhas numa leitura. */
function somar(itens: Lancamento[], leitura: Leitura, direcao: 'ENTRADA' | 'SAIDA'): number {
  return somarCentavos(itens.map((item) => contribuicaoDe(item, leitura, direcao)));
}

function montarBloco(itens: Lancamento[], direcao: 'ENTRADA' | 'SAIDA') {
  // Tudo que vence no mês, sem recorte nenhum. É a única soma que não é uma das leituras:
  // os blocos de a pagar e a receber a usam como "total do mês".
  const previsto = somarCentavos(itens.map((item) => paraCentavos(item.valor)));
  const realizado = somar(itens, 'REALIZADO', direcao);

  return {
    previsto: deCentavos(previsto),
    /** Sem nenhuma assinatura projetada: o que dá para afirmar. */
    confirmado: deCentavos(somar(itens, 'PREVISTO', direcao)),
    /** Descontando o que é de terceiros. */
    soMeu: deCentavos(somar(itens, 'SO_MEU', direcao)),
    /** Com todas elas: o pior caso realista. */
    comEstimativas: deCentavos(somar(itens, 'COM_ESTIMATIVAS', direcao)),
    realizado: deCentavos(realizado),
    emAberto: deCentavos(previsto - realizado),
    itens,
  };
}

/**
 * O orçamento do mês: tudo que vence nele, o que já teve baixa e o que segue em aberto.
 *
 * O mês é delimitado pelo **vencimento**, não pela baixa. Uma conta de agosto paga em
 * setembro pertence ao orçamento de agosto — foi ali que ela foi assumida. O que a baixa
 * responde é outra pergunta: quanto de fato entrou e saiu. As duas leituras convivem
 * porque as duas datas existem separadas.
 *
 * Antes de somar, as parcelas das recorrências vigentes são geradas. É o que faz o salário
 * aparecer no mês que ainda não chegou, sem ninguém precisar lançar nada.
 */
export async function gerarOrcamento(prisma: PrismaClient, ctx: Contexto, mes: string) {
  await gerarParcelasDoMes(prisma, ctx, mes);

  const [entradas, saidas] = await Promise.all([
    // Só o que é do usuário pela própria ficha: a visão liberada por outro membro mostra as
    // contas dele nas listas, mas não as torna entradas e saídas de quem olha.
    listar(prisma, ctx, { direcao: 'RECEIVABLE', mes, situacao: 'TODAS', soDoUsuario: true }),
    listar(prisma, ctx, { direcao: 'PAYABLE', mes, situacao: 'TODAS', soDoUsuario: true }),
  ]);

  const blocoDeEntradas = montarBloco(entradas, 'ENTRADA');
  const blocoDeSaidas = montarBloco(saidas, 'SAIDA');

  return {
    mes,
    entradas: blocoDeEntradas,
    saidas: blocoDeSaidas,
    /**
     * Duas leituras do mesmo mês, e é por isso que são dois números.
     *
     * `saldoPrevisto` conta só o que o cartão já confirmou — é com o que dá para contar sem
     * apostar em nada. `saldoPrevistoComEstimativas` soma as assinaturas projetadas, e é o
     * pior caso realista. Um número só obrigava a escolher qual das duas perguntas o app
     * responde: somando em silêncio, a estimativa vira cobrança confirmada aos olhos de quem
     * lê; escondida, o mês parece mais folgado do que é.
     */
    saldoPrevisto: deCentavos(
      paraCentavos(blocoDeEntradas.confirmado) - paraCentavos(blocoDeSaidas.confirmado),
    ),
    saldoPrevistoComEstimativas: deCentavos(
      paraCentavos(blocoDeEntradas.comEstimativas) - paraCentavos(blocoDeSaidas.comEstimativas),
    ),
    /** O mês descontando o que não é seu, dos dois lados. */
    saldoSoMeu: deCentavos(paraCentavos(blocoDeEntradas.soMeu) - paraCentavos(blocoDeSaidas.soMeu)),
    // O caixa do mês: só o que se moveu de verdade.
    saldoRealizado: deCentavos(
      paraCentavos(blocoDeEntradas.realizado) - paraCentavos(blocoDeSaidas.realizado),
    ),
    atrasados: [...entradas, ...saidas].filter((item) => item.atrasado).length,
  };
}

/**
 * De onde sai o número de um dos cards de saldo.
 *
 * Devolve **a contribuição de cada linha naquela leitura**, e não o valor cheio dela: a
 * fatura de R$ 4.000 com R$ 2.800 repassados aparece como R$ 1.200 no "Só meu", que é o que
 * ela de fato soma ali. Listar o valor cheio faria a conta da tela não bater com o card logo
 * acima dela — e é exatamente essa divergência que destrói a confiança nos dois números.
 *
 * Linha que não contribui nada fica de fora: um salário no "Só meu" das saídas, ou uma conta
 * sem baixa no "Realizado", só ocupariam espaço dizendo R$ 0,00.
 */
export async function detalharSaldo(
  prisma: PrismaClient,
  ctx: Contexto,
  mes: string,
  leitura: Leitura,
) {
  const orcamento = await gerarOrcamento(prisma, ctx, mes);

  const linhaDe = (item: Lancamento, centavos: number) => ({
    id: item.id,
    descricao: item.descricao,
    valor: deCentavos(centavos),
    /** O valor cheio do título, quando a contribuição difere dele. */
    // Normalizado como a contribuição: o `amount` do Prisma vem '186' e a contribuição
    // vem '186.00', e os dois lado a lado na mesma linha parecem números diferentes.
    valorCheio: centavos === paraCentavos(item.valor) ? null : deCentavos(paraCentavos(item.valor)),
    vencimento: item.vencimento,
    origem: item.origem,
    contraparte: item.contraparte,
    categoria: item.categoria,
    categoriaCor: item.categoriaCor,
    cartao: item.cartao,
    cartaoCor: item.cartaoCor,
  });

  /**
   * Os repasses do cartão viram um total por pessoa.
   *
   * A compra da sua mãe no cartão não é um a receber solto: as compras dela compõem **um**
   * total, e é ele que entra no saldo. Só nas leituras brutas — no `SO_MEU` esses repasses já
   * nem contam, e no `REALIZADO` só há o que teve baixa. Listar 39 linhas deixava as
   * entradas parecendo 39 promessas de pagamento, quando é uma só.
   */
  const reunirRepasses = leitura === 'PREVISTO' || leitura === 'COM_ESTIMATIVAS';

  const detalhar = (itens: Lancamento[], direcao: 'ENTRADA' | 'SAIDA') => {
    const contribuicoes = itens
      .map((item) => ({ item, centavos: contribuicaoDe(item, leitura, direcao) }))
      .filter(({ centavos }) => centavos !== 0);

    const soltas = contribuicoes.filter(
      ({ item }) => !(reunirRepasses && direcao === 'ENTRADA' && item.origem === 'CARD_ENTRY'),
    );

    const reunidas = new Map<string, typeof contribuicoes>();

    if (reunirRepasses && direcao === 'ENTRADA') {
      for (const contribuicao of contribuicoes) {
        if (contribuicao.item.origem !== 'CARD_ENTRY') continue;

        const chave = contribuicao.item.contraparteId ?? contribuicao.item.contraparte ?? '';
        reunidas.set(chave, [...(reunidas.get(chave) ?? []), contribuicao]);
      }
    }

    const totais = [...reunidas.values()].map((grupo) => {
      const ordenado = [...grupo].sort((a, b) => Math.abs(b.centavos) - Math.abs(a.centavos));
      const primeiro = ordenado[0]!.item;
      const centavos = somarCentavos(grupo.map((entrada) => entrada.centavos));
      const cartoes = new Set(grupo.map((entrada) => entrada.item.cartao));
      const vencimento = grupo
        .map((entrada) => entrada.item.vencimento)
        .reduce((menor, atual) => (atual < menor ? atual : menor));

      return {
        centavos,
        linha: {
          ...linhaDe(primeiro, centavos),
          descricao: `Total da ${primeiro.contraparte ?? 'pessoa'}`,
          valorCheio: null,
          vencimento,
          cartao: cartoes.size === 1 ? primeiro.cartao : null,
          cartaoCor: cartoes.size === 1 ? primeiro.cartaoCor : null,
          itens: ordenado.map(({ item, centavos: parte }) => linhaDe(item, parte)),
        },
      };
    });

    return [
      ...soltas.map(({ item, centavos }) => ({ centavos, linha: linhaDe(item, centavos) })),
      ...totais,
    ]
      .sort((a, b) => Math.abs(b.centavos) - Math.abs(a.centavos))
      .map(({ linha }) => linha);
  };

  const entradas = detalhar(orcamento.entradas.itens, 'ENTRADA');
  const saidas = detalhar(orcamento.saidas.itens, 'SAIDA');

  const total = (linhas: { valor: string }[]) =>
    somarCentavos(linhas.map((linha) => paraCentavos(linha.valor)));

  return {
    mes,
    leitura,
    entradas,
    saidas,
    totalDeEntradas: deCentavos(total(entradas)),
    totalDeSaidas: deCentavos(total(saidas)),
    saldo: deCentavos(total(entradas) - total(saidas)),
  };
}

/** Números do painel: o mês corrente mais o que ficou para trás. */
export async function gerarResumo(prisma: PrismaClient, ctx: Contexto, mes: string) {
  const orcamento = await gerarOrcamento(prisma, ctx, mes);
  const idsDasFichas = await fichasDoUsuario(prisma, ctx);

  // Os cartões que o usuário enxerga no espaço: os dele e os de quem liberou a visão.
  const faturasEmAberto = await prisma.invoice.count({
    where: {
      card: { spaceId: ctx.espacoId, ownerUserId: { in: await autoresVisiveis(prisma, ctx) } },
      status: 'OPEN',
    },
  });

  const proximo = await prisma.obligation.findFirst({
    where: {
      debtorId: { in: idsDasFichas },
      status: { in: ['OPEN', 'PARTIAL'] },
      dueDate: { gte: new Date() },
    },
    orderBy: { dueDate: 'asc' },
    select: { dueDate: true },
  });

  return {
    aPagar: orcamento.saidas.emAberto,
    aReceber: orcamento.entradas.emAberto,
    saldo: orcamento.saldoPrevisto,
    faturasEmAberto,
    proximoVencimento: proximo?.dueDate ?? null,
  };
}
