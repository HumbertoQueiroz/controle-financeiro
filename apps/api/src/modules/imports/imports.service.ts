import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { ConfirmarImportacao, ParcelamentoConhecido } from '@controle/shared';
import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import {
  atribuirOcorrencias,
  calcularDedupeHash,
  chaveDoParcelamento,
  normalizarDescricao,
} from '../../lib/dedupe.js';
import { lerArquivoDeFatura } from '../../lib/leitura-de-fatura.js';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import type { Contexto } from '../../lib/contexto.js';
import { apagarLancamento, somasPorNatureza } from '../cards/cards.service.js';
import {
  carregarCartaoDoDono,
  filtroDeCartoesVisiveis,
  obterOuCriarFatura,
  sincronizarFatura,
  sincronizarRateio,
  somarMeses,
} from '../cards/faturas.service.js';
import { registrarPagamento } from '../entries/pagamentos.service.js';
import { sugestoesPorFornecedor } from '../fornecedores/fornecedores.service.js';

/**
 * Quanto o valor de uma parcela pode diferir do plano e ainda ser o mesmo parcelamento: 5%,
 * com piso de 5 centavos. Cobre o arredondamento da última parcela e o pequeno acréscimo que
 * o banco às vezes faz, e deixa de fora o que é outra compra — R$ 19,77 e R$ 140,00 não são
 * a mesma coisa só porque a loja e o número de parcelas coincidem.
 */
const TOLERANCIA_RELATIVA_DA_PARCELA = 0.05;
const PISO_DA_TOLERANCIA = 5;

function mesmoValorDeParcela(a: number, b: number): boolean {
  return (
    Math.abs(a - b) <= Math.max(PISO_DA_TOLERANCIA, Math.max(a, b) * TOLERANCIA_RELATIVA_DA_PARCELA)
  );
}

export interface ArquivoImportado {
  nome: string;
  conteudo: Buffer;
}

