import type { PrismaClient } from '@prisma/client';
import type { Lancamento, LinhaDoDashboard } from '@controle/shared';
import {
  ROTULO_DA_FORMA_DE_PAGAMENTO,
  deCentavos,
  paraCentavos,
  somarCentavos,
} from '@controle/shared';
import { relatorioPorCategoria } from '../categories/categories.service.js';
import type { Contexto } from '../../lib/contexto.js';
import { gerarOrcamento } from './orcamento.service.js';
import { listarSaldos } from './participantes.service.js';

/** Quantas linhas cabem num bloco antes de "ver todos" virar o caminho. */
const LINHAS_POR_BLOCO = 4;

/**
 * Um bloco de "a pagar" por forma de pagamento, e o filtro que abre a lista de cada um.
 *
 * **Uma forma por bloco, sem agrupar.** Cada uma sai de um bolso diferente: o vale só paga
 * o que ele aceita, a permuta não move dinheiro nenhum e o cartão só vira dinheiro no
 * vencimento da fatura. Somadas num bloco de "caixa", a tela diria que saiu da conta um
 * valor que nunca saiu.
 *
 * As quatro **particionam** a lista: cobrem tudo e não se cruzam, então os blocos somam
 * exatamente o total da seção. Um bloco por origem — rateio, por exemplo — cruzaria o eixo
 * e mostraria a mesma pizza duas vezes, com a soma passando do total logo acima.
 */
const BLOCOS_DE_A_PAGAR = [
  { chave: 'dinheiro', forma: 'CASH' },
  { chave: 'vale', forma: 'MEAL_VOUCHER' },
  { chave: 'cartao', forma: 'CREDIT_CARD' },
  { chave: 'permuta', forma: 'BARTER' },
] as const;

function totalEmAberto(itens: Lancamento[]): string {
  return deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.restante))));
}

function paraLinhas(itens: Lancamento[]) {
  return itens.slice(0, LINHAS_POR_BLOCO).map((item) => ({
    id: item.id,
    rotulo: item.descricao,
    valor: item.restante,
    atrasado: item.atrasado,
    cor: item.categoriaCor,
  }));
}

/**
 * Um título por pessoa, com o que ela deve somado.
 *
 * O bloco por participante responde "de quem eu tenho a receber", e não "quais títulos estão
 * abertos": três empréstimos ao mesmo amigo são uma cobrança só, feita numa conversa só.
 * Listando título por título, o mesmo nome ocupava as quatro linhas do bloco e os outros
 * devedores nem apareciam.
 *
 * A cor vem do saldo por participante, que é onde ela já é carregada — a mesma que identifica
 * a pessoa na fatura e no rateio.
 */
function somarPorParticipante(
  itens: Lancamento[],
  cores: Map<string, string | null>,
): LinhaDoDashboard[] {
  const porPessoa = new Map<string, { nome: string; valores: number[] }>();

  for (const item of itens) {
    const chave = item.contraparteId!;
    const atual = porPessoa.get(chave) ?? { nome: item.contraparte ?? 'Sem nome', valores: [] };

    atual.valores.push(paraCentavos(item.restante));
    porPessoa.set(chave, atual);
  }

  return [...porPessoa.entries()]
    .map(([id, dados]) => ({
      id,
      rotulo: dados.nome,
      valor: deCentavos(somarCentavos(dados.valores)),
      cor: cores.get(id) ?? null,
    }))
    .sort((a, b) => paraCentavos(b.valor) - paraCentavos(a.valor));
}

/**
 * Um bloco com as duas colunas: o que já se moveu e o que ainda é previsão.
 *
 * As duas existem por causa da assinatura projetada no cartão — ela entra no previsto do mês
 * antes de o extrato chegar. Um número só faria a pessoa ler como cobrança confirmada o que
 * ainda é estimativa, e é justamente essa diferença que ela precisa ver antes de contar com
 * o dinheiro.
 *
 * `previsto` é tudo que vence no mês; `realizado` é o que teve baixa. `total` segue sendo o
 * que falta acontecer, que é o número que o bloco anuncia.
 */
function montarBloco(
  chave: string,
  titulo: string,
  emAberto: Lancamento[],
  todos: Lancamento[],
  opcoes: { filtro?: string; linhas?: LinhaDoDashboard[]; quantidade?: number } = {},
) {
  return {
    chave,
    titulo,
    total: totalEmAberto(emAberto),
    quantidade: opcoes.quantidade ?? emAberto.length,
    filtro: opcoes.filtro ?? chave,
    linhas: opcoes.linhas ?? paraLinhas(emAberto),
    realizado: deCentavos(somarCentavos(todos.map((item) => paraCentavos(item.valorLiquidado)))),
    previsto: deCentavos(somarCentavos(todos.map((item) => paraCentavos(item.valor)))),
  };
}

/**
 * O mês inteiro numa consulta só.
 *
 * O dashboard **compõe** o que já existe — orçamento, relatório por categoria e saldo por
 * participante — em vez de recalcular cada número por conta própria. Um total que o
 * dashboard soma de um jeito e a tela de destino de outro é a pior falha possível aqui:
 * quem toca no card vê um número diferente do que tocou e para de confiar nos dois.
 *
 * Cada bloco carrega o **filtro** que abre a lista correspondente. Assim o link nasce ao
 * lado do número que ele promete, e não numa tabela de rotas noutro arquivo que alguém
 * esquece de atualizar quando o recorte muda.
 */
