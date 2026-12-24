import { z } from 'zod';
import { nomeLimpo, textoLimpo } from '../texto.js';
import { emailSchema } from './auth.js';
import { telefoneSchema } from './pessoa.js';
import { atualizarLancamentoSchema } from './lancamento.js';

/**
 * Papel do membro no espaço — o que ele pode **fazer**. O que ele **vê** é a regra de
 * privacidade, que nenhum papel atravessa.
 */
export const papelNoEspacoSchema = z.enum(['OWNER', 'EDITOR', 'COLLABORATOR', 'VIEWER']);

export const ROTULO_DO_PAPEL: Record<z.infer<typeof papelNoEspacoSchema>, string> = {
  OWNER: 'Dono',
  EDITOR: 'Editor',
  COLLABORATOR: 'Colaborador',
  VIEWER: 'Leitor',
};

export const DESCRICAO_DO_PAPEL: Record<z.infer<typeof papelNoEspacoSchema>, string> = {
  OWNER: 'Faz tudo e gerencia membros, convites e o espaço.',
  EDITOR: 'Lança, edita, importa fatura, rateia e fecha contas.',
  COLLABORATOR: 'Vê e pede alteração; quem está no lançamento decide.',
  VIEWER: 'Só visualiza.',
};

/** Um espaço da lista do usuário: o seletor do topo e a tela de família leem isto. */
export const espacoResumoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  papel: papelNoEspacoSchema,
  padrao: z.boolean(),
  membros: z.number(),
});

export const criarEspacoSchema = z.object({
  nome: nomeLimpo(z.string().min(2, 'Informe o nome').max(60, 'Use até 60 caracteres')),
});

export const atualizarEspacoSchema = criarEspacoSchema;

export const definirEspacoPadraoSchema = z.object({ espacoId: z.string().uuid() });

export const membroDoEspacoSchema = z.object({
  usuarioId: z.string().uuid(),
  nome: z.string(),
  email: z.string(),
  papel: papelNoEspacoSchema,
  desde: z.date(),
  /** Se este membro é quem está pedindo. */
  eu: z.boolean(),
});

export const conviteDeEspacoSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  papel: papelNoEspacoSchema,
  pessoaId: z.string().uuid().nullable(),
  expiraEm: z.date(),
  criadoEm: z.date(),
});

/** A tela de família: quem está, com que papel, e quem foi convidado. */
export const familiaSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  meuPapel: papelNoEspacoSchema,
  membros: z.array(membroDoEspacoSchema),
  /** Só o dono vê os convites pendentes; os demais recebem a lista vazia. */
  convites: z.array(conviteDeEspacoSchema),
});

export const alterarPapelSchema = z.object({ papel: papelNoEspacoSchema });

export const convidarMembroSchema = z.object({
  email: emailSchema,
  papel: papelNoEspacoSchema,
  telefone: telefoneSchema.optional(),
  /** A pessoa já cadastrada no espaço que corresponde a quem está sendo convidado. */
  pessoaId: z.string().uuid().optional(),
});

export const conviteDeEspacoCriadoSchema = z.object({
  conviteId: z.string().uuid(),
  email: z.string(),
  papel: papelNoEspacoSchema,
  /** O link completo. Aparece **uma única vez**: o banco guarda só o hash do token. */
  urlDoConvite: z.string().url(),
  urlDoWhatsApp: z.string().url(),
  expiraEm: z.date(),
});

/** Dados públicos do convite para o espaço, mostrados antes do aceite. */
export const conviteDeEspacoPublicoSchema = z.object({
  espaco: z.string(),
  convidadoPor: z.string(),
  email: z.string(),
  papel: papelNoEspacoSchema,
  expiraEm: z.date(),
  jaTemConta: z.boolean(),
});

// ---------------------------------------------------------------------------
// Liberação de visão total
// ---------------------------------------------------------------------------

export const liberarVisaoSchema = z.object({ usuarioId: z.string().uuid() });

export const liberacoesDeVisaoSchema = z.object({
  /** Para quem eu liberei os meus lançamentos. */
  concedidas: z.array(z.object({ usuarioId: z.string().uuid(), nome: z.string() })),
  /** Quem liberou os lançamentos para mim. */
  recebidas: z.array(z.object({ usuarioId: z.string().uuid(), nome: z.string() })),
});

// ---------------------------------------------------------------------------
// Solicitações de alteração
// ---------------------------------------------------------------------------

export const situacaoDaSolicitacaoSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

/**
 * O pedido carrega a mesma proposta que a edição de lançamento aceita: aprovar aplica a
 * edição pelo mesmo caminho, com a mesma validação e a mesma regra de saldo.
 */
export const criarSolicitacaoSchema = z.object({
  lancamentoId: z.string().uuid(),
  mensagem: textoLimpo(z.string().min(3, 'Conte o que está errado').max(500)),
  alteracoes: atualizarLancamentoSchema,
});

/**
 * "Não fui eu": quem deve uma compra repassada no cartão de outro membro pede para tirá-la da
 * conta dele. O titular decide; aceitar devolve a compra para a fatura dele.
 */
export const contestarCompraSchema = z.object({
  lancamentoId: z.string().uuid(),
  mensagem: textoLimpo(z.string().max(500)).optional(),
});

export const decidirSolicitacaoSchema = z.object({
  observacao: textoLimpo(z.string().max(500)).optional(),
});

export const solicitacaoSchema = z.object({
  id: z.string().uuid(),
  lancamentoId: z.string().uuid(),
  lancamento: z.string(),
  mensagem: z.string(),
  alteracoes: z.record(z.string(), z.unknown()),
  /** Contestação de compra do cartão ("Não fui eu"), e não proposta de edição. */
  contestacao: z.boolean().default(false),
  situacao: situacaoDaSolicitacaoSchema,
  pedidaPor: z.string(),
  /** Se quem está pedindo a lista pode aprovar ou recusar esta solicitação. */
  possoDecidir: z.boolean(),
  /** Se foi eu quem pediu. */
  minha: z.boolean(),
  decididaPor: z.string().nullable(),
  observacao: z.string().nullable(),
  criadaEm: z.date(),
  decididaEm: z.date().nullable(),
});

export const contagemDeSolicitacoesSchema = z.object({ pendentes: z.number() });

export type PapelNoEspaco = z.infer<typeof papelNoEspacoSchema>;
export type EspacoResumo = z.infer<typeof espacoResumoSchema>;
export type CriarEspaco = z.infer<typeof criarEspacoSchema>;
export type MembroDoEspaco = z.infer<typeof membroDoEspacoSchema>;
export type ConviteDeEspaco = z.infer<typeof conviteDeEspacoSchema>;
export type Familia = z.infer<typeof familiaSchema>;
export type ConvidarMembro = z.infer<typeof convidarMembroSchema>;
export type ConviteDeEspacoCriado = z.infer<typeof conviteDeEspacoCriadoSchema>;
export type ConviteDeEspacoPublico = z.infer<typeof conviteDeEspacoPublicoSchema>;
export type LiberacoesDeVisao = z.infer<typeof liberacoesDeVisaoSchema>;
export type CriarSolicitacao = z.infer<typeof criarSolicitacaoSchema>;
export type ContestarCompra = z.infer<typeof contestarCompraSchema>;
export type Solicitacao = z.infer<typeof solicitacaoSchema>;
