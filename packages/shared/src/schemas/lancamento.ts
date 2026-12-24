import { z } from 'zod';
import { MENSAGEM_DE_VALOR_MAXIMO, valorCabeNoBanco } from '../dinheiro.js';
import { dataSchema, textoLimpo } from '../texto.js';
import { formaDePagamentoSchema, mesDeReferenciaSchema } from './cartao.js';

export const direcaoSchema = z.enum(['RECEIVABLE', 'PAYABLE']);

export const ROTULO_DA_DIRECAO: Record<z.infer<typeof direcaoSchema>, string> = {
  RECEIVABLE: 'A receber',
  PAYABLE: 'A pagar',
};

const valorSchema = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Valor inválido')
  .refine((valor) => Number(valor) > 0, 'O valor precisa ser maior que zero')
  .refine(valorCabeNoBanco, MENSAGEM_DE_VALOR_MAXIMO);

export const criarLancamentoSchema = z.object({
  direcao: direcaoSchema,
  descricao: textoLimpo(
    z.string().min(2, 'Descreva o lançamento').max(120, 'Use até 120 caracteres'),
  ),
  valor: valorSchema,
  /** Quando vence. A outra data — a baixa — só existe quando o dinheiro se move. */
  vencimento: dataSchema,
  formaDePagamento: formaDePagamentoSchema,
  /** De quem se recebe, ou a quem se paga, quando não é pessoa cadastrada. */
  contraparte: textoLimpo(z.string().max(80)).optional(),
  /** Pessoa da agenda, quando a contraparte é alguém do sistema. */
  pessoaId: z.string().uuid().optional(),
  /** Classificação. Opcional: exigir travaria o lançamento rápido. */
  categoriaId: z.string().uuid().optional(),
  /**
   * O que a descrição não conta: "combinei de pagar em duas vezes".
   *
   * Separada da descrição de propósito. A descrição é o nome do lançamento e aparece em
   * lista, busca e relatório; enfiar o contexto nela faria a coluna crescer e a busca casar
   * com o texto errado.
   */
  observacao: textoLimpo(z.string().max(500)).optional(),
});

export const atualizarLancamentoSchema = criarLancamentoSchema
  .omit({ direcao: true, categoriaId: true })
  .partial()
  .extend({
    /**
     * `null` desclassifica.
     *
     * Sem o nulo, uma categoria escolhida por engano seria permanente — dava para trocá-la
     * por outra, nunca para tirá-la, e o único caminho era apagar o lançamento e refazê-lo.
     */
    categoriaId: z.string().uuid().nullable().optional(),
  })
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

/**
 * Baixa: registra que o dinheiro se moveu, quando, e opcionalmente por quê.
 *
 * A data é informada, não assumida como hoje: quem lança no domingo o que pagou na
 * sexta precisa que o caixa mostre sexta, senão o fechamento do mês sai errado na virada.
 *
 * Um título aceita vários pagamentos — metade no dia 5, o resto no dia 20 —, e cada um
 * guarda a própria observação.
 */
export const darBaixaSchema = z.object({
  dataDaBaixa: dataSchema,
  /** Ausente significa quitar o que falta. Pode ser maior que o título: são juros ou multa. */
  valorPago: valorSchema.optional(),
  /**
   * Fecha o título mesmo pagando menos, lançando a diferença como desconto.
   *
   * Sem isto, pagar menos é sempre pagamento parcial — e essas são duas coisas diferentes:
   * numa o título continua devendo o resto, na outra ele acabou. Só quem deu a baixa sabe
   * qual das duas foi, e por isso é uma escolha, não uma dedução do valor digitado.
   */
  quitar: z.boolean().default(false),
  observacao: textoLimpo(z.string().max(200)).optional(),
  /** Por onde o dinheiro passou. Ausente mantém a baixa possível sem conta cadastrada. */
  contaId: z.string().uuid().optional(),
});

