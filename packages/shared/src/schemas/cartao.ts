import { z } from 'zod';

export const formaDePagamentoSchema = z.enum(['CASH', 'BARTER', 'MEAL_VOUCHER', 'CREDIT_CARD']);

export const ROTULO_DA_FORMA_DE_PAGAMENTO: Record<
  z.infer<typeof formaDePagamentoSchema>,
  string
> = {
  CASH: 'Dinheiro',
  BARTER: 'Permuta',
  MEAL_VOUCHER: 'Vale alimentação',
  CREDIT_CARD: 'Cartão de crédito',
};

/** Mês de referência no formato YYYY-MM, o mesmo do banco. */
export const mesDeReferenciaSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM)');

const diaDoMes = z.coerce.number().int().min(1).max(31);

export const criarCartaoSchema = z.object({
  nome: z.string().trim().min(2, 'Informe o nome do cartão'),
  bandeira: z.string().trim().max(30).optional(),
  /**
   * Apenas os quatro últimos dígitos. Número completo, CVV e validade não entram no
   * sistema — minimização exigida pela LGPD, e o que evita que um vazamento vire fraude.
   */
  finalDoCartao: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Informe apenas os 4 últimos dígitos')
    .optional(),
  diaDeFechamento: diaDoMes,
  diaDeVencimento: diaDoMes,
  /** Cartão usado por mais de uma pessoa. */
  compartilhado: z.boolean().default(false),
  /**
   * Hex de seis dígitos, para reconhecer o cartão de relance na home.
   *
   * Ausente deixa o servidor girar a paleta pela ordem de cadastro — cadastrar um cartão
   * não deve exigir decidir uma cor.
   */
  cor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida')
    .optional(),
});

export const atualizarCartaoSchema = criarCartaoSchema
  .partial()
  .extend({ ativo: z.boolean().optional() })
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

export const cartaoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  bandeira: z.string().nullable(),
  finalDoCartao: z.string().nullable(),
  diaDeFechamento: z.number(),
  diaDeVencimento: z.number(),
  ativo: z.boolean(),
  compartilhado: z.boolean(),
  cor: z.string().nullable(),
});

export const statusDaFaturaSchema = z.enum(['OPEN', 'CLOSED', 'PAID']);

export const faturaSchema = z.object({
  id: z.string().uuid(),
  cartaoId: z.string().uuid(),
  mesDeReferencia: z.string(),
  /** Depois desta data a compra vai para a fatura seguinte. */
  fechamento: z.date(),
  vencimento: z.date(),
  status: statusDaFaturaSchema,
  total: z.string(),
  /**
   * O total partido nas duas naturezas que ele mistura.
   *
   * `totalRealizado` é o que já apareceu em extrato; `totalPrevisto` são as parcelas futuras
   * e as assinaturas recorrentes, que entram no total para o orçamento não ser surpreendido —
   * mas ainda não foram cobradas. Somados, dão `total`.
   *
   * Existem porque a fatura de um mês à frente é quase toda previsão, e um número só faz
   * ler como cobrança confirmada o que ainda pode mudar.
   */
  totalRealizado: z.string(),
  totalPrevisto: z.string(),
  totalPago: z.string(),
});

/**
 * A fatura com o nome do cartão.
 *
 * A tela de detalhe chega por link direto — de um aviso, do dashboard, de um recarregamento —
 * e sem o nome do cartão ela é uma lista de lançamentos que não diz de onde vem, nem para
 * onde o voltar leva.
 */
export const detalheDaFaturaSchema = faturaSchema.extend({ cartao: z.string() });

/** Uma cota do rateio: quanto uma pessoa deve desta compra. */
export const cotaDoLancamentoSchema = z.object({
  pessoaId: z.string().uuid(),
  nome: z.string(),
  /** Cor da pessoa, para reconhecê-la de relance na fatura. */
  cor: z.string().nullable(),
  valor: z.string(),
});