export async function gerarDashboard(prisma: PrismaClient, ctx: Contexto, mes: string) {
  const [orcamento, despesas, entradas, saldos] = await Promise.all([
    gerarOrcamento(prisma, ctx, mes),
    relatorioPorCategoria(prisma, ctx, mes, 'PAYABLE'),
    relatorioPorCategoria(prisma, ctx, mes, 'RECEIVABLE'),
    listarSaldos(prisma, ctx, mes),
  ]);

  const emAberto = (item: Lancamento) => item.status === 'OPEN' || item.status === 'PARTIAL';
  const aPagarEmAberto = orcamento.saidas.itens.filter(emAberto);
  const aReceberEmAberto = orcamento.entradas.itens.filter(emAberto);

  /**
   * O a receber que depende de conversar com alguém, e o que não depende de nada.
   *
   * Cobrar de um participante é uma conversa; um salário a receber cai sozinho. Somá-los num
   * número só esconderia qual parte do mês está na mão de terceiros, que é exatamente o que
   * a pessoa quer saber antes de contar com o dinheiro.
   *
   * O critério é ter uma **pessoa** do outro lado, e não a origem nem o rótulo de texto: um
   * título lançado à mão contra o Bruno é tão "por participante" quanto a cota de um rolê, e
   * um salário da "Empresa X" tem contraparte escrita mas participante nenhum.
   */
  const temParticipante = (item: Lancamento) => item.contraparteId !== null;

  const coresDasPessoas = new Map(saldos.participantes.map((item) => [item.id, item.cor]));

  const comSaldo = saldos.participantes.filter((item) => paraCentavos(item.saldo) !== 0);
  const meDevem = comSaldo.filter((item) => paraCentavos(item.saldo) > 0);
  const euDevo = comSaldo.filter((item) => paraCentavos(item.saldo) < 0);

  const porCategoria = (relatorio: Awaited<ReturnType<typeof relatorioPorCategoria>>) => ({
    total: relatorio.total,
    linhas: relatorio.linhas.slice(0, LINHAS_POR_BLOCO).map((linha) => ({
      id: linha.categoriaId,
      rotulo: linha.nome,
      valor: linha.previsto,
      cor: linha.cor,
    })),
  });

  return {
    mes,
    saldoRealizado: {
      entradas: orcamento.entradas.realizado,
      saidas: orcamento.saidas.realizado,
      saldo: orcamento.saldoRealizado,
    },
    // Entre o realizado e o previsto de propósito: a fileira conta a mesma história em ordem
    // de firmeza, do que já aconteceu até o que ainda é aposta.
    saldoSoMeu: {
      entradas: orcamento.entradas.soMeu,
      saidas: orcamento.saidas.soMeu,
      saldo: orcamento.saldoSoMeu,
    },
    saldoPrevisto: {
      entradas: orcamento.entradas.confirmado,
      saidas: orcamento.saidas.confirmado,
      saldo: orcamento.saldoPrevisto,
    },
    saldoPrevistoComEstimativas: {
      entradas: orcamento.entradas.comEstimativas,
      saidas: orcamento.saidas.comEstimativas,
      saldo: orcamento.saldoPrevistoComEstimativas,
    },
    atrasados: orcamento.atrasados,
    aPagar: {
      total: totalEmAberto(aPagarEmAberto),
      blocos: BLOCOS_DE_A_PAGAR.map(({ chave, forma }) =>
        montarBloco(
          chave,
          ROTULO_DA_FORMA_DE_PAGAMENTO[forma],
          aPagarEmAberto.filter((item) => item.formaDePagamento === forma),
          orcamento.saidas.itens.filter((item) => item.formaDePagamento === forma),
        ),
      ),
    },
    aReceber: {
      total: totalEmAberto(aReceberEmAberto),
      blocos: [
        montarBloco(
          'a-receber',
          'A receber',
          aReceberEmAberto.filter((item) => !temParticipante(item)),
          orcamento.entradas.itens.filter((item) => !temParticipante(item)),
        ),
        (() => {
          const doParticipante = aReceberEmAberto.filter(temParticipante);
          const linhas = somarPorParticipante(doParticipante, coresDasPessoas);

          return montarBloco(
            'a-receber-participantes',
            'A receber por participante',
            doParticipante,
            orcamento.entradas.itens.filter(temParticipante),
            // A quantidade conta **pessoas**, não títulos: é ela que decide o rótulo do link,
            // e "ver todos os 7" para três devedores prometeria uma lista que não existe.
            { linhas, quantidade: linhas.length },
          );
        })(),
      ],
    },
    categorias: { despesas: porCategoria(despesas), entradas: porCategoria(entradas) },
    participantes: {
      aReceber: {
        total: deCentavos(somarCentavos(meDevem.map((item) => paraCentavos(item.saldo)))),
        quantidade: meDevem.length,
        // A cor vai junto: é a mesma que identifica a pessoa na fatura, no rateio e na lista
        // de pessoas, e sem ela a home é a única tela onde reconhecer quem é quem exige ler.
        linhas: meDevem.slice(0, LINHAS_POR_BLOCO).map((item) => ({
          id: item.id,
          rotulo: item.nome,
          valor: item.saldo,
          cor: item.cor,
        })),
      },
      aPagar: {
        // O saldo de quem eu devo é negativo; o bloco mostra quanto, e não o sinal.
        total: deCentavos(somarCentavos(euDevo.map((item) => -paraCentavos(item.saldo)))),
        quantidade: euDevo.length,
        linhas: euDevo.slice(0, LINHAS_POR_BLOCO).map((item) => ({
          id: item.id,
          rotulo: item.nome,
          valor: deCentavos(-paraCentavos(item.saldo)),
          cor: item.cor,
        })),
      },
    },
  };
}