export const pagamentoSchema = z.object({
  id: z.string().uuid(),
  valor: z.string(),
  pagoEm: z.date(),
  observacao: z.string().nullable(),
  /**
   * Falso enquanto aguarda a palavra de quem recebe.
   *
   * Numa dívida entre duas pessoas, quem deve declara que pagou e quem recebe confirma que
   * o dinheiro chegou. Até lá o pagamento aparece para os dois lados e **não** abate nada —
   * `valorLiquidado` e `restante` ignoram o que não está confirmado.
   */
  confirmado: z.boolean(),
  /**
   * Se você pode remover este pagamento. Quem recebe (ou quem está no título pela própria
   * ficha, quando não há confirmação em jogo) remove qualquer um; quem deve e declarou o
   * pagamento, inclusive de fora da casa, remove só a própria declaração ainda pendente —
   * depois de confirmada, só quem recebe estorna.
   */
  podeRemover: z.boolean().default(false),
});

export const lancamentoSchema = z.object({
  id: z.string().uuid(),
  direcao: direcaoSchema,
  descricao: z.string(),
  valor: z.string(),
  valorLiquidado: z.string(),
  /**
   * Quanto do título ainda é **estimativa**, para as obrigações de fatura de cartão.
   *
   * Nulo quando não há — o caso da esmagadora maioria das linhas. É a assinatura recorrente
   * projetada naquela fatura; a parcela de parcelamento não conta, porque já foi contratada.
   */
  valorPrevisto: z.string().nullable().default(null),
  /**
   * Se o `valorPrevisto` já está **dentro** de `valor`.
   *
   * Enquanto o extrato daquela fatura não chega, a estimativa é a melhor informação que
   * existe sobre o mês e entra no título. Chegado o extrato, ela sai: a projeção que ele não
   * trouxe deixou de ser dívida, e mantê-la fazia a fatura nunca quitar, presa em `PARTIAL`
   * pela diferença.
   *
   * A tela precisa saber de qual dos dois casos se trata. Exibir "+ X previsto" embaixo de um
   * valor que já a inclui faz a linha ser lida como o dobro do que é.
   */
  previstoNoValor: z.boolean().default(false),
  /**
   * Quanto deste título é **de terceiros**, para as obrigações de fatura de cartão.
   *
   * A fatura é uma dívida sua inteira com o banco, e continua sendo: é por ela que você dá
   * baixa quando paga. Mas parte dela foi repassada, e essa parte volta como "a receber" de
   * outra pessoa — contar as duas coisas na mesma leitura infla o mês.
   *
   * Fica **fora** de `valor` de propósito. Quem quiser a leitura "só meu" subtrai; quem
   * precisa pagar o banco usa `valor`, que é o número da fatura. Nulo quando não há rateio
   * nenhum, que é o caso da maioria.
   */
  valorDeTerceiros: z.string().nullable().default(null),
  /**
   * Quanto da fatura é de cada um, **você inclusive**.
   *
   * Vem pronta do servidor e já ordenada do maior para o menor. A tela de contas não tem a
   * fatura aberta para somar as cotas por conta própria, e recalcular ali abriria a porta
   * para a lista somar de um jeito e o fechamento de outro — que é exatamente o erro que a
   * conferência por pessoa já cometeu uma vez.
   *
   * A sua linha sai de `valor` menos as cotas, e por isso pode ser **negativa**: um mês em
   * que os estornos passam das suas compras é dinheiro voltando, e arredondar para zero
   * esconderia isso.
   */
  partesDaFatura: z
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
  restante: z.string(),
  vencimento: z.date(),
  dataDaBaixa: z.date().nullable(),
  status: z.enum(['OPEN', 'PARTIAL', 'SETTLED', 'CANCELLED']),
  formaDePagamento: formaDePagamentoSchema,
  origem: z.enum(['INVOICE', 'CARD_ENTRY', 'GROUP_EXPENSE', 'RECURRENCE', 'MANUAL']),
  contraparte: z.string().nullable(),
  /**
   * A **pessoa** do outro lado, quando existe uma cadastrada.
   *
   * Separado de `contraparte`, que também carrega o rótulo de texto livre ("Empresa X"). Sem
   * essa distinção não há como saber se cobrar aquele valor depende de conversar com alguém:
   * um salário tem contraparte escrita e participante nenhum.
   */
  contraparteId: z.string().uuid().nullable(),
  /** Verdadeiro só para o que foi lançado à mão: o resto se edita na origem. */
  editavel: z.boolean(),
  /**
   * Se este título pode ser **apagado** daqui.
   *
   * Não é o mesmo que `editavel`, e a diferença é a fatura de cartão. Ela nunca se edita
   * nesta tela — o valor vem das linhas do extrato —, mas uma fatura feita **só de
   * projeções** é planejamento, não dívida: nenhum extrato a confirmou, e sem uma saída aqui
   * ela ficava para sempre na lista, marcada como atrasada, sem nada que a resolvesse.
   *
   * Apagá-la remove as projeções daquele mês e a própria fatura. A recorrência continua
   * viva: o mês seguinte volta a ser projetado.
   */
  removivel: z.boolean().default(false),
  /**
   * Verdadeiro quando você só **vê** este título: chegou a ele pela liberação de visão de
   * outro membro, ou ele é de uma casa da qual você não participa. Visão é só visão — editar,
   * excluir, adiar, dar baixa e confirmar pagamento ficam com quem está no lançamento pela
   * própria ficha nesta casa. Pedir alteração continua possível para o colaborador.
   */
  somenteLeitura: z.boolean().default(false),
  /**
   * Se dá para **declarar** um pagamento. Igual a `!somenteLeitura`, com uma exceção: quem
   * deve, vendo de fora da casa (a dívida que o amigo lançou na casa dele), declara que pagou
   * e o pagamento fica pendente até quem recebe confirmar.
   */
  podeDeclararPagamento: z.boolean().default(true),
  /**
   * Se dá para pedir alteração: há, na casa ativa, outro membro com papel de editar que está
   * no lançamento pela própria ficha — é ele quem decide. Sem ninguém assim (a dívida
   * lançada na casa de outra pessoa, ou um lançamento só seu), o pedido seria recusado.
   */
  podePedirAlteracao: z.boolean().default(false),
  /**
   * A compra repassada a você no cartão de outro membro aceita o "Não fui eu": o titular está
   * na casa para decidir e ainda não houve pagamento dela.
   */
  podeContestar: z.boolean().default(false),
  /** Vencido e ainda sem baixa. */
  atrasado: z.boolean(),
  /** O histórico de pagamentos do título, do mais antigo ao mais recente. */
  pagamentos: z.array(pagamentoSchema),
  /** Verdadeiro quando é você quem recebe — e portanto quem confirma os pagamentos. */
  podeConfirmarPagamentos: z.boolean(),
  categoriaId: z.string().uuid().nullable(),
  categoria: z.string().nullable(),
  categoriaCor: z.string().nullable(),
  observacao: z.string().nullable(),
  /** De que mês o título veio, quando foi adiado, e quantas vezes já foi. */
  adiadoDe: z.string().nullable(),
  vezesAdiado: z.number().int(),
  /**
   * Quando o valor foi lançado — a data da compra, do rateio ou do cadastro à mão.
   *
   * Não é o vencimento, e é por isso que existe: uma compra de 3 de agosto no cartão vence
   * em 6 de setembro, e quem confere um acerto precisa das duas datas. Só o vencimento não
   * responde "que gasto foi esse", que é o que se pergunta ao ver o papel.
   */
  dataDoLancamento: z.date(),
  /** O cartão em que a compra caiu, quando o lançamento vem de fatura. */
  cartaoId: z.string().uuid().nullable(),
  cartao: z.string().nullable(),
  cartaoCor: z.string().nullable(),
  /**
   * A fatura em que ela entrou, em YYYY-MM.
   *
   * O cartão sozinho não localiza a compra: um fechamento junta o que está em aberto de
   * vários meses, e conferir contra o extrato exige saber **qual** fatura abrir.
   */
  mesDaFatura: z.string().nullable(),
  /**
   * O apelido que o dono do cartão deu ao fornecedor da compra.
   *
   * Vai ao lado da `descricao`, e não no lugar dela: a descrição é a do banco, que aparece no
   * extrato, e quem confere um acerto contra a fatura precisa dela. A tela mostra o apelido em
   * destaque e a descrição embaixo.
   */
  apelido: z.string().nullable(),
  /**
   * Compra repassada a você no cartão de **outro membro da casa**.
   *
   * A tela junta essas linhas numa só por cartão e fatura — "sua parte no cartão de Fulano" —
   * e abre o detalhe ao tocar. Quem recebeu a visão total do titular vê como antes.
   */
  resumoDoCartao: z.boolean().default(false),
  /**
   * O titular não liberou o vencimento para você: `vencimento` vem no **dia 1º** do mês em que
   * vence, só para a conta cair no mês certo, e a tela mostra o mês e não o dia.
   */
  vencimentoOculto: z.boolean().default(false),
});

