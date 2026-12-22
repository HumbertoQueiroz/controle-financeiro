import type { Prisma, PrismaClient } from '@prisma/client';
import { atualizarLancamentoSchema, type CriarSolicitacao } from '@controle/shared';
import {
  fichasQueDecidemPedidos,
  fichasVisiveis,
  papelAlcanca,
  type Contexto,
} from '../../lib/contexto.js';
import { ErroDeAcesso, ErroDeConflito, ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { atualizar as atualizarLancamento } from '../entries/entries.service.js';

/**
 * Solicitações de alteração: o caminho de quem vê um lançamento errado e não pode editá-lo.
 *
 * O caso que motivou: "não fui eu, foi fulano". O colaborador aponta o erro e propõe a
 * correção; quem está no lançamento pela própria ficha decide. Aprovar aplica a proposta
 * pela **mesma** edição de lançamento — com a validação e a regra de saldo dela —, e não por
 * um atalho que escreveria direto no banco e poderia deixar o título incoerente.
 */

const CAMPOS = {
  id: true,
  obligationId: true,
  message: true,
  changes: true,
  status: true,
  requestedById: true,
  decisionNote: true,
  createdAt: true,
  decidedAt: true,
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
  obligation: { select: { description: true, debtorId: true, creditorId: true } },
} as const;

type SolicitacaoDoBanco = Prisma.ChangeRequestGetPayload<{ select: typeof CAMPOS }>;

/**
 * Quem decide: quem está no lançamento pela própria ficha nesta casa, com papel de editar.
 * Aprovar aplica a alteração, e visão é só visão — quem só vê o lançamento pela liberação de
 * outro membro não o edita, nem sendo dono da casa, e por isso também não decide. Ninguém
 * aprova o próprio pedido, que seria editar sem ter o papel para isso.
 */
function podeDecidir(
  ctx: Contexto,
  solicitacao: {
    requestedById: string;
    obligation: { debtorId: string | null; creditorId: string | null };
  },
  visiveis: Set<string>,
  minhaFicha: string | null,
): boolean {
  if (solicitacao.requestedById === ctx.userId) return false;
  if (!papelAlcanca(ctx.papel, 'EDITOR')) return false;

  const { debtorId, creditorId } = solicitacao.obligation;
  const visivel = Boolean(
    (debtorId && visiveis.has(debtorId)) || (creditorId && visiveis.has(creditorId)),
  );

  if (!visivel) return false;

  return minhaFicha !== null && (debtorId === minhaFicha || creditorId === minhaFicha);
}

function paraSaida(
  solicitacao: SolicitacaoDoBanco,
  ctx: Contexto,
  visiveis: Set<string>,
  minhaFicha: string | null,
) {
  return {
    id: solicitacao.id,
    lancamentoId: solicitacao.obligationId,
    lancamento: solicitacao.obligation.description,
    mensagem: solicitacao.message,
    alteracoes: solicitacao.changes as Record<string, unknown>,
    situacao: solicitacao.status,
    pedidaPor: solicitacao.requestedBy.name,
    possoDecidir:
      solicitacao.status === 'PENDING' && podeDecidir(ctx, solicitacao, visiveis, minhaFicha),
    minha: solicitacao.requestedById === ctx.userId,
    decididaPor: solicitacao.decidedBy?.name ?? null,
    observacao: solicitacao.decisionNote,
    criadaEm: solicitacao.createdAt,
    decididaEm: solicitacao.decidedAt,
  };
}

async function contextoDeVisao(prisma: PrismaClient, ctx: Contexto) {
  const [visiveis, ficha] = await Promise.all([
    fichasVisiveis(prisma, ctx),
    prisma.person.findUnique({
      where: { spaceId_userId: { spaceId: ctx.espacoId, userId: ctx.userId } },
      select: { id: true },
    }),
  ]);

  return { visiveis: new Set(visiveis), minhaFicha: ficha?.id ?? null };
}

export async function criar(prisma: PrismaClient, ctx: Contexto, dados: CriarSolicitacao) {
  const { visiveis } = await contextoDeVisao(prisma, ctx);
  const obrigacao = await prisma.obligation.findUnique({
    where: { id: dados.lancamentoId },
    select: { id: true, debtorId: true, creditorId: true },
  });

  // Inexistente e invisível respondem igual: distinguir revelaria que o lançamento existe.
  const visivel =
    obrigacao &&
    ((obrigacao.debtorId && visiveis.has(obrigacao.debtorId)) ||
      (obrigacao.creditorId && visiveis.has(obrigacao.creditorId)));

  if (!obrigacao || !visivel) {
    throw new ErroNaoEncontrado('Lançamento não encontrado');
  }

  // Só se pede o que alguém pode decidir: outro membro desta casa, com papel de editar, que
  // está no lançamento pela própria ficha (`podeDecidir`). Sem ele — a dívida lançada na
  // casa de outra pessoa, vista de fora, ou o lançamento só seu —, o pedido ficaria pendente
  // para sempre e ainda travaria o seguinte.
  const decisoras = await fichasQueDecidemPedidos(prisma, ctx);
  const temQuemDecida =
    (obrigacao.debtorId !== null && decisoras.has(obrigacao.debtorId)) ||
    (obrigacao.creditorId !== null && decisoras.has(obrigacao.creditorId));

  if (!temQuemDecida) {
    throw new ErroDeRegra(
      'Ninguém desta casa que está neste lançamento pode decidir o pedido. Combine a correção diretamente com quem o lançou.',
    );
  }

  const criada = await prisma.$transaction(async (tx) => {
    // Trava o lançamento: dois envios simultâneos passariam juntos pela checagem abaixo e
    // criariam dois pedidos abertos iguais.
    await tx.$queryRaw`SELECT id FROM "Obligation" WHERE id = ${obrigacao.id} FOR UPDATE`;

    const pendente = await tx.changeRequest.findFirst({
      where: { obligationId: obrigacao.id, requestedById: ctx.userId, status: 'PENDING' },
      select: { id: true },
    });

    if (pendente) {
      throw new ErroDeConflito('Você já tem um pedido aberto para este lançamento');
    }

    return tx.changeRequest.create({
      data: {
        spaceId: ctx.espacoId,
        obligationId: obrigacao.id,
        requestedById: ctx.userId,
        message: dados.mensagem,
        changes: dados.alteracoes as Prisma.InputJsonValue,
      },
      select: CAMPOS,
    });
  });

  return paraSaida(criada, ctx, new Set(visiveis), null);
}

/**
 * As solicitações que interessam a quem pede: as que ele fez e as que ele pode decidir.
 * As demais existem, mas são de lançamentos que ele não vê.
 */
export async function listar(prisma: PrismaClient, ctx: Contexto, apenasPendentes: boolean) {
  const { visiveis, minhaFicha } = await contextoDeVisao(prisma, ctx);
  const todas = await prisma.changeRequest.findMany({
    where: { spaceId: ctx.espacoId, ...(apenasPendentes ? { status: 'PENDING' } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: CAMPOS,
  });

  return todas
    .filter(
      (item) => item.requestedById === ctx.userId || podeDecidir(ctx, item, visiveis, minhaFicha),
    )
    .map((item) => paraSaida(item, ctx, visiveis, minhaFicha));
}

export async function contarPendentes(prisma: PrismaClient, ctx: Contexto) {
  const lista = await listar(prisma, ctx, true);

  return { pendentes: lista.filter((item) => item.possoDecidir).length };
}

async function carregarParaDecidir(prisma: PrismaClient, ctx: Contexto, id: string) {
  const solicitacao = await prisma.changeRequest.findFirst({
    where: { id, spaceId: ctx.espacoId },
    select: CAMPOS,
  });

  if (!solicitacao) {
    throw new ErroNaoEncontrado('Solicitação não encontrada');
  }

  if (solicitacao.status !== 'PENDING') {
    throw new ErroDeConflito('Esta solicitação já foi decidida');
  }

  const { visiveis, minhaFicha } = await contextoDeVisao(prisma, ctx);

  if (!podeDecidir(ctx, solicitacao, visiveis, minhaFicha)) {
    throw new ErroDeAcesso('Só quem está no lançamento decide');
  }

  return { solicitacao, visiveis, minhaFicha };
}

/**
 * Grava a decisão só se o pedido ainda estiver aberto. A checagem de `carregarParaDecidir`
 * sozinha não basta: aprovar e recusar ao mesmo tempo passariam os dois por ela, e o
 * segundo a gravar sobrescreveria o primeiro. O `updateMany` condicionado ao status é
 * atômico no banco — só um dos dois encontra o pedido pendente.
 */
async function marcarDecidida(
  prisma: PrismaClient,
  ctx: Contexto,
  id: string,
  status: 'APPROVED' | 'REJECTED',
  observacao: string | undefined,
) {
  const { count } = await prisma.changeRequest.updateMany({
    where: { id, status: 'PENDING' },
    data: {
      status,
      decidedById: ctx.userId,
      decidedAt: new Date(),
      decisionNote: observacao ?? null,
    },
  });

  if (count === 0) {
    throw new ErroDeConflito('Esta solicitação já foi decidida');
  }
}

export async function aprovar(
  prisma: PrismaClient,
  ctx: Contexto,
  id: string,
  observacao: string | undefined,
) {
  const { solicitacao, visiveis, minhaFicha } = await carregarParaDecidir(prisma, ctx, id);

  // A proposta passa pela validação de novo: o schema pode ter mudado desde o pedido, e
  // JSON vindo do banco não é prova de nada.
  const alteracoes = atualizarLancamentoSchema.parse(solicitacao.changes);

  await marcarDecidida(prisma, ctx, id, 'APPROVED', observacao);

  try {
    // A edição roda como quem aprova — é a visão e o papel dele que a autorizam.
    await atualizarLancamento(prisma, solicitacao.obligationId, ctx, alteracoes);
  } catch (erro) {
    // A edição recusou a proposta: o pedido volta a esperar, como se ninguém o tivesse
    // decidido, em vez de ficar aprovado sem ter sido aplicado.
    await prisma.changeRequest.updateMany({
      where: { id, status: 'APPROVED', decidedById: ctx.userId },
      data: { status: 'PENDING', decidedById: null, decidedAt: null, decisionNote: null },
    });
    throw erro;
  }

  const decidida = await prisma.changeRequest.findUniqueOrThrow({ where: { id }, select: CAMPOS });

  return paraSaida(decidida, ctx, visiveis, minhaFicha);
}

export async function recusar(
  prisma: PrismaClient,
  ctx: Contexto,
  id: string,
  observacao: string | undefined,
) {
  const { visiveis, minhaFicha } = await carregarParaDecidir(prisma, ctx, id);

  await marcarDecidida(prisma, ctx, id, 'REJECTED', observacao);

  const decidida = await prisma.changeRequest.findUniqueOrThrow({ where: { id }, select: CAMPOS });

  return paraSaida(decidida, ctx, visiveis, minhaFicha);
}
