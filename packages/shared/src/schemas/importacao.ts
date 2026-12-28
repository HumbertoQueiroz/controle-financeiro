import { z } from 'zod';
import { mesDeReferenciaSchema } from './cartao.js';

/**
 * A importação acontece em duas fases: prévia e confirmação.
 *
 * A prévia lê o arquivo e devolve o que encontrou, sem gravar nada. Quem confirma é a
 * pessoa, depois de classificar responsáveis e conferir as faturas de destino — gravar
 * primeiro e perguntar depois deixaria lançamento errado no sistema no intervalo.
 */

export const linhaDaPreviaSchema = z.object({
  /** Identifica a linha entre a prévia e a confirmação. */
  chave: z.string(),
  data: z.date(),
  descricao: z.string(),
  valor: z.string(),
  /** Calculada a partir da data da compra e do dia de fechamento; pode ser trocada. */
  faturaSugerida: mesDeReferenciaSchema,
  parcelaNumero: z.number().nullable(),
  parcelaTotal: z.number().nullable(),
  /**
   * Índice desta linha entre as idênticas do mesmo arquivo.
   *
   * Viaja da prévia até a gravação porque é o que distingue duas compras legitimamente
   * iguais no mesmo dia. Recalcular na confirmação seria recalcular sobre uma lista que a
   * tela pode ter reordenado — e a ordem é justamente o que define a ocorrência.
   */
  ocorrencia: z.number().int().min(0).default(0),
  /** Categoria de um lançamento igual já classificado antes. Nula quando não há de onde tirar. */
  categoriaSugerida: z.string().uuid().nullable().default(null),
  /** Quem pagou compras parecidas neste fornecedor. */
  responsavelSugerido: z.string().uuid().nullable().default(null),
  /** O apelido do fornecedor, quando a pessoa deu um. A descrição continua visível. */
  apelido: z.string().nullable().default(null),
  /**
   * Verdadeiro quando a sugestão veio de uma compra de **valor parecido**, e não do padrão
   * do fornecedor. A tela diz isso, porque é o que explica por que ela apareceu.
   */
  porValorParecido: z.boolean().default(false),
});

export const parcelamentoDaPreviaSchema = linhaDaPreviaSchema.extend({
  parcelaNumero: z.number(),
  parcelaTotal: z.number(),
  /** Meses das parcelas que serão criadas, da atual até a última. */
  mesesDasParcelas: z.array(mesDeReferenciaSchema),
});

export const parcelamentoConhecidoSchema = z.object({
  /** Identifica a linha entre a prévia e a confirmação. */
  chave: z.string(),
  parcelamentoId: z.string().uuid(),
  data: z.coerce.date(),
  descricao: z.string(),
  valor: z.string(),
  parcelaNumero: z.number(),
  parcelaTotal: z.number(),
  ocorrencia: z.number().int().min(0).default(0),
  /** A parcela que já existe no sistema, e por isso não será lançada de novo. */
  faturaDaParcela: mesDeReferenciaSchema,
  responsavel: z.string().nullable(),
  /**
   * O lançamento que esta parcela **confirma**.
   *
   * A parcela foi projetada quando o parcelamento entrou, com o valor e a data que se sabia
   * na época. O extrato traz os de verdade, e é ele que manda: a confirmação atualiza a
   * linha projetada em vez de ignorá-la. Sem isso, a parcela ficava previsto para sempre e
   * a fatura nunca fechava com o extrato.
   *
   * Nulo quando o sistema não achou a linha — parcelamento importado antes de a projeção
   * existir, ou parcela que alguém apagou à mão.
   */
  lancamentoId: z.string().uuid().nullable().default(null),
  /** Se a linha que ela confirma ainda está como previsto. */
  projetada: z.boolean().default(false),
});

/**
 * O que fazer com uma linha de pagamento encontrada no arquivo.
 *
 * `REGISTRAR` abate a fatura de destino; `IGNORAR` descarta a linha; `SALDO_ANTERIOR` cria
 * a fatura que falta com um único lançamento do valor pago, para o caixa não ficar torto.
 */
export const acaoDoPagamentoSchema = z.enum(['REGISTRAR', 'IGNORAR', 'SALDO_ANTERIOR']);