/**
 * Adia um título para o mês seguinte.
 *
 * Move o vencimento em vez de criar outro título: o combinado com o credor mudou a data, e
 * não gerou uma dívida nova. Dois títulos fariam o valor aparecer duas vezes em relatório
 * de período longo.
 */
export const adiarLancamentoSchema = z.object({
  /**
   * Para qual mês. Ausente é o mês seguinte ao vencimento atual, que é o caso comum.
   *
   * O dia é preservado: uma conta do dia 10 adiada segue vencendo dia 10. Mês curto usa o
   * último dia disponível, a mesma regra da recorrência.
   */
  para: mesDeReferenciaSchema.optional(),
  /** Por que foi adiado. Vira observação do título, somada à que já existia. */
  motivo: textoLimpo(z.string().max(200)).optional(),
});

export type Pagamento = z.infer<typeof pagamentoSchema>;

export const origemSchema = z.enum([
  'INVOICE',
  'CARD_ENTRY',
  'GROUP_EXPENSE',
  'RECURRENCE',
  'MANUAL',
]);

export const filtroDeLancamentosSchema = z.object({
  direcao: direcaoSchema,
  /** Mês do vencimento. Ausente traz tudo em aberto. */
  mes: mesDeReferenciaSchema.optional(),
  situacao: z.enum(['ABERTAS', 'BAIXADAS', 'TODAS']).default('ABERTAS'),
  /**
   * De onde o lançamento veio: fatura, rateio, recorrência, à mão.
   *
   * Existe para o dashboard poder abrir a lista **do número que a pessoa tocou**. Sem ele,
   * "faturas de cartão R$ 2.060,00" levaria à lista inteira de R$ 4.190,00, e o total da
   * tela de destino não bateria com o do card — que é exatamente o que faz alguém deixar
   * de confiar no sistema.
   */
  origem: origemSchema.optional(),
  /**
   * Mesma ideia, pelo outro recorte: o bloco de dinheiro e vale do dashboard.
   *
   * Aceita um valor ou vários. Numa querystring, `?formaDePagamento=CASH` chega como
   * string e `?formaDePagamento=CASH&formaDePagamento=MEAL_VOUCHER` como lista — exigir
   * sempre a lista faria o link de um filtro só ser recusado.
   */
  formaDePagamento: z
    .union([formaDePagamentoSchema, z.array(formaDePagamentoSchema)])
    .optional()
    .transform((valor) => (valor === undefined ? undefined : [valor].flat())),
  /**
   * Traz junto o que venceu em meses anteriores e segue sem baixa.
   *
   * Opt-in, e não o padrão, porque o orçamento **precisa** do recorte estrito: o mês é
   * delimitado pelo vencimento, e uma conta de agosto entrando no previsto de setembro faria
   * o mesmo valor ser cobrado duas vezes na soma do ano.
   *
   * A tela de contas é outro caso: ali a pergunta é "o que eu tenho para resolver", e uma
   * dívida esquecida em agosto só reapareceria se alguém voltasse o mês à mão.
   *
   * Vem como texto porque é querystring — `z.boolean()` recusaria `?incluirAtrasados=true`.
   */
  incluirAtrasados: z
    .enum(['true', 'false'])
    .default('false')
    .transform((valor) => valor === 'true'),
});

