import { z } from 'zod';
import { MENSAGEM_DE_VALOR_MAXIMO, valorCabeNoBanco } from '../dinheiro.js';
import { dataSchema, mesNoIntervalo, nomeLimpo, textoLimpo } from '../texto.js';
import { formaDePagamentoSchema } from './cartao.js';

export const criarGrupoSchema = z.object({
  nome: nomeLimpo(
    z.string().min(2, 'Informe o nome do grupo').max(80, 'Use até 80 caracteres'),
    'Informe o nome do grupo',
  ),
});

export const grupoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  quantidadeDeMembros: z.number(),
});

export const adicionarMembroSchema = z.object({
  pessoaId: z.string().uuid(),
});

export const membroSchema = z.object({
  pessoaId: z.string().uuid(),
  nome: z.string(),
  usuarioId: z.string().uuid().nullable(),
});

export const criarEventoSchema = z.object({
  nome: nomeLimpo(
    z.string().min(2, 'Informe o nome do rolê').max(80, 'Use até 80 caracteres'),
    'Informe o nome do rolê',
  ),
  data: dataSchema,
});

export const eventoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  data: z.date(),
  total: z.string(),
});

/** Valor monetário como texto, para não passar por ponto flutuante em momento nenhum. */
const valorSchema = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Valor inválido')
  .refine((valor) => Number(valor) > 0, 'O valor precisa ser maior que zero')
  .refine(valorCabeNoBanco, MENSAGEM_DE_VALOR_MAXIMO);

export const criarDespesaSchema = z
  .object({
    descricao: textoLimpo(
      z.string().min(2, 'Descreva a despesa').max(120, 'Use até 120 caracteres'),
    ),
    valor: valorSchema,
    formaDePagamento: formaDePagamentoSchema,
    /** Quem pagou pelos demais. */
    pagantePessoaId: z.string().uuid(),
    /**
     * Entre quem dividir. Vazio significa dividir entre todos os membros do grupo —
     * o caso mais comum, e digitar a lista inteira toda vez seria atrito à toa.
     */
    participantes: z.array(z.string().uuid()).default([]),
    /**
     * Cotas explícitas, quando a divisão não é igual. As chaves são ids de pessoa e os
     * valores, o quanto cabe a cada uma. A soma precisa bater com o valor da despesa.
     */
    cotas: z.record(z.string().uuid(), valorSchema).optional(),
  })
  .refine(
    (dados) => !dados.cotas || Object.keys(dados.cotas).length > 0,
    'Informe ao menos uma cota',
  );

export const despesaSchema = z.object({
  id: z.string().uuid(),
  descricao: z.string(),
  valor: z.string(),
  formaDePagamento: formaDePagamentoSchema,
  pagantePessoaId: z.string().uuid(),
  pagante: z.string(),
  cotas: z.array(z.object({ pessoaId: z.string().uuid(), nome: z.string(), valor: z.string() })),
});

export const periodoSchema = mesNoIntervalo('Período inválido (use AAAA-MM)');

export const fecharPeriodoSchema = z.object({ periodo: periodoSchema });

export const saldoDoParticipanteSchema = z.object({
  pessoaId: z.string().uuid(),
  nome: z.string(),
  pagou: z.string(),
  deveria: z.string(),
  /** Positivo = tem a receber. Negativo = deve. */
  saldo: z.string(),
});

export const transferenciaSchema = z.object({
  dePessoaId: z.string().uuid(),
  de: z.string(),
  paraPessoaId: z.string().uuid(),
  para: z.string(),
  valor: z.string(),
});

const planoDoFechamentoSchema = z.object({
  periodo: z.string(),
  totalDoPeriodo: z.string(),
  saldos: z.array(saldoDoParticipanteSchema),
  transferencias: z.array(transferenciaSchema),
});

/**
 * Cada um quita o que é seu: fechar quita só as obrigações de quem fecha (e as entre amigos
 * sem conta das despesas que ele lançou). A prévia diz quantas são, e quantas estão abertas
 * no período ao todo.
 */
export const previaDoFechamentoSchema = planoDoFechamentoSchema.extend({
  obrigacoesSuas: z.number().int(),
  obrigacoesEmAberto: z.number().int(),
});

export const fechamentoSchema = planoDoFechamentoSchema.extend({
  id: z.string().uuid(),
  /** Preenchido só quando o período fechou por inteiro (`fechado`). */
  fechadoEm: z.date().nullable(),
  /** Verdadeiro quando não sobrou obrigação aberta no período; falso, se faltam outros membros. */
  fechado: z.boolean(),
  /** Quantas obrigações este fechamento quitou (como pagamento de acerto, estornável). */
  obrigacoesQuitadas: z.number().int(),
  /** Quantas continuam abertas no período, à espera de quem está nelas. */
  obrigacoesEmAberto: z.number().int(),
});

export type CriarGrupo = z.infer<typeof criarGrupoSchema>;
export type Grupo = z.infer<typeof grupoSchema>;
export type Membro = z.infer<typeof membroSchema>;
export type Evento = z.infer<typeof eventoSchema>;
export type CriarEvento = z.infer<typeof criarEventoSchema>;
export type CriarDespesa = z.infer<typeof criarDespesaSchema>;
export type Despesa = z.infer<typeof despesaSchema>;
export type PreviaDoFechamento = z.infer<typeof previaDoFechamentoSchema>;
export type Fechamento = z.infer<typeof fechamentoSchema>;