export const pagamentoDaPreviaSchema = linhaDaPreviaSchema.extend({
  /** Se a fatura de destino já existe no sistema. */
  faturaExiste: z.boolean(),
  /** Quanto ainda falta pagar nela. Nulo quando a fatura não existe. */
  saldoEmAberto: z.string().nullable(),
  /** O que o sistema propõe fazer, para a tela já vir com a escolha certa marcada. */
  acaoSugerida: acaoDoPagamentoSchema,
});

export const previaDaImportacaoSchema = z.object({
  cartaoId: z.string().uuid(),
  layout: z.string(),
  /** O mês que a análise sugere para o arquivo inteiro, pela maioria dos lançamentos. */
  faturaSugerida: mesDeReferenciaSchema,
  /** Compras avulsas que ainda não estão na fatura, para classificar responsável. */
  lancamentos: z.array(linhaDaPreviaSchema),
  /** Compras que já estão na fatura. Vão junto na gravação e o banco as descarta. */
  lancamentosConhecidos: z.array(linhaDaPreviaSchema),
  /** Parcelamentos que aparecem pela primeira vez neste extrato. */
  novosParcelamentos: z.array(parcelamentoDaPreviaSchema),
  /** Parcelas de compras já conhecidas — serão ignoradas para não duplicar. */
  parcelamentosAnteriores: z.array(parcelamentoConhecidoSchema),
  /** Linhas de pagamento da fatura encontradas no arquivo. */
  pagamentos: z.array(pagamentoDaPreviaSchema),
  linhasNaoReconhecidas: z.number(),
  /**
   * A conferência com o extrato, feita **antes** de gravar.
   *
   * `totalDoExtrato` é o que o arquivo soma em compras; `totalDaFatura` é como a fatura de
   * destino fica depois de confirmar — o que já está lá mais o que entra agora. Batendo, a
   * importação está fiel ao extrato; divergindo, alguma coisa sobra de um lado.
   *
   * O previsto fica **fora** dos dois: parcela futura e assinatura projetada não estão em
   * extrato nenhum por definição, e somá-las faria a divergência aparecer sempre.
   */
  totalDoExtrato: z.string().default('0.00'),
  totalDaFatura: z.string().default('0.00'),
  /**
   * Quantas linhas do arquivo a confirmação vai **atualizar** em vez de inserir, porque o
   * banco mudou a data ou o centavo depois de já ter exportado a compra.
   *
   * Vem na prévia, e não só no resultado, porque é o que explica a diferença entre o que a
   * tela lista como novidade e o quanto a fatura de fato cresce.
   */
  datasCorrigidas: z.number().int().min(0).default(0),
  /**
   * O mês que as **parcelas conhecidas** deste arquivo dizem ser o dele.
   *
   * Nulo quando elas concordam com o mês escolhido, que é o caso normal, e também quando não
   * há parcela conhecida nenhuma para opinar.
   *
   * Ele existe porque o arquivo, sozinho, não diz de que fatura é: a data da compra não
   * serve — o extrato de novembro traz compras de outubro — e o nome do arquivo é a data do
   * download. A parcela conhecida é a única linha que sabe: o sistema já projetou a parcela 6
   * de um parcelamento para novembro, então um extrato que traz a parcela 6 é o de novembro.
   *
   * Sem isso, escolher o mês errado importava um extrato inteiro para a fatura errada, e o
   * único sinal era um total que não fechava.
   */
  mesProvavel: mesDeReferenciaSchema.nullable().default(null),
  /** Quantas parcelas conhecidas apontam para o {@link mesProvavel}, de quantas ao todo. */
  parcelasNoMesProvavel: z.number().int().min(0).default(0),
  parcelasConhecidas: z.number().int().min(0).default(0),
  /**
   * O que está gravado na fatura e **não veio neste extrato**.
   *
   * É a outra ponta da conferência, e o que explica a divergência quando ela existe. Dois
   * casos reais: a compra que o banco cancelou e removeu do extrato, e a duplicata que uma
   * importação antiga deixou para trás.
   *
   * Só informa — a importação nunca apaga o que já está gravado. Um extrato parcial, ou do
   * cartão errado, destruiria a fatura inteira se pudesse.
   */
  naFaturaForaDoExtrato: z
    .array(
      z.object({
        id: z.string().uuid(),
        data: z.date(),
        descricao: z.string(),
        valor: z.string(),
      }),
    )
    .default([]),
});

/** `null` no responsável significa "meu": a compra é de quem é dono do cartão. */
const responsavelSchema = z.string().uuid().nullable();