// ---------------------------------------------------------------------------
// Recorrência
// ---------------------------------------------------------------------------

export const criarRecorrenciaSchema = z.object({
  direcao: direcaoSchema,
  descricao: textoLimpo(
    z.string().min(2, 'Descreva a recorrência').max(120, 'Use até 120 caracteres'),
  ),
  valor: valorSchema,
  diaDoVencimento: z.coerce.number().int().min(1).max(31),
  formaDePagamento: formaDePagamentoSchema,
  contraparte: textoLimpo(z.string().max(80)).optional(),
  inicioEm: mesDeReferenciaSchema,
  fimEm: mesDeReferenciaSchema.optional(),
  /** Herdada por toda parcela gerada. */
  categoriaId: z.string().uuid().optional(),
  /**
   * O cartão em que a assinatura é cobrada.
   *
   * Com cartão, a parcela do mês nasce como linha **projetada** da fatura daquele cartão: a
   * assinatura entra no previsto do mês sem esperar o extrato, e a linha real substitui a
   * projeção quando ele chega. Sem cartão, é o título avulso de sempre — o aluguel.
   */
  cartaoId: z.string().uuid().optional(),
});

export const atualizarRecorrenciaSchema = criarRecorrenciaSchema
  .omit({ direcao: true, inicioEm: true, cartaoId: true })
  .partial()
  .extend({
    ativa: z.boolean().optional(),
    /** `null` desliga a assinatura do cartão e a volta a título avulso. */
    cartaoId: z.string().uuid().nullable().optional(),
  })
  .refine((dados) => Object.keys(dados).length > 0, 'Informe ao menos um campo');

