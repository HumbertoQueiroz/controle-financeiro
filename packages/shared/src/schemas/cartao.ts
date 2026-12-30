import { z } from 'zod';
import { mesNoIntervalo } from '../texto.js';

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
export const mesDeReferenciaSchema = mesNoIntervalo('Mês inválido (use AAAA-MM)');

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
  /**
   * O limite total do cartão. Opcional, e `null` limpa.
   *
   * Cadastrar um cartão não pode exigir abrir o app do banco para conferir um número que não
   * muda o funcionamento de nada — sem ele, a tela apenas não fala de limite.
   */
  limite: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valor inválido')
    .nullable()
    .optional(),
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
  /** O limite total, quando cadastrado. Nulo esconde toda a leitura de limite na tela. */
  limite: z.string().nullable(),
  /**
   * O gasto: o que o banco já cobrou e ainda não foi pago.
   *
   * São as linhas **não projetadas** das faturas em aberto, menos o que já foi pago nelas.
   * Parcela futura e assinatura projetada ficam de fora: não são gasto deste mês.
   */
  usado: z.string(),
  /**
   * `limite − usado − parcelasAVencer`, a conta do banco: a compra parcelada fica reservada
   * inteira no limite. Nulo quando não há limite cadastrado.
   */
  disponivel: z.string().nullable(),
  /**
   * O que já está contratado e ainda vai ser cobrado: parcelas das faturas seguintes.
   *
   * Fora do `usado` porque não é gasto deste mês, mas **desconta do disponível**: o banco já
   * reservou esse limite.
   */
  parcelasAVencer: z.string(),
  /** Data e hora da última importação de fatura (CSV ou OFX). Nulo se nunca houve. */
  ultimaImportacao: z.date().nullable(),
  /**
   * De quem é o que está tomado no cartão, **você inclusive**.
   *
   * O limite responde quanto ainda dá para gastar; esta lista responde de quem é o que já foi.
   * Num cartão compartilhado as duas perguntas são diferentes: R$ 3.029,62 em faturas abertas
   * das quais R$ 2.800 são de outra pessoa não aperta o seu mês, e o número sozinho não conta
   * isso.
   *
   * Vazia quando não há rateio nenhum — uma lista de um item só para dizer que o cartão é todo
   * seu é ruído.
   */
  partes: z
    .array(
      z.object({
        pessoaId: z.string().uuid().nullable(),
        nome: z.string(),
        cor: z.string().nullable(),
        valor: z.string(),
        /** A sua própria linha, para a tela poder destacá-la. */
        sua: z.boolean().default(false),
      }),
    )
    .default([]),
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
   * `totalRealizado` é o que **já é compromisso firme**: o que apareceu em extrato mais as
   * parcelas futuras dos parcelamentos. `totalPrevisto` é o que ainda é **estimativa** — as
   * assinaturas recorrentes projetadas, que entram no total para o orçamento não ser
   * surpreendido, mas dependem de o mês repetir o passado. Somados, dão `total`.
   *
   * A parcela futura fica no realizado de propósito. Ela ainda não veio em extrato nenhum,
   * mas foi contratada: a 4/10 do sofá vai ser cobrada, no valor que está ali. Quem pode
   * deixar de existir é o corte de cabelo do mês que vem, que talvez nem seja pago no
   * cartão — e é esse o tipo de linha que o previsto isola.
   *
   * Existem porque a fatura de um mês à frente mistura as duas coisas, e um número só faz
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
   * É a parcela futura de um parcelamento e a assinatura recorrente do mês que vem. Serve
   * para a importação reconhecer a linha quando o extrato chegar, em vez de duplicá-la.
   */
  projetado: z.boolean(),
  /**
   * A cobrança é **estimativa**: pode não acontecer, ou não neste valor.
   *
   * É `projetado` menos as parcelas de parcelamento — a 4/10 do sofá não veio no extrato,
   * mas foi contratada e vai ser cobrada. O que pode deixar de existir é a assinatura
   * projetada do mês que vem.
   *
   * A tela separa por aqui, e não por `projetado`: no mesmo bloco das estimativas, a parcela
   * certa parecia dúvida, e o total da fatura contando-a como previsão dizia que dava para
   * não pagá-la.
   */
  estimado: z.boolean(),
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

/**
 * O que um membro da casa vê do cartão de outro membro: liberação do titular, por pessoa.
 *
 * Sem liberação, quem tem compra repassada no cartão vê só o nome dele e a própria parte.
 */
export const acessoAoCartaoSchema = z.object({
  usuarioId: z.string().uuid(),
  nome: z.string(),
  cor: z.string().nullable(),
  verVencimento: z.boolean(),
  verLimite: z.boolean(),
});

export type AcessoAoCartao = z.infer<typeof acessoAoCartaoSchema>;

export const atualizarAcessoAoCartaoSchema = z.object({
  verVencimento: z.boolean(),
  verLimite: z.boolean(),
});

export type AtualizarAcessoAoCartao = z.infer<typeof atualizarAcessoAoCartaoSchema>;

/**
 * Um cartão de outro membro em que você tem compra: o resumo que o familiar vê.
 *
 * `vencimento` e `disponivel` vêm nulos quando o titular não liberou — o servidor nem os
 * manda, para não depender da tela esconder.
 */
export const cartaoQueUsoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  cor: z.string().nullable(),
  /** O titular, com o nome da conta dele. */
  titular: z.string(),
  /** A sua parte ainda em aberto, somando as faturas. */
  suaParte: z.string(),
  /** A sua parte em aberto em cada fatura, pelo mês do vencimento (AAAA-MM), em ordem. */
  porMes: z.array(z.object({ mes: z.string(), valor: z.string() })).default([]),
  /** O próximo vencimento de uma compra sua em aberto, se liberado. */
  vencimento: z.date().nullable(),
  /** O limite disponível do cartão, se liberado (e se o titular cadastrou o limite). */
  disponivel: z.string().nullable(),
  verVencimento: z.boolean(),
  verLimite: z.boolean(),
  /** Data e hora da última importação de fatura do titular, para saber quão novos são os números. */
  ultimaImportacao: z.date().nullable(),
});

export type CartaoQueUso = z.infer<typeof cartaoQueUsoSchema>;