export const classificacaoDeLancamentoSchema = z.object({
  chave: z.string(),
  data: z.coerce.date(),
  descricao: z.string(),
  valor: z.string(),
  fatura: mesDeReferenciaSchema,
  responsavelPessoaId: responsavelSchema,
  /**
   * Rateio já lançado na própria classificação, antes de a linha existir no banco.
   *
   * Vazio é o caso comum — a compra é toda sua ou toda do responsável. Quando preenchido,
   * substitui o `responsavelPessoaId`: a compra é dividida entre estas pessoas, e o que
   * sobra é seu, a mesma regra do rateio feito depois na fatura.
   */
  cotas: z
    .array(
      z.object({
        pessoaId: z.string().uuid(),
        valor: z
          .string()
          .regex(/^\d+(\.\d{1,2})?$/, 'Valor inválido')
          .refine((valor) => Number(valor) > 0, 'A cota precisa ser maior que zero'),
      }),
    )
    .default([]),
  parcelaNumero: z.number().nullable().optional(),
  parcelaTotal: z.number().nullable().optional(),
  ocorrencia: z.number().int().min(0).default(0),
  categoriaId: z.string().uuid().nullable().default(null),
  /**
   * O que a pessoa quer lembrar sobre aquela compra.
   *
   * A descrição vem do banco e não dá para mudar sem quebrar a deduplicação da
   * reimportação — a observação é o campo que sobra para o contexto.
   */
  observacao: z.string().trim().max(500).nullable().default(null),
});

export const confirmarImportacaoSchema = z.object({
  nomeDoArquivo: z.string().max(255).default('fatura.csv'),
  /** O mês que a pessoa escolheu antes de importar, usado para detectar divergência. */
  mesSelecionado: mesDeReferenciaSchema,
  lancamentos: z.array(classificacaoDeLancamentoSchema),
  novosParcelamentos: z.array(classificacaoDeLancamentoSchema),
  /**
   * As parcelas de parcelamentos já conhecidos, como vieram no extrato.
   *
   * Nada é inserido a partir delas — a parcela já existe. Elas viajam para a confirmação
   * porque são a **notícia** sobre uma linha projetada: a data, o valor e o número de
   * parcela que o banco de fato cobrou.
   */
  parcelamentosAnteriores: z.array(parcelamentoConhecidoSchema).default([]),
  pagamentos: z.array(
    z.object({
      chave: z.string(),
      data: z.coerce.date(),
      descricao: z.string(),
      valor: z.string(),
      fatura: mesDeReferenciaSchema,
      acao: acaoDoPagamentoSchema.default('REGISTRAR'),
    }),
  ),
  /**
   * Lançamentos da fatura que a pessoa mandou apagar por **não estarem neste extrato**.
   *
   * É a resolução da divergência, decidida linha a linha na própria tela de conferência: a
   * compra que o banco cancelou sai, a que ele só ainda não processou fica. A importação
   * nunca decide isso sozinha — extrato parcial, ou do cartão errado, apagaria a fatura
   * inteira se pudesse.
   *
   * O servidor recusa qualquer id que **esteja** no arquivo: a lista vem da prévia, e entre
   * a prévia e a confirmação a pessoa pode ter trocado de arquivo.
   */
  lancamentosARemover: z.array(z.string().uuid()).default([]),
  /**
   * Confirma que a pessoa viu o alerta de divergência entre o mês escolhido e o que o
   * arquivo indica. Sem isso a gravação é recusada — o alerta é o ponto, não o aviso.
   */
  divergenciaAceita: z.boolean().default(false),
  /**
   * Confirma que a pessoa viu o alerta de pagamento maior que o saldo em aberto da fatura.
   *
   * Separado da divergência de propósito: são dois erros diferentes, e um flag só faria
   * aceitar um alerta silenciar o outro que a pessoa nunca chegou a ver.
   */
  excedenteAceito: z.boolean().default(false),
});

export const divergenciaSchema = z.object({
  mesSelecionado: z.string(),
  mesEncontrado: z.string(),
  quantidade: z.number(),
});