export const recorrenciaSchema = z.object({
  id: z.string().uuid(),
  direcao: direcaoSchema,
  descricao: z.string(),
  valor: z.string(),
  diaDoVencimento: z.number(),
  formaDePagamento: formaDePagamentoSchema,
  contraparte: z.string().nullable(),
  inicioEm: z.string(),
  fimEm: z.string().nullable(),
  ativa: z.boolean(),
  categoriaId: z.string().uuid().nullable(),
  categoria: z.string().nullable(),
  /** O cartão da assinatura, quando ela é cobrada em fatura. */
  cartaoId: z.string().uuid().nullable(),
  cartao: z.string().nullable(),
  /** Quantas parcelas já foram geradas. Encerrar apaga só as futuras sem baixa. */
  parcelasGeradas: z.number().int(),
  /** O mês da próxima parcela, quando a recorrência segue vigente. */
  proximoVencimento: z.date().nullable(),
});

// ---------------------------------------------------------------------------
// Orçamento do mês
// ---------------------------------------------------------------------------

export const blocoDoOrcamentoSchema = z.object({
  /** Tudo que vence no mês, com baixa ou sem. */
  previsto: z.string(),
  /** Só o que já teve baixa. */
  realizado: z.string(),
  /** O que falta acontecer. */
  emAberto: z.string(),
  itens: z.array(lancamentoSchema),
});

export const orcamentoSchema = z.object({
  mes: z.string(),
  entradas: blocoDoOrcamentoSchema,
  saidas: blocoDoOrcamentoSchema,
  /** Entradas − saídas, considerando tudo que vence no mês. */
  saldoPrevisto: z.string(),
  /** Entradas − saídas do que já se moveu. É o caixa do mês. */
  saldoRealizado: z.string(),
  /** Quantos lançamentos venceram e seguem sem baixa. */
  atrasados: z.number(),
});