/** Identifica uma linha entre a prévia e a confirmação, sem depender de índice. */
function chaveDaLinha(dados: {
  data: Date;
  descricao: string;
  valor: string;
  ocorrencia: number;
}): string {
  return createHash('sha1')
    .update(
      [
        dados.data.toISOString().slice(0, 10),
        normalizarDescricao(dados.descricao),
        dados.valor,
        dados.ocorrencia,
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 16);
}

/**
 * Lê o arquivo e devolve o que encontrou, **sem gravar nada**.
 *
 * Separar leitura de gravação é o que permite a tela de classificação existir: a pessoa vê
 * o que veio, diz de quem é cada gasto e para qual fatura vai, e só então confirma. Gravar
 * primeiro e perguntar depois deixaria lançamento errado no sistema no intervalo.
 */
export async function analisarArquivo(
  prisma: PrismaClient,
  ctx: Contexto,
  cartaoId: string,
  arquivo: ArquivoImportado,
  mesSelecionado: string,
) {
  // O cartão é carregado pela posse, e não pelos dados: nada aqui depende mais do dia de
  // fechamento, mas importar para o cartão de outra pessoa continua tendo de ser recusado.
  await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

  // CSV ou OFX: os dois chegam aqui como as mesmas linhas, e daqui para baixo nada sabe
  // de que formato vieram.
  const leitura = lerArquivoDeFatura(arquivo.conteudo);

  const lancamentos = leitura.linhas.filter((linha) => linha.tipo === 'LANCAMENTO');
  const pagamentos = leitura.linhas.filter((linha) => linha.tipo === 'PAGAMENTO');

  const comOcorrencia = atribuirOcorrencias(
    lancamentos.map((linha) => ({
      cartaoId,
      // A ocorrência distingue linhas idênticas dentro do arquivo; o mês é o mesmo para
      // todas e não acrescenta nada à chave.
      mesDeReferencia: '',
      data: linha.data,
      descricao: linha.descricao,
      valor: linha.valor,
      parcelaNumero: linha.parcelaNumero,
      parcelaTotal: linha.parcelaTotal,
    })),
  );

  // Parcelamentos que este cartão já conhece: é a lista que evita lançar de novo, no mês
  // seguinte, a mesma compra parcelada que já teve todas as parcelas projetadas.
  const conhecidos = await prisma.installment.findMany({
    where: { cardId: cartaoId },
    select: {
      id: true,
      descriptionKey: true,
      installments: true,
      amount: true,
      firstMonth: true,
      firstNumber: true,
      responsible: { select: { name: true } },
    },
  });

  /**
   * O parcelamento a que uma parcela do extrato pertence, se o sistema o conhece.
   *
   * Descrição e total de parcelas não bastam: "Mp *Lojinha - Parcela 1/6" de R$ 190,55 e
   * "Mp *Lojinha - Parcela 4/6" de R$ 86,15 têm a mesma chave e o mesmo total, e são compras
   * diferentes. Casá-las jogava a compra nova numa fatura antiga, ou a fazia sobrescrever o
   * lançamento de outra — e a fatura deixava de fechar com o extrato.
   *
   * Por isso entra o **valor da parcela**, com tolerância de centavos para o arredondamento.
   * Havendo mais de um plano compatível, vale o que coloca esta parcela na fatura escolhida
   * na tela: o número da parcela e o mês do plano têm de fechar com o mês do arquivo. Se
   * nenhum fecha, ainda vale o de valor igual — é o que permite avisar que o arquivo parece
   * ser de outro mês.
   */
  const acharParcelamento = (descricao: string, total: number, numero: number, valor: string) => {
    const chave = chaveDoParcelamento(descricao);
    const centavos = paraCentavos(valor);

    const compativeis = conhecidos
      .filter(
        (parcelamento) =>
          parcelamento.descriptionKey === chave &&
          parcelamento.installments === total &&
          mesmoValorDeParcela(paraCentavos(parcelamento.amount.toString()), centavos),
      )
      .sort(
        (a, b) =>
          Math.abs(paraCentavos(a.amount.toString()) - centavos) -
          Math.abs(paraCentavos(b.amount.toString()) - centavos),
      );

    const exato = compativeis.find(
      (parcelamento) =>
        somarMeses(parcelamento.firstMonth.trim(), numero - parcelamento.firstNumber) ===
        mesSelecionado,
    );

    return { plano: exato ?? compativeis[0], exato: exato !== undefined };
  };

  /**
   * Os planos que **uma linha do arquivo coloca com certeza** nesta fatura, e com qual parcela.
   *
   * Serve para recusar o casamento aproximado. `Mp *Lojinha - Parcela 2/4` de R$ 25,00 e
   * `Mp *Lojinha - Parcela 1/4` de R$ 25,00 vieram no mesmo extrato: a 2/4 é a parcela do plano
   * de outubro, e a 1/4 é uma compra **nova**, igual na descrição, no valor e no total. Sem esta
   * trava, a 1/4 caía no plano de outubro como "parcela conhecida", era lançada na fatura de
   * outubro — já paga — e a fatura deste mês ficava abaixo do extrato.
   *
   * Um mesmo extrato nunca traz duas parcelas diferentes da mesma compra, então o plano que já
   * tem a sua parcela aqui não pode ser também o da compra nova.
   */
  const parcelaFirmeDoPlano = new Map<string, Set<number>>();

  for (const linha of comOcorrencia) {
    if (!linha.parcelaNumero || !linha.parcelaTotal) continue;

    const { plano, exato } = acharParcelamento(
      linha.descricao,
      linha.parcelaTotal,
      linha.parcelaNumero,
      linha.valor,
    );

    if (!plano || !exato) continue;

    const numeros = parcelaFirmeDoPlano.get(plano.id) ?? new Set<number>();

    numeros.add(linha.parcelaNumero);
    parcelaFirmeDoPlano.set(plano.id, numeros);
  }

  // O apelido do fornecedor e o padrão já usado em compras de valor parecido. A sugestão
  // depende do valor, e não só da descrição: no mesmo bar, R$ 10 é o refrigerante de sempre
  // e R$ 180 é o jantar de aniversário.
  const sugerir = await sugestoesPorFornecedor(prisma, ctx);

  const avulsos: ReturnType<typeof montarLinha>[] = [];
  const novosParcelamentos: (ReturnType<typeof montarLinha> & {
    parcelaNumero: number;
    parcelaTotal: number;
    mesesDasParcelas: string[];
  })[] = [];
  const parcelamentosAnteriores: ParcelamentoConhecido[] = [];

  function montarLinha(linha: {
    data: Date;
    descricao: string;
    valor: string;
    ocorrencia: number;
    parcelaNumero?: number | null;
    parcelaTotal?: number | null;
  }) {
    return {
      chave: chaveDaLinha(linha),
      data: linha.data,
      descricao: linha.descricao,
      valor: linha.valor,
      // A fatura de toda linha é o **mês escolhido na tela anterior**, e não a calculada a
      // partir da data da compra.
      //
      // O arquivo baixado do banco já **é** a fatura daquele mês: a compra de 30/07 está
      // nele justamente porque caiu na fatura de agosto, depois do fechamento. Recalcular
      // pela data é o sistema discordar do extrato que está importando — e o resultado era
      // um punhado de linhas mandadas para julho com um aviso de divergência que a própria
      // sugestão tinha inventado.
      //
      // O seletor por linha continua ali para o caso raro de o arquivo misturar meses de
      // verdade. Aí a divergência é escolha de quem importa, não palpite do sistema.
      faturaSugerida: mesSelecionado,
      // Quem já classificou "Uber" uma vez não deveria decidir de novo — e a compra de
      // valor parecido manda mais que o padrão do fornecedor inteiro.
      ...sugerir(linha.descricao, linha.valor),
      parcelaNumero: linha.parcelaNumero ?? null,
      parcelaTotal: linha.parcelaTotal ?? null,
      // Viaja até a gravação porque é o que distingue duas compras legitimamente iguais no
      // mesmo dia. Recalcular lá seria recalcular sobre uma lista que a tela pode ter
      // reordenado, e a ordem é justamente o que define a ocorrência.
      ocorrencia: linha.ocorrencia,
    };
  }

  for (const linha of comOcorrencia) {
    const montada = montarLinha(linha);

    if (!linha.parcelaNumero || !linha.parcelaTotal) {
      avulsos.push(montada);
      continue;
    }

    const { plano, exato } = acharParcelamento(
      linha.descricao,
      linha.parcelaTotal,
      linha.parcelaNumero,
      linha.valor,
    );

    // Casamento aproximado só vale se o plano não tiver outra parcela firme neste arquivo.
    const firmes = plano ? parcelaFirmeDoPlano.get(plano.id) : undefined;
    const conhecido =
      plano && (exato || !firmes || firmes.has(linha.parcelaNumero)) ? plano : undefined;

    if (conhecido) {
      // Já projetada numa importação anterior. Aparece na tela como "parcelamento
      // anterior" para a pessoa entender por que não está sendo lançada — silêncio aqui
      // pareceria que o sistema perdeu a linha.
      parcelamentosAnteriores.push({
        chave: montada.chave,
        parcelamentoId: conhecido.id,
        data: linha.data,
        descricao: linha.descricao,
        valor: linha.valor,
        parcelaNumero: linha.parcelaNumero,
        parcelaTotal: linha.parcelaTotal,
        ocorrencia: linha.ocorrencia,
        faturaDaParcela: somarMeses(
          conhecido.firstMonth.trim(),
          linha.parcelaNumero - conhecido.firstNumber,
        ),
        responsavel: conhecido.responsible?.name ?? null,
        // Preenchidos logo abaixo, numa consulta só para todas as parcelas do arquivo.
        lancamentoId: null,
        projetada: false,
      });

      continue;
    }

    // Parcelamento novo: as parcelas que faltam são projetadas nas faturas futuras.
    const restantes = linha.parcelaTotal - linha.parcelaNumero;

    novosParcelamentos.push({
      ...montada,
      parcelaNumero: linha.parcelaNumero,
      parcelaTotal: linha.parcelaTotal,
      mesesDasParcelas: Array.from({ length: restantes + 1 }, (_, indice) =>
        somarMeses(montada.faturaSugerida, indice),
      ),
    });
  }

  /**
   * A linha que cada parcela conhecida **confirma**.
   *
   * A parcela foi projetada quando o parcelamento entrou, com a data e o valor que se sabia
   * na época — o extrato traz os de verdade. Sem este casamento a parcela ficava `projected`
   * para sempre: chegava o extrato do mês dela e nada acontecia, porque "parcelamento
   * anterior" era só informação de tela. O realizado da fatura nunca incluía a parcela, e a
   * conferência com o extrato acusava a diferença todo mês, para sempre.
   *
   * O casamento é por parcelamento e número da parcela, e não por `dedupeHash`: o hash
   * depende da data e do centavo, e é justamente isso que muda entre a projeção e a cobrança.
   */
  if (parcelamentosAnteriores.length > 0) {
    const parcelas = await prisma.invoiceEntry.findMany({
      where: {
        invoice: { cardId: cartaoId },
        OR: [
          { installmentId: { in: parcelamentosAnteriores.map((linha) => linha.parcelamentoId) } },
          // Também as parcelas de **outro** plano na mesma fatura: dados antigos ligaram a
          // parcela de uma compra ao plano de outra, e ela continua sendo a que o extrato traz.
          {
            installmentNumber: { in: parcelamentosAnteriores.map((linha) => linha.parcelaNumero) },
            invoice: {
              referenceMonth: { in: parcelamentosAnteriores.map((linha) => linha.faturaDaParcela) },
            },
          },
        ],
      },
      select: {
        id: true,
        amount: true,
        description: true,
        installmentId: true,
        installmentNumber: true,
        installmentTotal: true,
        projected: true,
        invoice: { select: { referenceMonth: true } },
      },
    });

    /**
     * Parcelamento, número da parcela **e mês** — e ainda assim uma lista, não um item.
     *
     * `Mp *Lojinha - Parcela 4/6 R$ 86,15` e `Mp *Lojinha - Parcela 4/6 R$ 53,85` vieram no
     * mesmo extrato: duas compras diferentes, com a mesma descrição e o mesmo total de
     * parcelas. São o mesmo parcelamento para o sistema, e a fatura tem duas linhas de
     * parcela 4. Com um `Map` de um alvo só, as duas linhas do arquivo apontavam para a
     * mesma e a segunda gravava por cima da primeira — colidindo no único de `dedupeHash`.
     */
    const porParcela = new Map<string, typeof parcelas>();

    for (const item of parcelas) {
      const chave = `${item.installmentId}|${item.installmentNumber}|${item.invoice.referenceMonth.trim()}`;
      porParcela.set(chave, [...(porParcela.get(chave) ?? []), item]);
    }

    const usados = new Set<string>();

    const casar = (exigirExato: boolean) => {
      for (const linha of parcelamentosAnteriores) {
        if (linha.lancamentoId) continue;

        const doPlano = (
          porParcela.get(
            `${linha.parcelamentoId}|${linha.parcelaNumero}|${linha.faturaDaParcela}`,
          ) ?? []
        ).filter((item) => !usados.has(item.id));

        // Sem lançamento no plano, vale o de outro plano que seja a mesma parcela: mesma
        // loja, mesmo número e total, valor compatível, na fatura em que ela cai. É o que
        // evita uma segunda parcela ao lado da que já está lá.
        const candidatos =
          doPlano.length > 0
            ? doPlano
            : parcelas.filter(
                (item) =>
                  !usados.has(item.id) &&
                  item.installmentNumber === linha.parcelaNumero &&
                  item.installmentTotal === linha.parcelaTotal &&
                  item.invoice.referenceMonth.trim() === linha.faturaDaParcela &&
                  chaveDoParcelamento(item.description) === chaveDoParcelamento(linha.descricao) &&
                  mesmoValorDeParcela(
                    paraCentavos(item.amount.toString()),
                    paraCentavos(linha.valor),
                  ),
              );

        if (candidatos.length === 0) continue;

        const valor = paraCentavos(linha.valor);

        const [alvo] = candidatos
          .map((item) => ({
            item,
            diferenca: Math.abs(paraCentavos(item.amount.toString()) - valor),
          }))
          .sort((a, b) => a.diferenca - b.diferenca);

        // A primeira passada só aceita valor idêntico: com duas parcelas de mesmo número na
        // fatura, deixar a linha de R$ 86,15 ficar com a de R$ 53,85 só porque veio antes
        // trocaria as duas de lugar.
        if (!alvo || (exigirExato && alvo.diferenca !== 0)) continue;

        linha.lancamentoId = alvo.item.id;
        linha.projetada = alvo.item.projected;
        usados.add(alvo.item.id);
      }
    };

    casar(true);
    casar(false);
  }

  /**
   * De que fatura este arquivo é, segundo as parcelas que o sistema já conhece.
   *
   * O arquivo não diz de que mês é. A data da compra não serve — o extrato de novembro traz
   * compras de outubro — e o nome do arquivo é a data do download. A **parcela conhecida** é
   * a única linha que sabe: se o sistema projetou a parcela 6 de um parcelamento para
   * novembro, um extrato que traz a parcela 6 é o de novembro.
   *
   * Só opina quando a maioria concorda. Uma parcela sozinha discordando é mais provavelmente
   * um parcelamento com o mês de início errado do que o extrato inteiro no lugar errado, e
   * mandar trocar o mês por causa dela seria pior que ficar calado.
   */
  const destinos = new Map<string, number>();

  for (const linha of parcelamentosAnteriores) {
    destinos.set(linha.faturaDaParcela, (destinos.get(linha.faturaDaParcela) ?? 0) + 1);
  }

  const [maioria] = [...destinos.entries()].sort((a, b) => b[1] - a[1]);

  const mesProvavel =
    maioria && maioria[0] !== mesSelecionado && maioria[1] * 2 >= parcelamentosAnteriores.length
      ? maioria[0]
      : null;

  const pagamentosComOcorrencia = atribuirOcorrencias(
    pagamentos.map((linha) => ({
      cartaoId,
      mesDeReferencia: '',
      data: linha.data,
      descricao: linha.descricao,
      valor: linha.valor,
    })),
  );

  // O que já está na fatura sai da lista de decisões e vira uma seção fechada.
  //
  // A checagem usa **o mesmo hash que a gravação vai usar**, e não uma comparação por
  // descrição: qualquer critério diferente faria a tela prometer uma coisa e o banco fazer
  // outra — linha anunciada como nova que o `skipDuplicates` descarta, ou o contrário.
  const jaNaFatura = await hashesDaFatura(prisma, cartaoId, mesSelecionado);
  const hashDaLinha = (linha: ReturnType<typeof montarLinha>) =>
    calcularDedupeHash({
      cartaoId,
      mesDeReferencia: linha.faturaSugerida,
      data: linha.data,
      descricao: linha.descricao,
      valor: linha.valor,
      parcelaNumero: linha.parcelaNumero,
      parcelaTotal: linha.parcelaTotal,
      ocorrencia: linha.ocorrencia,
    });

  const jaExiste = (linha: ReturnType<typeof montarLinha>) => jaNaFatura.has(hashDaLinha(linha));

  // O pagamento que aparece no extrato quitou a fatura **anterior**, nunca a que está sendo
  // importada: o cartão só cobra depois de fechar o ciclo, então o débito de 05/08 é da
  // fatura de julho. É a única linha do arquivo que pertence a outro mês, e mandá-la para o
  // mês escolhido quitava a fatura de agosto com o dinheiro de julho.
  const mesDoPagamento = somarMeses(mesSelecionado, -1);
  const situacaoDaAnterior = await situacaoDaFatura(prisma, cartaoId, mesDoPagamento);

  const novos = avulsos.filter((linha) => !jaExiste(linha));

  // As parcelas de compras já conhecidas entram na conferência pelo valor, mas não como
  // novidade: elas já estão gravadas de uma importação anterior e o banco as descarta.
  const doExtrato = [...avulsos, ...novosParcelamentos, ...parcelamentosAnteriores];

  /**
   * A prévia refaz a reconciliação que a gravação vai fazer, sem gravar.
   *
   * Sem isto a tela mentia duas vezes na mesma divergência: contava o valor inteiro da
   * compra como se ela fosse **entrar** na fatura, quando a confirmação só atualiza a data
   * da que já está lá, e ainda listava a linha antiga como "fora do arquivo" — mandando
   * apagar à mão exatamente o que a confirmação ia acertar sozinha. O alarme acendia para
   * um problema que não existia, que é o jeito mais rápido de ninguém mais olhar para ele.
   */
  const faturaDoMes = await prisma.invoice.findFirst({
    where: { cardId: cartaoId, referenceMonth: mesSelecionado },
    select: { id: true },
  });

  const alvosDaReconciliacao = faturaDoMes
    ? await reconciliarDatasCorrigidas(
        prisma,
        faturaDoMes.id,
        avulsos.map((linha) => ({ ...linha, dedupeHash: hashDaLinha(linha) })),
      )
    : new Map<string, string>();

  // Do id do lançamento que fica para o valor que ele vai passar a ter: é a diferença, e
  // não o valor inteiro, que muda o total da fatura.
  const reconciliados = new Map<string, { valor: string; dedupeHash: string }>();

  for (const [chave, id] of alvosDaReconciliacao) {
    const linha = avulsos.find((item) => item.chave === chave);

    if (linha) reconciliados.set(id, { valor: linha.valor, dedupeHash: hashDaLinha(linha) });
  }

  // A parcela conhecida é o mesmo caso: a confirmação atualiza a linha que já existe, e o
  // que muda o total é a diferença entre o valor projetado e o que o banco cobrou.
  for (const linha of parcelamentosAnteriores) {
    if (!linha.lancamentoId) continue;

    reconciliados.set(linha.lancamentoId, {
      valor: linha.valor,
      dedupeHash: hashDaLinha(montarLinha(linha)),
    });
  }

  const conferencia = await conferirComOExtrato(prisma, cartaoId, mesSelecionado, {
    doExtrato,
    entrando: [
      ...novos.filter((linha) => !alvosDaReconciliacao.has(linha.chave)),
      ...novosParcelamentos.filter((linha) => !jaExiste(linha)),
      // A parcela de um plano conhecido que não tem lançamento na fatura é criada na
      // confirmação, e entra no total como qualquer compra nova.
      ...parcelamentosAnteriores
        .filter((linha) => !linha.lancamentoId)
        .map((linha) => montarLinha(linha)),
    ],
    reconciliados,
    // **Todas** as linhas do arquivo, e não só as que viraram novidade: a parcela de um
    // parcelamento já conhecido sai da lista de decisões, mas continua estando no extrato.
    // Sem ela aqui, reimportar o mesmo arquivo acusava a parcela como "fora do extrato".
    doArquivo: comOcorrencia.map((linha) => {
      const montada = montarLinha(linha);

      return { ...montada, dedupeHash: hashDaLinha(montada) };
    }),
  });

  return {
    cartaoId,
    layout: leitura.layout,
    faturaSugerida: mesSelecionado,
    lancamentos: novos,
    lancamentosConhecidos: avulsos.filter(jaExiste),
    novosParcelamentos,
    parcelamentosAnteriores,
    ...conferencia,
    datasCorrigidas: alvosDaReconciliacao.size,
    mesProvavel,
    parcelasNoMesProvavel: mesProvavel ? (destinos.get(mesProvavel) ?? 0) : 0,
    parcelasConhecidas: parcelamentosAnteriores.length,
    pagamentos: pagamentosComOcorrencia.map((linha) => ({
      ...montarLinha(linha),
      faturaSugerida: mesDoPagamento,
      faturaExiste: situacaoDaAnterior !== null,
      saldoEmAberto: situacaoDaAnterior?.saldoEmAberto ?? null,
      // Ignorar é o padrão quando a fatura anterior não existe, e é o caso da primeira
      // importação de todo cartão. É a única escolha que não inventa dado nenhum: a fatura
      // de julho é de antes de o sistema existir, e não há o que abater.
      acaoSugerida: situacaoDaAnterior === null ? ('IGNORAR' as const) : ('REGISTRAR' as const),
    })),
    linhasNaoReconhecidas: leitura.ignoradas,
  };
}

/**
 * A conferência do arquivo contra a fatura, antes de gravar qualquer coisa.
 *
 * Responde a pergunta que se faz com o extrato do banco ao lado: **bate?** Um total só, o da
 * fatura, nunca respondeu isso — para comparar era preciso somar o arquivo à mão.
 *
 * `naFaturaForaDoExtrato` é a outra ponta, e o que explica a divergência quando ela existe.
 * Dois casos observados em produção: a compra que o banco **cancelou** e removeu do extrato
 * (`Posto Exemplo R$ 50,00`), e a duplicata que uma importação antiga deixou para trás
 * (`Atacado Exemplo R$ 56,99` em duas datas).
 *
 * O casamento é pelo `dedupeHash`, o mesmo que a gravação usa. Critério diferente faria a tela
 * acusar divergência que a gravação não vê, ou o contrário.
 *
 * **As linhas projetadas ficam de fora dos dois lados.** Parcela futura e assinatura ainda não
 * cobrada não estão em extrato nenhum por definição; contá-las faria a divergência aparecer
 * sempre, e um alerta que acende sempre não é alerta.
 */
async function conferirComOExtrato(
  prisma: PrismaClient,
  cartaoId: string,
  mes: string,
  linhas: {
    doExtrato: { valor: string }[];
    /** O que a gravação vai **inserir** — já sem o que ela vai apenas atualizar. */
    entrando: { valor: string }[];
    /** Do lançamento que fica para o valor que a reconciliação vai escrever nele. */
    reconciliados: Map<string, { valor: string; dedupeHash: string }>;
    /** Cada linha do arquivo, com o mesmo hash que a gravação usa. */
    doArquivo: LinhaParaConferencia[];
  },
) {
  // O `projected: false` é a regra: parcela futura e assinatura ainda não cobrada não estão
  // em extrato nenhum. A exceção são as linhas que **este arquivo confirma** — a parcela
  // deixa de ser projeção no mesmo instante em que o extrato a traz, e deixá-la de fora
  // faria a conferência acusar a diferença todo mês, para sempre.
  const gravados = await prisma.invoiceEntry.findMany({
    where: {
      invoice: { cardId: cartaoId, referenceMonth: mes },
      OR: [{ projected: false }, { id: { in: [...linhas.reconciliados.keys()] } }],
    },
    select: {
      id: true,
      date: true,
      description: true,
      amount: true,
      dedupeHash: true,
      installmentNumber: true,
      installmentTotal: true,
    },
    orderBy: { date: 'asc' },
  });

  const totalDoExtrato = somarCentavos(linhas.doExtrato.map((linha) => paraCentavos(linha.valor)));
  const jaNaFatura = somarCentavos(gravados.map((item) => paraCentavos(item.amount.toString())));
  const entrando = somarCentavos(linhas.entrando.map((linha) => paraCentavos(linha.valor)));

  // A linha reconciliada **troca de valor**, não entra de novo. O que muda o total é a
  // diferença — os centavos que o banco acertou na liquidação.
  const corrigido = somarCentavos(
    gravados
      .filter((item) => linhas.reconciliados.has(item.id))
      .map(
        (item) =>
          paraCentavos(linhas.reconciliados.get(item.id)!.valor) -
          paraCentavos(item.amount.toString()),
      ),
  );

  const hashesDoExtrato = new Set(linhas.doArquivo.map((linha) => linha.dedupeHash));
  const hashesGravados = new Set(gravados.map((item) => item.dedupeHash));
  const consumidos = new Set([...linhas.reconciliados.values()].map((alvo) => alvo.dedupeHash));

  // A conta inversa da que separa as novidades: quais dos gravados o arquivo **não**
  // menciona. Os reconciliados saem daqui porque a confirmação vai acertá-los sozinha.
  const orfaos = gravados.filter(
    (item) => !hashesDoExtrato.has(item.dedupeHash) && !linhas.reconciliados.has(item.id),
  );

  // O que sobra do arquivo sem par: nem já gravado, nem consumido por uma reconciliação.
  const semPar = linhas.doArquivo.filter(
    (linha) => !hashesGravados.has(linha.dedupeHash) && !consumidos.has(linha.dedupeHash),
  );

  const pareados = parearComOExtrato(orfaos, semPar);

  return {
    totalDoExtrato: deCentavos(totalDoExtrato),
    totalDaFatura: deCentavos(jaNaFatura + entrando + corrigido),
    naFaturaForaDoExtrato: orfaos
      .filter((item) => !pareados.has(item.id))
      .map((item) => ({
        id: item.id,
        data: item.date,
        descricao: item.description,
        valor: item.amount.toString(),
      })),
  };
}

interface LinhaParaConferencia {
  data: Date;
  descricao: string;
  valor: string;
  parcelaNumero: number | null;
  parcelaTotal: number | null;
  dedupeHash: string;
}

/**
 * Quais órfãos da fatura o arquivo **tem**, só que com a data ou o centavo que o banco mexeu.
 *
 * Não é a reconciliação, e nada é gravado aqui: é só o que impede a lista de "está na fatura
 * e fora do arquivo" de mandar apagar à mão uma linha que está no arquivo.
 *
 * O caso que obrigou a existir é a parcela de um parcelamento antigo. A gravação não a
 * reconcilia — ela já está projetada, e nenhuma linha nova ia entrar — mas o `dedupeHash`
 * inclui a data, então mudar de 21/08 para 22/08 fazia a parcela certa aparecer como sobra.
 * Seguir o conselho da tela ali apagaria uma parcela real e furaria o parcelamento inteiro.
 *
 * Mesma tolerância da reconciliação, e mesmo critério de par mais parecido primeiro, porque
 * é a mesma pergunta: estas duas linhas são a mesma compra?
 */
function parearComOExtrato(
  orfaos: {
    id: string;
    date: Date;
    description: string;
    amount: Prisma.Decimal;
    installmentNumber: number | null;
    installmentTotal: number | null;
  }[],
  semPar: LinhaParaConferencia[],
): Set<string> {
  const pareados = new Set<string>();

  if (orfaos.length === 0 || semPar.length === 0) return pareados;

  const pares = orfaos
    .flatMap((orfao) =>
      semPar.map((linha, indice) => {
        const doExtratoEmCentavos = paraCentavos(linha.valor);

        return {
          orfao,
          indice,
          mesmoGrupo:
            chaveDoGrupo({
              descricao: orfao.description,
              parcelaNumero: orfao.installmentNumber,
              parcelaTotal: orfao.installmentTotal,
            }) === chaveDoGrupo(linha),
          distancia: diasEntre(orfao.date, linha.data),
          diferencaDeValor: Math.abs(doExtratoEmCentavos - paraCentavos(orfao.amount.toString())),
          tolerancia: toleranciaDeValor(doExtratoEmCentavos),
        };
      }),
    )
    .filter(
      (par) =>
        par.mesmoGrupo &&
        par.distancia <= DIAS_DE_TOLERANCIA &&
        par.diferencaDeValor <= par.tolerancia,
    )
    .sort((a, b) => a.diferencaDeValor - b.diferencaDeValor || a.distancia - b.distancia);

  const usadas = new Set<number>();

  for (const par of pares) {
    if (pareados.has(par.orfao.id) || usadas.has(par.indice)) continue;

    pareados.add(par.orfao.id);
    usadas.add(par.indice);
  }

  return pareados;
}

/** Os hashes de deduplicação já gravados na fatura do mês, para saber o que não é novidade. */
async function hashesDaFatura(
  prisma: PrismaClient,
  cartaoId: string,
  mes: string,
): Promise<Set<string>> {
  const lancamentos = await prisma.invoiceEntry.findMany({
    where: { invoice: { cardId: cartaoId, referenceMonth: mes } },
    select: { dedupeHash: true },
  });

  return new Set(lancamentos.map((lancamento) => lancamento.dedupeHash));
}

/** A fatura do mês e quanto falta pagar nela, ou `null` se ela não existe no sistema. */
async function situacaoDaFatura(
  tx: Prisma.TransactionClient | PrismaClient,
  cartaoId: string,
  mes: string,
) {
  const fatura = await tx.invoice.findUnique({
    where: { cardId_referenceMonth: { cardId: cartaoId, referenceMonth: mes } },
    select: { id: true, status: true },
  });

  if (!fatura) return null;

  const obrigacao = await tx.obligation.findFirst({
    where: { originType: 'INVOICE', originId: fatura.id },
    select: { amount: true, settledAmount: true },
  });

  const emAberto = obrigacao
    ? paraCentavos(obrigacao.amount.toString()) - paraCentavos(obrigacao.settledAmount.toString())
    : 0;

  return {
    id: fatura.id,
    status: fatura.status,
    saldoEmAberto: deCentavos(Math.max(emAberto, 0)),
  };
}

/** O mês que aparece em mais linhas divergentes, para a mensagem do aviso citar um só. */
function faturaMaisFrequente(meses: string[]): string {
  if (meses.length === 0) {
    const agora = new Date();

    return `${agora.getUTCFullYear()}-${String(agora.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  const contagem = new Map<string, number>();

  for (const mes of meses) {
    contagem.set(mes, (contagem.get(mes) ?? 0) + 1);
  }

  return [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
}

/**
 * Grava o que foi classificado.
 *
 * A idempotência continua garantida pelo banco — único em (fatura, dedupeHash) com
 * `skipDuplicates` —, então reimportar o mesmo arquivo depois de confirmar não duplica nada.
 */
export async function confirmarImportacao(
  prisma: PrismaClient,
  ctx: Contexto,
  cartaoId: string,
  dados: ConfirmarImportacao,
) {
  const cartao = await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

  const divergentes = [...dados.lancamentos, ...dados.novosParcelamentos].filter(
    (linha) => linha.fatura !== dados.mesSelecionado,
  );

  // Toda linha nasce no mês escolhido, então divergir aqui significa que **a pessoa
  // trocou** a fatura de alguma delas. O aviso continua valendo: mandar um lançamento para
  // outro mês é decisão de peso, e o erro só apareceria quando o total não batesse com o do
  // banco. O que mudou é que agora ele nunca dispara por conta própria.
  if (divergentes.length > 0 && !dados.divergenciaAceita) {
    const encontrada = faturaMaisFrequente(divergentes.map((linha) => linha.fatura));

    throw new ErroDeRegra(
      `Você mandou ${divergentes.length} lançamento(s) para a fatura de ${encontrada}, e não ${dados.mesSelecionado}. Confirme para prosseguir.`,
    );
  }

  // Pessoas e categorias são cadastros da casa: vale qualquer uma do espaço do cartão, e
  // não só as que o titular cadastrou — o filho deve a parte dele seja quem for que o
  // cadastrou.
  const pessoasValidas = new Set(
    (
      await prisma.person.findMany({ where: { spaceId: cartao.spaceId }, select: { id: true } })
    ).map((pessoa) => pessoa.id),
  );

  const categoriasValidas = new Set(
    (
      await prisma.category.findMany({ where: { spaceId: cartao.spaceId }, select: { id: true } })
    ).map((categoria) => categoria.id),
  );

  for (const linha of [...dados.lancamentos, ...dados.novosParcelamentos]) {
    if (linha.responsavelPessoaId && !pessoasValidas.has(linha.responsavelPessoaId)) {
      throw new ErroDeRegra('Responsável não encontrado entre as suas pessoas');
    }

    if (linha.categoriaId && !categoriasValidas.has(linha.categoriaId)) {
      throw new ErroDeRegra('Categoria não encontrada entre as suas categorias');
    }

    if (linha.cotas.length > 0) {
      for (const cota of linha.cotas) {
        if (!pessoasValidas.has(cota.pessoaId)) {
          throw new ErroDeRegra('Pessoa do rateio não encontrada entre as suas pessoas');
        }
      }

      const somaDasCotas = somarCentavos(linha.cotas.map((cota) => paraCentavos(cota.valor)));

      if (somaDasCotas > paraCentavos(linha.valor)) {
        throw new ErroDeRegra(
          `As cotas de "${linha.descricao}" somam mais que a compra de ${linha.valor}`,
        );
      }
    }
  }

  return prisma.$transaction(
    async (tx) => {
      const importacao = await tx.importBatch.create({
        data: {
          cardId: cartaoId,
          // Quem importou, que com a liberação do titular pode não ser ele.
          userId: ctx.userId,
          fileName: dados.nomeDoArquivo,
          fileHash: createHash('sha256')
            .update(JSON.stringify([dados.lancamentos, dados.novosParcelamentos]))
            .digest('hex'),
          rowsTotal:
            dados.lancamentos.length + dados.novosParcelamentos.length + dados.pagamentos.length,
        },
      });

      const faturas = new Map<string, string>();

      const faturaDe = async (mes: string) => {
        const existente = faturas.get(mes);

        if (existente) return existente;

        const fatura = await obterOuCriarFatura(tx, cartaoId, mes, cartao);
        faturas.set(mes, fatura.id);

        return fatura.id;
      };

      let inseridos = 0;
      let ignorados = 0;
      let datasCorrigidas = 0;

      /**
       * O banco muda a data de uma compra quando ela sai de pendente. Antes do loop porque a
       * decisão é do **conjunto**: só reconcilia o grupo em que a fatura ficaria com mais
       * linhas do que o extrato tem, e isso não se sabe olhando uma linha por vez.
       *
       * Uma passada por fatura de destino, e não por linha: o extrato quase sempre cai numa
       * fatura só, e reconsultar a cada linha seria uma ida ao banco por compra.
       */
      const alvosDaReconciliacao = new Map<string, string>();

      for (const mes of new Set(dados.lancamentos.map((linha) => linha.fatura))) {
        const doMes = dados.lancamentos.filter((linha) => linha.fatura === mes);

        const encontrados = await reconciliarDatasCorrigidas(
          tx,
          await faturaDe(mes),
          doMes.map((linha) => ({
            chave: linha.chave,
            data: linha.data,
            descricao: linha.descricao,
            valor: linha.valor,
            parcelaNumero: linha.parcelaNumero,
            parcelaTotal: linha.parcelaTotal,
            dedupeHash: calcularDedupeHash({
              cartaoId,
              mesDeReferencia: mes,
              data: linha.data,
              descricao: linha.descricao,
              valor: linha.valor,
              parcelaNumero: linha.parcelaNumero ?? null,
              parcelaTotal: linha.parcelaTotal ?? null,
              ocorrencia: linha.ocorrencia ?? 0,
            }),
          })),
        );

        for (const [chave, id] of encontrados) alvosDaReconciliacao.set(chave, id);
      }

      // ---- Lançamentos avulsos ----
      for (const linha of dados.lancamentos) {
        const faturaId = await faturaDe(linha.fatura);
        const alvo = alvosDaReconciliacao.get(linha.chave);

        if (alvo) {
          // A mesma compra, com a data e o valor que o banco corrigiu. Atualizar em vez de
          // inserir preserva a categoria e o rateio já ajustados nesta linha.
          //
          // O valor só desce até a soma das cotas: rateio maior que a compra é estado
          // inválido, e a correção de centavos não vale quebrar a conta de quem deve o quê.
          // Na prática a trava quase nunca dispara — a tolerância é de centavos.
          const cotas = await tx.entryShare.aggregate({
            where: { entryId: alvo },
            _sum: { amount: true },
          });

          const rateado = paraCentavos((cotas._sum.amount ?? 0).toString());
          const novoValor = Math.max(paraCentavos(linha.valor), rateado);

          await tx.invoiceEntry.update({
            where: { id: alvo },
            data: {
              date: linha.data,
              amount: deCentavos(novoValor),
              dedupeHash: calcularDedupeHash({
                cartaoId,
                mesDeReferencia: linha.fatura,
                data: linha.data,
                descricao: linha.descricao,
                valor: linha.valor,
                parcelaNumero: linha.parcelaNumero ?? null,
                parcelaTotal: linha.parcelaTotal ?? null,
                ocorrencia: linha.ocorrencia ?? 0,
              }),
            },
          });

          // O total da fatura e a obrigação do dono saem do somatório das linhas; sem isto,
          // o centavo corrigido ficaria só na linha e a fatura seguiria com o valor velho.
          if (rateado > 0) await sincronizarRateio(tx, alvo);

          datasCorrigidas += 1;
          continue;
        }

        const criado = await inserirLancamento(tx, {
          faturaId,
          cartaoId,
          mes: linha.fatura,
          linha,
          importacaoId: importacao.id,
          projetada: false,
          parcelamentoId: null,
        });

        if (criado) inseridos += 1;
        else ignorados += 1;
      }

      // ---- Parcelamentos novos ----
      let parcelasGeradas = 0;
      let parcelamentosCriados = 0;

      for (const linha of dados.novosParcelamentos) {
        const total = linha.parcelaTotal ?? 1;
        const numero = linha.parcelaNumero ?? 1;

        const parcelamento = await tx.installment.upsert({
          where: {
            cardId_descriptionKey_installments_firstMonth_amount: {
              cardId: cartaoId,
              descriptionKey: chaveDoParcelamento(linha.descricao),
              installments: total,
              firstMonth: linha.fatura,
              amount: linha.valor,
            },
          },
          create: {
            cardId: cartaoId,
            description: linha.descricao,
            descriptionKey: chaveDoParcelamento(linha.descricao),
            amount: linha.valor,
            installments: total,
            firstMonth: linha.fatura,
            firstNumber: numero,
            responsiblePersonId: linha.responsavelPessoaId,
          },
          update: { responsiblePersonId: linha.responsavelPessoaId },
        });

        parcelamentosCriados += 1;

        // A parcela do extrato e todas as seguintes, até a última. É isso que faz o
        // compromisso inteiro aparecer no orçamento dos próximos meses em vez de surgir
        // como surpresa a cada fatura.
        for (let passo = 0; numero + passo <= total; passo += 1) {
          const mes = somarMeses(linha.fatura, passo);
          const faturaId = await faturaDe(mes);

          const criado = await inserirLancamento(tx, {
            faturaId,
            cartaoId,
            mes,
            linha: { ...linha, parcelaNumero: numero + passo, parcelaTotal: total },
            importacaoId: importacao.id,
            // Só a primeira veio do extrato; as demais são projeção.
            projetada: passo > 0,
            parcelamentoId: parcelamento.id,
          });

          if (criado) {
            inseridos += 1;
            parcelasGeradas += 1;
          } else {
            ignorados += 1;
          }
        }
      }

      // ---- Parcelas de parcelamentos já conhecidos ----
      //
      // Nada é inserido aqui: a parcela já existe, projetada desde que o parcelamento
      // entrou. O que o extrato traz é a **notícia** sobre ela — a data e o valor que o
      // banco de fato cobrou — e é isso que a torna realizada.
      //
      // Antes disso a parcela ficava `projected` para sempre: chegava o extrato do mês dela
      // e nada acontecia. O realizado da fatura nunca a incluía, e a conferência com o
      // extrato acusava a mesma diferença todo mês.
      let parcelasConfirmadas = 0;

      for (const linha of dados.parcelamentosAnteriores) {
        // O plano é conhecido, mas a fatura não tem a parcela: um parcelamento que nasceu antes
        // desta regra, ou cuja projeção foi apagada. Ela existe no extrato, então entra — pular
        // deixava a fatura abaixo do arquivo, sem nenhuma linha a apontar como culpada.
        if (!linha.lancamentoId) {
          const plano = await tx.installment.findUnique({
            where: { id: linha.parcelamentoId },
            select: { responsiblePersonId: true },
          });

          const faturaId = await faturaDe(linha.faturaDaParcela);

          const criado = await inserirLancamento(tx, {
            faturaId,
            cartaoId,
            mes: linha.faturaDaParcela,
            linha: {
              data: linha.data,
              descricao: linha.descricao,
              valor: linha.valor,
              responsavelPessoaId: plano?.responsiblePersonId ?? null,
              parcelaNumero: linha.parcelaNumero,
              parcelaTotal: linha.parcelaTotal,
              ocorrencia: linha.ocorrencia,
            },
            importacaoId: importacao.id,
            projetada: false,
            parcelamentoId: linha.parcelamentoId,
          });

          if (criado) inseridos += 1;
          else ignorados += 1;

          continue;
        }

        const existente = await tx.invoiceEntry.findUnique({
          where: { id: linha.lancamentoId },
          select: { id: true, amount: true, projected: true, invoiceId: true },
        });

        if (!existente) continue;

        // A fatura entra no mapa para ser ressincronizada no fim: é a sincronização que
        // recalcula o total e a obrigação, e sem ela o valor corrigido ficaria só na linha.
        await faturaDe(linha.faturaDaParcela);

        const cotas = await tx.entryShare.aggregate({
          where: { entryId: existente.id },
          _sum: { amount: true },
        });

        const rateado = paraCentavos((cotas._sum.amount ?? 0).toString());
        const novoValor = Math.max(paraCentavos(linha.valor), rateado);

        const mudou =
          existente.projected || paraCentavos(existente.amount.toString()) !== novoValor;

        if (!mudou) continue;

        await tx.invoiceEntry.update({
          where: { id: existente.id },
          data: {
            date: linha.data,
            // A descrição vem do extrato porque a projeção foi clonada da primeira parcela e
            // carrega o número dela: a parcela de outubro dizia "Parcela 1/6" no meio da
            // fatura de outubro.
            description: linha.descricao,
            amount: deCentavos(novoValor),
            projected: false,
            dedupeHash: calcularDedupeHash({
              cartaoId,
              mesDeReferencia: linha.faturaDaParcela,
              data: linha.data,
              descricao: linha.descricao,
              valor: linha.valor,
              parcelaNumero: linha.parcelaNumero,
              parcelaTotal: linha.parcelaTotal,
              ocorrencia: linha.ocorrencia,
            }),
          },
        });

        if (rateado > 0) await sincronizarRateio(tx, existente.id);

        parcelasConfirmadas += 1;
      }

      // ---- Divergência resolvida: o que a pessoa mandou apagar ----
      //
      // A compra que o banco cancelou e removeu do extrato continua gravada, e é ela que faz
      // a fatura não fechar com o arquivo. Apagar é decisão de quem importa, linha a linha —
      // a importação nunca faz isso sozinha, porque um extrato parcial ou do cartão errado
      // levaria a fatura inteira junto.
      //
      // Acontece **depois** dos lançamentos de propósito: a reconciliação decide olhando a
      // fatura como a prévia a viu, e apagar antes mudaria a contagem que serve de trava.
      let lancamentosRemovidos = 0;

      if (dados.lancamentosARemover.length > 0) {
        // O arquivo inteiro, pelo mesmo hash que a gravação usa. É o que impede a lista
        // vinda da prévia de apagar uma linha que **está** no extrato — entre a prévia e a
        // confirmação a pessoa pode ter trocado de arquivo.
        const noArquivo = new Set<string>([
          ...[...dados.lancamentos, ...dados.novosParcelamentos].map((linha) =>
            calcularDedupeHash({
              cartaoId,
              mesDeReferencia: linha.fatura,
              data: linha.data,
              descricao: linha.descricao,
              valor: linha.valor,
              parcelaNumero: linha.parcelaNumero ?? null,
              parcelaTotal: linha.parcelaTotal ?? null,
              ocorrencia: linha.ocorrencia ?? 0,
            }),
          ),
          ...dados.parcelamentosAnteriores.map((linha) =>
            calcularDedupeHash({
              cartaoId,
              mesDeReferencia: linha.faturaDaParcela,
              data: linha.data,
              descricao: linha.descricao,
              valor: linha.valor,
              parcelaNumero: linha.parcelaNumero,
              parcelaTotal: linha.parcelaTotal,
              ocorrencia: linha.ocorrencia,
            }),
          ),
        ]);

        const atualizados = new Set<string>([
          ...alvosDaReconciliacao.values(),
          ...dados.parcelamentosAnteriores
            .map((linha) => linha.lancamentoId)
            .filter((id): id is string => id !== null),
        ]);

        for (const id of new Set(dados.lancamentosARemover)) {
          const alvo = await tx.invoiceEntry.findFirst({
            where: { id, invoice: { card: await filtroDeCartoesVisiveis(tx, ctx, 'escrita') } },
            select: { id: true, description: true, dedupeHash: true },
          });

          if (!alvo) throw new ErroNaoEncontrado('Lançamento a remover não encontrado');

          // Recusar em vez de pular em silêncio: a pessoa marcou aquela linha para apagar
          // porque a tela disse que ela não estava no extrato. Se está, a tela mentiu, e
          // seguir adiante apagaria uma compra real sem ninguém ficar sabendo.
          if (noArquivo.has(alvo.dedupeHash) || atualizados.has(alvo.id)) {
            throw new ErroDeRegra(
              `"${alvo.description}" está neste arquivo e não pode ser apagada. Refaça a conferência.`,
            );
          }

          await apagarLancamento(tx, id, ctx);
          lancamentosRemovidos += 1;
        }
      }

      // ---- Pagamentos ----
      //
      // As faturas são sincronizadas antes: é a sincronização que cria a obrigação de cada
      // fatura, e sem ela não haveria a que anexar o pagamento — o pagamento seria
      // descartado em silêncio e o usuário veria "0 registrados" sem entender por quê.
      for (const faturaId of faturas.values()) {
        await sincronizarFatura(tx, faturaId);
      }

      let pagamentosRegistrados = 0;
      let pagamentosIgnorados = 0;
      let saldosAnterioresCriados = 0;

      for (const linha of dados.pagamentos) {
        if (linha.acao === 'IGNORAR') {
          pagamentosIgnorados += 1;
          continue;
        }

        let situacao = await situacaoDaFatura(tx, cartaoId, linha.fatura);

        if (linha.acao === 'SALDO_ANTERIOR') {
          // A fatura que falta é reconstruída pelo único dado que temos dela: o valor que
          // foi pago. Nasce e morre no mesmo instante, com um lançamento que se identifica
          // como o que é — sem isso, o dinheiro que saiu do banco não apareceria em lugar
          // nenhum e o saldo da conta ficaria alto para sempre.
          const faturaId = await faturaDe(linha.fatura);

          await inserirLancamento(tx, {
            faturaId,
            cartaoId,
            mes: linha.fatura,
            linha: {
              data: linha.data,
              descricao: 'Saldo anterior (não importado)',
              valor: linha.valor,
              responsavelPessoaId: null,
            },
            importacaoId: importacao.id,
            projetada: false,
            parcelamentoId: null,
          });

          await sincronizarFatura(tx, faturaId);
          saldosAnterioresCriados += 1;
          situacao = await situacaoDaFatura(tx, cartaoId, linha.fatura);
        }

        // Nunca criar fatura por causa de pagamento: fatura nasce de lançamento. Criar aqui
        // deixava para trás uma fatura vazia de R$ 0,00 no a pagar, e o pagamento sumia
        // em silêncio logo depois por não haver obrigação a que se anexar.
        if (!situacao) {
          pagamentosIgnorados += 1;
          continue;
        }

        // O README manda registrar o pagamento apenas se a fatura estiver em aberto.
        if (situacao.status !== 'OPEN') {
          pagamentosIgnorados += 1;
          continue;
        }

        const faturaId = situacao.id;
        faturas.set(linha.fatura, faturaId);

        const obrigacao = await tx.obligation.findFirst({
          where: { originType: 'INVOICE', originId: faturaId },
          select: { id: true },
        });

        if (!obrigacao) {
          pagamentosIgnorados += 1;
          continue;
        }

        // Pagar mais do que se deve é o sintoma de o pagamento ter ido para a fatura errada,
        // e antes disso passava calado: o excedente evaporava e a fatura virava paga.
        if (paraCentavos(linha.valor) > paraCentavos(situacao.saldoEmAberto)) {
          if (!dados.excedenteAceito) {
            throw new ErroDeRegra(
              `O pagamento de ${linha.valor} é maior que o saldo em aberto da fatura de ${linha.fatura} (${situacao.saldoEmAberto}). Confirme para prosseguir.`,
            );
          }
        }

        const dedupeHash = calcularDedupeHash({
          cartaoId,
          mesDeReferencia: linha.fatura,
          data: linha.data,
          descricao: linha.descricao,
          valor: linha.valor,
          ocorrencia: 0,
        });

        const jaExiste = await tx.payment.findFirst({
          where: { obligationId: obrigacao.id, dedupeHash },
          select: { id: true },
        });

        if (jaExiste) {
          pagamentosIgnorados += 1;
          continue;
        }

        await registrarPagamento(tx, obrigacao.id, {
          valor: linha.valor,
          pagoEm: linha.data,
          dedupeHash,
          importBatchId: importacao.id,
          // O extrato do banco é a prova do pagamento da fatura, e quem importa é o dono
          // do cartão — o mesmo que deve à instituição. Não há terceiro para confirmar.
          confirmed: true,
        });

        pagamentosRegistrados += 1;
      }

      await tx.importBatch.update({
        where: { id: importacao.id },
        data: {
          rowsInserted: inseridos,
          rowsSkipped: ignorados,
          paymentsIgnored: pagamentosIgnorados,
        },
      });

      // Segunda passada: os pagamentos mudaram a situação das faturas que quitaram.
      for (const faturaId of faturas.values()) {
        await sincronizarFatura(tx, faturaId);
      }

      const afetadas = await tx.invoice.findMany({
        where: { id: { in: [...faturas.values()] } },
        select: { id: true, referenceMonth: true },
        orderBy: { referenceMonth: 'asc' },
      });

      // O mesmo corte da lista de faturas e do topo da tela: `Invoice.total` soma também a
      // assinatura projetada, e mostrá-lo aqui fazia o modal dizer R$ 40,00 a mais do que a
      // fatura que ele acabou de atualizar.
      const naturezas = await somasPorNatureza(
        tx,
        afetadas.map((fatura) => fatura.id),
      );

      return {
        importacaoId: importacao.id,
        layout: 'confirmado',
        lancamentosInseridos: inseridos,
        lancamentosIgnorados: ignorados,
        datasCorrigidas,
        parcelasConfirmadas,
        lancamentosRemovidos,
        parcelasGeradas,
        parcelamentosCriados,
        pagamentosRegistrados,
        pagamentosIgnorados,
        saldosAnterioresCriados,
        faturasAfetadas: afetadas.map((fatura) => ({
          mes: fatura.referenceMonth.trim(),
          faturaId: fatura.id,
          total: naturezas.get(fatura.id)?.totalRealizado ?? '0.00',
          previsto: naturezas.get(fatura.id)?.totalPrevisto ?? '0.00',
        })),
      };
    },
    // Um parcelamento de 24 vezes cria 24 lançamentos e 24 faturas; o padrão de 5s do
    // Prisma não cobre isso e a importação falharia no meio.
    { timeout: 30_000 },
  );
}

/**
 * Se a linha do extrato é a assinatura projetada.
 *
 * Igualdade exata não serve: a pessoa chama a assinatura de "Netflix" e o extrato traz
 * "NETFLIX.COM". Por isso vale um conter o outro — e com no mínimo quatro caracteres do lado
 * curto, porque um nome de duas letras casaria com meia fatura.
 *
 * O risco de casar errado é pequeno e barato: as candidatas são só as projeções **daquela**
 * fatura, quase sempre uma ou duas, e a pessoa vê o resultado na tela antes de confirmar.
 */
function combinam(descricaoDoExtrato: string, descricaoDaAssinatura: string): boolean {
  if (descricaoDoExtrato === descricaoDaAssinatura) return true;

  const [curta, longa] =
    descricaoDoExtrato.length <= descricaoDaAssinatura.length
      ? [descricaoDoExtrato, descricaoDaAssinatura]
      : [descricaoDaAssinatura, descricaoDoExtrato];

  return curta.length >= 4 && longa.includes(curta);
}

/** Quantos dias de diferença ainda são a mesma compra com a data corrigida pelo banco. */
const DIAS_DE_TOLERANCIA = 7;

/**
 * Quanto o valor pode mudar e ainda ser a mesma compra.
 *
 * O banco ajusta centavos ao liquidar — `Farmacia Exemplo - Parcela 1/6` saiu por R$ 66,13
 * e voltou por R$ 66,15. Um por cento cobre esse tipo de acerto; o teto em reais impede que a
 * porcentagem vire licença numa compra grande, onde 1% de R$ 3.000 seriam R$ 30 e duas compras
 * distintas passariam por uma.
 */
const PORCENTAGEM_DE_TOLERANCIA = 0.01;
const TETO_DA_TOLERANCIA_EM_CENTAVOS = 500;

/**
 * Agrupa o que o banco trata como "a mesma compra", exceto pela data e pelo valor.
 *
 * O valor **saiu** da chave para o caso de correção de centavos caber. Ele volta como
 * tolerância no pareamento, onde é comparado par a par — e a trava da contagem continua
 * segurando o resto.
 */
function chaveDoGrupo(linha: {
  descricao: string;
  parcelaNumero?: number | null;
  parcelaTotal?: number | null;
}): string {
  return [
    normalizarDescricao(linha.descricao),
    linha.parcelaNumero ?? '',
    linha.parcelaTotal ?? '',
  ].join('|');
}

function diasEntre(a: Date, b: Date): number {
  return Math.abs(a.getTime() - b.getTime()) / 86_400_000;
}

/** A diferença de valor que ainda é a mesma compra, em centavos. */
function toleranciaDeValor(valorEmCentavos: number): number {
  return Math.min(
    Math.round(Math.abs(valorEmCentavos) * PORCENTAGEM_DE_TOLERANCIA),
    TETO_DA_TOLERANCIA_EM_CENTAVOS,
  );
}

/**
 * Casa a linha do extrato com o lançamento que **é ela**, quando o banco mudou a data.
 *
 * O problema é real e observado: o Nubank exporta a compra como pendente numa data e, quando
 * ela liquida, reexporta com outra. `Atacado Exemplo R$ 56,99` saiu como 21/08 num extrato e como
 * 22/08 no seguinte. O `dedupeHash` inclui a data, então a segunda importação viu compra
 * nova e lançou de novo — a fatura ficou com R$ 56,99 duas vezes.
 *
 * A dedupe não estava errada; ela só não previa que o banco corrigisse a data depois de já
 * ter exportado a linha. Como o CSV não traz id de transação, não há identidade estável para
 * casar as duas — o que sobra é heurística, e heurística em dinheiro precisa de trava.
 *
 * O **valor** também muda: o banco acerta centavos ao liquidar, e a mesma parcela saiu por
 * R$ 66,13 e voltou por R$ 66,15.
 *
 * **A trava é a contagem do próprio extrato.** Só há reconciliação num grupo (mesma descrição,
 * mesma parcela) quando a fatura ficaria com **mais** linhas daquele grupo do que o extrato
 * tem. O extrato é a verdade sobre quantas vezes aquela compra aconteceu: se a conta fecha,
 * não há o que reconciliar e nada é tocado.
 *
 * É isso que protege os quatro `Bar Exemplo R$ 11,00` de dias diferentes. O extrato traz quatro
 * e a fatura ficaria com quatro — bate, ninguém encosta neles. Uma compra legitimamente
 * repetida nunca é engolida como se fosse correção de data.
 *
 * Sobrando linhas, o pareamento exige **data próxima e valor próximo**, e ordena pelo par mais
 * parecido primeiro — diferença de valor antes da de data, porque o centavo acerta mais que o
 * dia. Um ajuste de liquidação move a compra por poucos dias e alguns centavos; o que estiver
 * a duas semanas ou a dez reais é outra compra.
 *
 * Devolve, por chave de linha, o id do lançamento que ela deve **atualizar** em vez de criar.
 */
async function reconciliarDatasCorrigidas(
  tx: Prisma.TransactionClient,
  faturaId: string,
  linhas: {
    chave: string;
    data: Date;
    descricao: string;
    valor: string;
    parcelaNumero?: number | null;
    parcelaTotal?: number | null;
    dedupeHash: string;
  }[],
): Promise<Map<string, string>> {
  const alvos = new Map<string, string>();

  if (linhas.length === 0) return alvos;

  const existentes = await tx.invoiceEntry.findMany({
    where: { invoiceId: faturaId },
    select: {
      id: true,
      date: true,
      description: true,
      amount: true,
      installmentNumber: true,
      installmentTotal: true,
      dedupeHash: true,
    },
  });

  if (existentes.length === 0) return alvos;

  const hashesNaFatura = new Set(existentes.map((item) => item.dedupeHash));

  // Por grupo: o que o extrato traz, e o que a fatura já tem.
  const doExtrato = new Map<string, typeof linhas>();
  const naFatura = new Map<string, typeof existentes>();

  for (const linha of linhas) {
    const chave = chaveDoGrupo(linha);
    doExtrato.set(chave, [...(doExtrato.get(chave) ?? []), linha]);
  }

  for (const item of existentes) {
    const chave = chaveDoGrupo({
      descricao: item.description,
      parcelaNumero: item.installmentNumber,
      parcelaTotal: item.installmentTotal,
    });

    naFatura.set(chave, [...(naFatura.get(chave) ?? []), item]);
  }

  for (const [chave, doGrupo] of doExtrato) {
    const jaGravados = naFatura.get(chave) ?? [];

    if (jaGravados.length === 0) continue;

    // As que já casam por hash exato ficam de fora dos dois lados: elas se reconhecem
    // sozinhas, e o `skipDuplicates` da inserção as descarta.
    const semPar = doGrupo.filter((linha) => !hashesNaFatura.has(linha.dedupeHash));
    const hashesDoExtrato = new Set(doGrupo.map((linha) => linha.dedupeHash));
    const orfaos = jaGravados.filter((item) => !hashesDoExtrato.has(item.dedupeHash));

    if (semPar.length === 0 || orfaos.length === 0) continue;

    // A trava: sem excedente, a conta fecha e nada é reconciliado. O `+ semPar.length` é o
    // que a fatura ficaria tendo se todas as linhas novas fossem inseridas.
    const excedente = jaGravados.length + semPar.length - doGrupo.length;

    if (excedente <= 0) continue;

    const candidatos = orfaos.map((item) => ({ item, usado: false }));

    // O par mais parecido primeiro, para o mais provável não ser roubado por outro que só
    // estava mais cedo na lista. O centavo desempata antes do dia: valor igual é sinal mais
    // forte de "é a mesma compra" do que data igual.
    const pares = semPar
      .flatMap((linha) =>
        candidatos.map((candidato) => {
          const doExtratoEmCentavos = paraCentavos(linha.valor);

          return {
            linha,
            candidato,
            distancia: diasEntre(linha.data, candidato.item.date),
            diferencaDeValor: Math.abs(
              doExtratoEmCentavos - paraCentavos(candidato.item.amount.toString()),
            ),
            tolerancia: toleranciaDeValor(doExtratoEmCentavos),
          };
        }),
      )
      .filter(
        (par) => par.distancia <= DIAS_DE_TOLERANCIA && par.diferencaDeValor <= par.tolerancia,
      )
      .sort((a, b) => a.diferencaDeValor - b.diferencaDeValor || a.distancia - b.distancia);

    let restam = excedente;

    for (const par of pares) {
      if (restam === 0) break;
      if (par.candidato.usado || alvos.has(par.linha.chave)) continue;

      alvos.set(par.linha.chave, par.candidato.item.id);
      par.candidato.usado = true;
      restam -= 1;
    }
  }

  return alvos;
}

/**
 * Confirma a projeção de uma assinatura com os dados reais do extrato.
 *
 * Casa pela **descrição normalizada** da recorrência, e não pelo `dedupeHash`: o hash
 * depende da data e do centavo, e a projeção foi criada com o dia do vencimento e o valor
 * combinado — o extrato traz a data e o valor de verdade, que quase nunca são os mesmos.
 * Reajuste de preço de streaming é exatamente o caso comum.
 *
 * Confirmar é atualizar a linha existente, e não apagar e criar: apagar perderia a categoria
 * que a pessoa já tinha ajustado ali e o rateio que ela já tinha lançado.
 *
 * Devolve verdadeiro quando confirmou uma projeção, para quem chamou não inserir de novo.
 */
async function reconciliarProjecao(
  tx: Prisma.TransactionClient,
  dados: {
    faturaId: string;
    linha: { data: Date; descricao: string; valor: string; observacao?: string | null };
    importacaoId: string;
  },
  dedupeHash: string,
): Promise<boolean> {
  const projecoes = await tx.invoiceEntry.findMany({
    where: { invoiceId: dados.faturaId, projected: true, recurrenceId: { not: null } },
    select: { id: true, recurrence: { select: { description: true } } },
  });

  if (projecoes.length === 0) return false;

  const alvo = normalizarDescricao(dados.linha.descricao);
  const projecao = projecoes.find(
    (item) => item.recurrence && combinam(alvo, normalizarDescricao(item.recurrence.description)),
  );

  if (!projecao) return false;

  await tx.invoiceEntry.update({
    where: { id: projecao.id },
    data: {
      date: dados.linha.data,
      description: dados.linha.descricao,
      amount: dados.linha.valor,
      projected: false,
      dedupeHash,
      importBatchId: dados.importacaoId,
      ...(dados.linha.observacao && { note: dados.linha.observacao }),
    },
  });

  return true;
}

async function inserirLancamento(
  tx: Prisma.TransactionClient,
  dados: {
    faturaId: string;
    cartaoId: string;
    mes: string;
    linha: {
      data: Date;
      descricao: string;
      valor: string;
      responsavelPessoaId: string | null;
      cotas?: { pessoaId: string; valor: string }[];
      parcelaNumero?: number | null;
      parcelaTotal?: number | null;
      ocorrencia?: number;
      categoriaId?: string | null;
      observacao?: string | null;
    };
    importacaoId: string;
    projetada: boolean;
    parcelamentoId: string | null;
  },
): Promise<boolean> {
  const dedupeHash = calcularDedupeHash({
    cartaoId: dados.cartaoId,
    mesDeReferencia: dados.mes,
    data: dados.linha.data,
    descricao: dados.linha.descricao,
    valor: dados.linha.valor,
    parcelaNumero: dados.linha.parcelaNumero ?? null,
    parcelaTotal: dados.linha.parcelaTotal ?? null,
    // A ocorrência vem da linha, e não fixa em 0: dois cafés de R$ 12 no mesmo dia são duas
    // despesas reais, e com a chave igual o `skipDuplicates` descartava o segundo em
    // silêncio — a pessoa perdia uma despesa e só descobriria conferindo o total.
    ocorrencia: dados.linha.ocorrencia ?? 0,
  });

  // A assinatura projetada é esta mesma cobrança, vista antes de o extrato existir. Ela é
  // **substituída** em vez de conviver com a linha real: as duas somariam a Netflix duas
  // vezes no total da fatura, e a pessoa veria o dobro do que o cartão vai cobrar.
  if (await reconciliarProjecao(tx, dados, dedupeHash)) return true;

  // A parcela projetada que a fatura já tem, mesmo que de outro plano. Acontece quando dados
  // antigos ligaram a parcela 5/6 de R$ 53,85 ao plano de outra compra: o plano novo projetava
  // a 6/6 de novo, e a fatura seguinte ganhava a mesma parcela duas vezes.
  if (
    dados.projetada &&
    dados.linha.parcelaNumero &&
    dados.linha.parcelaTotal &&
    (await tx.invoiceEntry.count({
      where: {
        invoiceId: dados.faturaId,
        installmentNumber: dados.linha.parcelaNumero,
        installmentTotal: dados.linha.parcelaTotal,
        amount: dados.linha.valor,
        description: {
          startsWith: dados.linha.descricao.replace(/\s*-?\s*Parcela \d+\/\d+.*$/i, ''),
        },
      },
    })) > 0
  ) {
    return false;
  }

  const { count } = await tx.invoiceEntry.createMany({
    data: [
      {
        invoiceId: dados.faturaId,
        date: dados.linha.data,
        description: dados.linha.descricao,
        amount: dados.linha.valor,
        installmentNumber: dados.linha.parcelaNumero ?? null,
        installmentTotal: dados.linha.parcelaTotal ?? null,
        installmentId: dados.parcelamentoId,
        projected: dados.projetada,
        dedupeHash,
        categoryId: dados.linha.categoriaId ?? null,
        note: dados.linha.observacao ?? null,
        importBatchId: dados.importacaoId,
      },
    ],
    skipDuplicates: true,
  });

  if (count === 0) return false;

  // Rateio já lançado na classificação: N cotas em vez de uma. Tem prioridade sobre o
  // responsável único — se a pessoa já dividiu a compra na tela de importação, não há
  // porque também mandar tudo para um só.
  if (dados.linha.cotas && dados.linha.cotas.length > 0) {
    const criado = await tx.invoiceEntry.findFirstOrThrow({
      where: { invoiceId: dados.faturaId, dedupeHash },
      select: { id: true },
    });

    await tx.entryShare.createMany({
      data: dados.linha.cotas.map((cota) => ({
        entryId: criado.id,
        personId: cota.pessoaId,
        amount: cota.valor,
      })),
    });

    await sincronizarRateio(tx, criado.id);
  } else if (dados.linha.responsavelPessoaId) {
    // Um responsável na importação é o rateio mais simples: uma cota do valor cheio. A
    // compra fica inteira para aquela pessoa, e ela pode ser redividida depois na fatura.
    const criado = await tx.invoiceEntry.findFirstOrThrow({
      where: { invoiceId: dados.faturaId, dedupeHash },
      select: { id: true },
    });

    await tx.entryShare.create({
      data: {
        entryId: criado.id,
        personId: dados.linha.responsavelPessoaId,
        amount: dados.linha.valor,
      },
    });

    await sincronizarRateio(tx, criado.id);
  }

  return true;
}

export async function listarImportacoes(prisma: PrismaClient, cartaoId: string, ctx: Contexto) {
  await carregarCartaoDoDono(prisma, cartaoId, ctx, 'leitura');

  return prisma.importBatch.findMany({
    where: { cardId: cartaoId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      fileName: true,
      rowsTotal: true,
      rowsInserted: true,
      rowsSkipped: true,
      paymentsIgnored: true,
      createdAt: true,
    },
  });
}

/**
 * Desfaz uma importação.
 *
 * Apaga **exatamente o que aquela importação criou** — os lançamentos, as parcelas que ela
 * projetou, os parcelamentos que nasceram nela e os pagamentos que ela registrou —, e
 * recalcula as faturas afetadas. Uma importação posterior que tenha acrescentado linhas à
 * mesma fatura continua intacta: quem errou o arquivo de agosto não deveria perder o de
 * setembro junto.
 *
 * Não é `deleteMany` na fatura inteira nem exclusão de fatura em cascata pelo mesmo motivo.
 */
export async function excluirImportacao(
  prisma: PrismaClient,
  cartaoId: string,
  ctx: Contexto,
  importacaoId: string,
) {
  await carregarCartaoDoDono(prisma, cartaoId, ctx, 'escrita');

  const importacao = await prisma.importBatch.findFirst({
    where: { id: importacaoId, cardId: cartaoId },
    select: { id: true },
  });

  if (!importacao) throw new ErroNaoEncontrado('Importação não encontrada');

  const lancamentos = await prisma.invoiceEntry.findMany({
    where: { importBatchId: importacaoId },
    select: { id: true, invoiceId: true, installmentId: true, cotas: { select: { id: true } } },
  });

  // As obrigações de rateio apontam para a **cota**, não para o lançamento: com N cotas por
  // compra, o id do lançamento não identifica qual obrigação é de qual pessoa.
  const idsDasCotas = lancamentos.flatMap((lancamento) => lancamento.cotas.map((cota) => cota.id));

  // Dinheiro que trocou de mãos não se desfaz por aqui. Se alguém já pagou a cota de um
  // gasto desta importação, apagar o título sumiria com o registro desse pagamento — e a
  // pessoa que pagou ficaria sem prova nenhuma. Cancelar o rateio à mão é o caminho.
  const cotasPagas = await prisma.obligation.count({
    where: {
      originType: 'CARD_ENTRY',
      originId: { in: idsDasCotas },
      payments: { some: {} },
    },
  });

  if (cotasPagas > 0) {
    throw new ErroDeRegra(
      'Esta importação tem rateio com pagamento registrado. Estorne o pagamento antes de excluí-la.',
    );
  }

  const faturasAfetadas = [...new Set(lancamentos.map((lancamento) => lancamento.invoiceId))];

  return prisma.$transaction(
    async (tx) => {
      // As cobranças de rateio primeiro: elas apontam para as cotas por `originId`, que não
      // é chave estrangeira, então nada as apagaria em cascata — e as cotas somem junto com
      // os lançamentos, por cascata de verdade.
      const { count: repasses } = await tx.obligation.deleteMany({
        where: { originType: 'CARD_ENTRY', originId: { in: idsDasCotas } },
      });

      const { count: pagamentos } = await tx.payment.deleteMany({
        where: { importBatchId: importacaoId },
      });

      const { count: removidos } = await tx.invoiceEntry.deleteMany({
        where: { importBatchId: importacaoId },
      });

      // Parcelamento sem nenhuma parcela ficou órfão: ele só existe para agrupar as
      // parcelas, e sozinho apareceria na tela de parcelamentos como uma compra fantasma.
      const parcelamentos = [
        ...new Set(lancamentos.map((lancamento) => lancamento.installmentId).filter(Boolean)),
      ] as string[];

      let parcelamentosRemovidos = 0;

      for (const parcelamentoId of parcelamentos) {
        const restantes = await tx.invoiceEntry.count({ where: { installmentId: parcelamentoId } });

        if (restantes > 0) continue;

        await tx.installment.delete({ where: { id: parcelamentoId } });
        parcelamentosRemovidos += 1;
      }

      // Todas as faturas do cartão, e não só as que perderam lançamento: a fatura que teve
      // o pagamento removido não perdeu linha nenhuma e mesmo assim deixou de estar
      // quitada. São poucas por cartão, e errar para menos aqui deixaria uma fatura
      // marcada como paga sem pagamento.
      const todasAsFaturas = await tx.invoice.findMany({
        where: { cardId: cartaoId },
        select: { id: true },
      });

      let faturasRemovidas = 0;

      for (const fatura of todasAsFaturas) {
        await sincronizarFatura(tx, fatura.id);
      }

      // Fatura que ficou sem nada é resto da importação desfeita, não histórico. Só sai se
      // também não tiver pagamento: um pagamento sem lançamento ainda é dinheiro pago.
      for (const faturaId of faturasAfetadas) {
        const [lancamentosRestantes, obrigacao] = await Promise.all([
          tx.invoiceEntry.count({ where: { invoiceId: faturaId } }),
          tx.obligation.findFirst({
            where: { originType: 'INVOICE', originId: faturaId },
            select: { id: true, _count: { select: { payments: true } } },
          }),
        ]);

        if (lancamentosRestantes > 0 || (obrigacao?._count.payments ?? 0) > 0) continue;

        if (obrigacao) await tx.obligation.delete({ where: { id: obrigacao.id } });
        await tx.invoice.delete({ where: { id: faturaId } });
        faturasRemovidas += 1;
      }

      await tx.importBatch.delete({ where: { id: importacaoId } });

      return {
        lancamentosRemovidos: removidos,
        pagamentosRemovidos: pagamentos,
        repassesRemovidos: repasses,
        parcelamentosRemovidos,
        faturasRemovidas,
      };
    },
    { timeout: 30_000 },
  );
}

/** Quanto ainda falta de um parcelamento, em reais. */
export function restanteDoParcelamento(
  valorDaParcela: string,
  total: number,
  pagas: number,
): string {
  return deCentavos(paraCentavos(valorDaParcela) * Math.max(total - pagas, 0));
}