export const resultadoDaImportacaoSchema = z.object({
  importacaoId: z.string().uuid(),
  layout: z.string(),
  lancamentosInseridos: z.number(),
  lancamentosIgnorados: z.number(),
  /**
   * Compras que já estavam na fatura e tiveram **a data corrigida** pelo banco.
   *
   * Não são novas nem ignoradas: são as mesmas linhas, reencontradas com outra data. Aparecem
   * no resultado porque uma reimportação que muda algo em silêncio é o tipo de coisa que se
   * descobre tarde, conferindo o total.
   */
  datasCorrigidas: z.number().default(0),
  /** Parcelas projetadas que este extrato confirmou, com a data e o valor reais do banco. */
  parcelasConfirmadas: z.number().default(0),
  /** Lançamentos apagados por não constarem do extrato, por escolha de quem importou. */
  lancamentosRemovidos: z.number().default(0),
  parcelasGeradas: z.number(),
  parcelamentosCriados: z.number(),
  pagamentosRegistrados: z.number(),
  pagamentosIgnorados: z.number(),
  /** Faturas anteriores criadas a partir de um pagamento sem fatura no sistema. */
  saldosAnterioresCriados: z.number(),
  faturasAfetadas: z.array(
    z.object({
      mes: z.string(),
      faturaId: z.string().uuid(),
      /** O que é compromisso firme — o mesmo número da lista de faturas. */
      total: z.string(),
      /** Estimativa ainda não confirmada em extrato (assinatura projetada). */
      previsto: z.string().default('0.00'),
    }),
  ),
});

export type PreviaDaImportacao = z.infer<typeof previaDaImportacaoSchema>;
export type LinhaDaPrevia = z.infer<typeof linhaDaPreviaSchema>;
export type ParcelamentoDaPrevia = z.infer<typeof parcelamentoDaPreviaSchema>;
export type PagamentoDaPrevia = z.infer<typeof pagamentoDaPreviaSchema>;
export type AcaoDoPagamento = z.infer<typeof acaoDoPagamentoSchema>;
export type ParcelamentoConhecido = z.infer<typeof parcelamentoConhecidoSchema>;
export type ConfirmarImportacao = z.infer<typeof confirmarImportacaoSchema>;
export type ClassificacaoDeLancamento = z.infer<typeof classificacaoDeLancamentoSchema>;
export type ResultadoDaImportacao = z.infer<typeof resultadoDaImportacaoSchema>;

// ---------------------------------------------------------------------------
// Parcelamentos
// ---------------------------------------------------------------------------

export const parcelaSchema = z.object({
  id: z.string().uuid(),
  numero: z.number().nullable(),
  fatura: z.string(),
  valor: z.string(),
  /** Ainda não apareceu em extrato: foi projetada na importação. */
  projetada: z.boolean(),
  /** Já saiu do bolso: fatura quitada, ou a cota com baixa na compra repassada. */
  paga: z.boolean().default(false),
});

export const parcelamentoSchema = z.object({
  id: z.string().uuid(),
  descricao: z.string(),
  valorDaParcela: z.string(),
  valorTotal: z.string(),
  quantidadeDeParcelas: z.number(),
  cartaoId: z.string().uuid(),
  cartao: z.string(),
  responsavelPessoaId: z.string().uuid().nullable(),
  responsavel: z.string().nullable(),
  /** A última parcela que o banco já cobrou (veio no extrato), paga ou não. */
  parcelaAtual: z.number().default(0),
  /** As que já foram pagas, incluídas as anteriores à entrada do cartão no sistema. */
  parcelasPagas: z.number(),
  restante: z.string(),
  parcelas: z.array(parcelaSchema),
  /**
   * Compra sua no cartão de outra pessoa da casa: valores da sua cota, sem trocar quem paga
   * nem remover parcelas — isso é com o titular.
   */
  somenteLeitura: z.boolean().default(false),
});

export const atualizarParcelamentoSchema = z.object({
  responsavelPessoaId: z.string().uuid().nullable(),
});

export const importacaoSchema = z.object({
  id: z.string().uuid(),
  fileName: z.string(),
  rowsTotal: z.number(),
  rowsInserted: z.number(),
  rowsSkipped: z.number(),
  paymentsIgnored: z.number(),
  createdAt: z.coerce.date(),
});

export const resultadoDaExclusaoSchema = z.object({
  lancamentosRemovidos: z.number(),
  pagamentosRemovidos: z.number(),
  repassesRemovidos: z.number(),
  parcelamentosRemovidos: z.number(),
  faturasRemovidas: z.number(),
});

export type Importacao = z.infer<typeof importacaoSchema>;
export type ResultadoDaExclusao = z.infer<typeof resultadoDaExclusaoSchema>;

export type Parcelamento = z.infer<typeof parcelamentoSchema>;
export type Parcela = z.infer<typeof parcelaSchema>;