export type Direcao = z.infer<typeof direcaoSchema>;
export type CriarLancamento = z.infer<typeof criarLancamentoSchema>;
export type AtualizarLancamento = z.infer<typeof atualizarLancamentoSchema>;
export type DarBaixa = z.infer<typeof darBaixaSchema>;
export type AdiarLancamento = z.infer<typeof adiarLancamentoSchema>;
export type Lancamento = z.infer<typeof lancamentoSchema>;
export type CriarRecorrencia = z.infer<typeof criarRecorrenciaSchema>;
export type AtualizarRecorrencia = z.infer<typeof atualizarRecorrenciaSchema>;
export type Recorrencia = z.infer<typeof recorrenciaSchema>;
export type Orcamento = z.infer<typeof orcamentoSchema>;

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

/**
 * Uma linha de bloco do dashboard.
 *
 * Tem só o necessário para a leitura — rótulo e valor —, e não o lançamento inteiro. O
 * dashboard mostra quatro linhas por bloco; carregar o objeto completo de cada uma faria a
 * primeira tela do app pagar por dados que ela não desenha.
 */
export const linhaDoDashboardSchema = z.object({
  id: z.string().nullable(),
  rotulo: z.string(),
  valor: z.string(),
  atrasado: z.boolean().optional(),
  cor: z.string().nullable().optional(),
});

export const blocoDoDashboardSchema = z.object({
  chave: z.string(),
  titulo: z.string(),
  total: z.string(),
  quantidade: z.number(),
  /** O valor de `?filtro=` que abre a lista deste bloco. */
  filtro: z.string(),
  linhas: z.array(linhaDoDashboardSchema),
  /**
   * Quanto do bloco já se moveu e quanto ainda é só previsão.
   *
   * As duas colunas existem por causa da assinatura projetada no cartão: ela entra no
   * previsto do mês antes de o extrato chegar, e mostrar só um número faria a pessoa ler
   * como cobrança confirmada o que ainda é estimativa.
   */
  realizado: z.string(),
  previsto: z.string(),
});

const saldoDoDashboardSchema = z.object({
  entradas: z.string(),
  saidas: z.string(),
  saldo: z.string(),
});

const grupoDeLinhasSchema = z.object({
  total: z.string(),
  linhas: z.array(linhaDoDashboardSchema),
});

const grupoContadoSchema = grupoDeLinhasSchema.extend({ quantidade: z.number() });

export const dashboardSchema = z.object({
  mes: z.string(),
  /** O que de fato entrou e saiu no mês. */
  saldoRealizado: saldoDoDashboardSchema,
  /**
   * O que entra e sai se tudo que vence no mês acontecer, **contando só o que o cartão já
   * confirmou**.
   *
   * A assinatura ainda não cobrada fica de fora. É o número para quem quer saber com o que
   * pode contar sem apostar em nada.
   */
  saldoPrevisto: saldoDoDashboardSchema,
  /**
   * O mesmo, **somando as assinaturas projetadas** nas faturas do mês.
   *
   * É o pior caso realista: se tudo que está projetado for mesmo cobrado. Os dois convivem
   * porque respondem perguntas diferentes, e um número só obrigava a escolher qual delas o
   * app responde — a estimativa somada em silêncio vira cobrança confirmada aos olhos de
   * quem lê, e separada demais some.
   */
  saldoPrevistoComEstimativas: saldoDoDashboardSchema,
  /**
   * O mês descontando o que **não é seu**.
   *
   * Nas saídas, a fatura entra pelo valor menos as cotas repassadas: o resto das contas já é
   * seu e continua inteiro. Nas entradas, sai tudo que tem uma pessoa do outro lado — o
   * repasse de cartão e o acerto de rolê não são dinheiro novo entrando, são dinheiro seu
   * voltando.
   *
   * A base é a mesma de `saldoPrevisto` (sem as assinaturas projetadas). Somá-las aqui faria
   * dois cartões variarem em dois eixos ao mesmo tempo, e nenhuma comparação entre eles
   * diria coisa alguma.
   */
  saldoSoMeu: saldoDoDashboardSchema,
  atrasados: z.number(),
  aPagar: z.object({ total: z.string(), blocos: z.array(blocoDoDashboardSchema) }),
  /**
   * O outro lado do mês, com o total no título e dois blocos dentro.
   *
   * Separar por participante e sem participante é a divisão que importa aqui: cobrar de
   * alguém depende de conversar com essa pessoa, e um salário a receber não depende de
   * nada. Somá-los num número só esconderia qual parte do mês está na mão de terceiros.
   */
  aReceber: z.object({ total: z.string(), blocos: z.array(blocoDoDashboardSchema) }),
  categorias: z.object({ despesas: grupoDeLinhasSchema, entradas: grupoDeLinhasSchema }),
  participantes: z.object({ aReceber: grupoContadoSchema, aPagar: grupoContadoSchema }),
});