export const lancamentoDaFaturaSchema = z.object({
  id: z.string().uuid(),
  data: z.date(),
  descricao: z.string(),
  valor: z.string(),
  parcelaNumero: z.number().nullable(),
  parcelaTotal: z.number().nullable(),
  observacao: z.string().nullable(),
  /** O apelido do fornecedor, quando existe. A descrição segue visível em letra menor. */
  apelido: z.string().nullable(),
  /**
   * A cobrança ainda não apareceu em extrato nenhum.
   *
   * É a parcela futura de um parcelamento e a assinatura recorrente do mês que vem: elas
   * entram no total da fatura para o orçamento não ser surpreendido, mas são **previsão**. A
   * tela precisa dizer isso — misturadas com as compras que já aconteceram, a fatura parece
   * cobrar hoje o que só vai cobrar depois.
   */
  projetado: z.boolean(),
  /** Em que se gastou. Nulo quando ainda não foi classificado. */
  categoriaId: z.string().uuid().nullable(),
  categoriaNome: z.string().nullable(),
  categoriaCor: z.string().nullable(),
  /** Quanto cada terceiro deve desta compra. Vazia significa que ela é toda sua. */
  cotas: z.array(cotaDoLancamentoSchema),
  /** O que resta para você depois das cotas. */
  suaParte: z.string(),
});

/** A observação da linha da fatura. `null` apaga. */
export const observarLancamentoSchema = z.object({
  observacao: z.string().trim().max(500).nullable(),
});

/** A categoria da linha da fatura. `null` desclassifica. */
export const categorizarLancamentoSchema = z.object({
  categoriaId: z.string().uuid().nullable(),
});

/**
 * Como ratear uma compra da fatura.
 *
 * Dois modos, porque são duas situações diferentes. `IGUAL` é o caso comum — a pizza
 * dividida entre quatro — e digitar quatro valores iguais à mão é trabalho que o sistema
 * pode fazer, com a mesma regra de centavo que o rateio de grupo usa. `VALORES` é quando as
 * partes não são iguais, e aí só quem esteve lá sabe quanto é de cada um.
 *
 * Lista vazia desfaz o rateio: a compra volta a ser inteiramente sua.
 */
export const ratearLancamentoSchema = z.discriminatedUnion('modo', [
  z.object({
    modo: z.literal('IGUAL'),
    pessoaIds: z.array(z.string().uuid()),
    /**
     * Se a sua parte entra na divisão.
     *
     * Verdadeiro no caso comum: você pagou e está no rolê, então divide com os outros. Falso
     * quando a compra é inteiramente de terceiros — o presente que você comprou pelos três.
     */
    incluirVoce: z.boolean().default(true),
  }),
  z.object({
    modo: z.literal('VALORES'),
    cotas: z.array(
      z.object({
        pessoaId: z.string().uuid(),
        valor: z
          .string()
          .regex(/^\d+(\.\d{1,2})?$/, 'Valor inválido')
          .refine((valor) => Number(valor) > 0, 'A cota precisa ser maior que zero'),
      }),
    ),
  }),
]);

export type FormaDePagamento = z.infer<typeof formaDePagamentoSchema>;
export type CriarCartao = z.infer<typeof criarCartaoSchema>;
export type AtualizarCartao = z.infer<typeof atualizarCartaoSchema>;
export type Cartao = z.infer<typeof cartaoSchema>;
export type Fatura = z.infer<typeof faturaSchema>;
export type DetalheDaFatura = z.infer<typeof detalheDaFaturaSchema>;
export type LancamentoDaFatura = z.infer<typeof lancamentoDaFaturaSchema>;
export type ObservarLancamento = z.infer<typeof observarLancamentoSchema>;
export type CategorizarLancamento = z.infer<typeof categorizarLancamentoSchema>;
export type CotaDoLancamento = z.infer<typeof cotaDoLancamentoSchema>;
export type RatearLancamento = z.infer<typeof ratearLancamentoSchema>;