/**
 * Qual dos quatro saldos da home se está detalhando.
 *
 * Cada um soma coisas diferentes da mesma lista do mês, e por isso a contribuição de uma
 * linha muda conforme a leitura: a fatura de R$ 4.000 com R$ 2.800 repassados soma R$ 4.000
 * em `PREVISTO` e R$ 1.200 em `SO_MEU`.
 */
export const leituraDoSaldoSchema = z.enum(['REALIZADO', 'SO_MEU', 'PREVISTO', 'COM_ESTIMATIVAS']);

const linhaBaseDoSaldoSchema = z.object({
  id: z.string().uuid(),
  descricao: z.string(),
  /** **A contribuição desta linha nesta leitura**, e não o valor cheio do título. */
  valor: z.string(),
  /**
   * O valor cheio do título, quando ele difere da contribuição.
   *
   * Nulo quando são o mesmo número, que é o caso da maioria. Quando difere, a tela mostra os
   * dois: sem o cheio, uma fatura de R$ 4.000 aparecendo como R$ 1.200 parece erro.
   */
  valorCheio: z.string().nullable(),
  vencimento: z.date(),
  origem: origemSchema,
  contraparte: z.string().nullable(),
  categoria: z.string().nullable(),
  categoriaCor: z.string().nullable(),
  cartao: z.string().nullable(),
  cartaoCor: z.string().nullable(),
});

const linhaDoSaldoSchema = linhaBaseDoSaldoSchema.extend({
  /**
   * Os lançamentos que esta linha reúne, quando ela é um total.
   *
   * O repasse de cada compra do cartão não é um a receber solto: as compras de uma pessoa
   * compõem **um** total dela, e é ele que entra no saldo. A tela mostra a linha do total e,
   * ao abrir, cada lançamento que o compõe.
   */
  itens: z.array(linhaBaseDoSaldoSchema).optional(),
});

/**
 * De onde sai o número de um card de saldo.
 *
 * Os totais daqui **têm** de ser os mesmos do card. Eles saem da mesma função que soma o
 * card (`contribuicaoDe`), e não de uma segunda conta na tela de detalhe — duas contas para
 * o mesmo número divergem no primeiro ajuste que alguém fizer só de um lado.
 */
export const detalheDoSaldoSchema = z.object({
  mes: z.string(),
  leitura: leituraDoSaldoSchema,
  entradas: z.array(linhaDoSaldoSchema),
  saidas: z.array(linhaDoSaldoSchema),
  totalDeEntradas: z.string(),
  totalDeSaidas: z.string(),
  saldo: z.string(),
});

export type LeituraDoSaldo = z.infer<typeof leituraDoSaldoSchema>;
export type DetalheDoSaldo = z.infer<typeof detalheDoSaldoSchema>;
export type LinhaDoSaldo = z.infer<typeof linhaDoSaldoSchema>;

export type LinhaDoDashboard = z.infer<typeof linhaDoDashboardSchema>;
export type BlocoDoDashboard = z.infer<typeof blocoDoDashboardSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;
