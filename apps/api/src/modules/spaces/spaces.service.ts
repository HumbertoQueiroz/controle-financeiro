import type { MemberRole, Prisma, PrismaClient } from '@prisma/client';
import type { AceitarConvite, ConvidarMembro, CriarEspaco, PapelNoEspaco } from '@controle/shared';
import { corDaPaleta } from '@controle/shared';
import type { Contexto } from '../../lib/contexto.js';
import {
  calcularExpiracao,
  gerarToken,
  hashDoToken,
  urlDoConvite,
  urlDoWhatsApp,
} from '../../lib/convite.js';
import { normalizarEmail } from '../../lib/email.js';
import { ErroDeAcesso, ErroDeConflito, ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { hashPassword } from '../../lib/hash.js';
import { registrarAceite, type DadosDaRequisicao } from '../auth/auth.service.js';
import { criarEspacoPessoal } from './espaco-pessoal.js';

type Cliente = PrismaClient | Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Espaços do usuário
// ---------------------------------------------------------------------------

export async function listarMeus(prisma: PrismaClient, userId: string) {
  const [usuario, participacoes] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { defaultSpaceId: true } }),
    prisma.member.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        space: { select: { id: true, name: true, _count: { select: { members: true } } } },
      },
    }),
  ]);

  return participacoes.map((item) => ({
    id: item.space.id,
    nome: item.space.name,
    papel: item.role,
    padrao: item.space.id === usuario.defaultSpaceId,
    membros: item.space._count.members,
  }));
}

/**
 * Cria outro espaço — a casa dos pais, a república. Quem cria é o dono e ganha a própria
 * ficha nele; o espaço padrão não muda, porque trocar de casa sozinho surpreenderia.
 */
export async function criar(prisma: PrismaClient, userId: string, dados: CriarEspaco) {
  const usuario = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true },
  });

  const espaco = await prisma.$transaction(async (tx) => {
    const criado = await tx.space.create({
      data: { name: dados.nome, members: { create: { userId, role: 'OWNER' } } },
    });

    await tx.person.create({
      data: { name: 'Eu', email: usuario.email, ownerId: userId, userId, spaceId: criado.id },
    });

    return criado;
  });

  return { id: espaco.id, nome: espaco.name, papel: 'OWNER' as const, padrao: false, membros: 1 };
}

export async function renomear(prisma: PrismaClient, ctx: Contexto, dados: CriarEspaco) {
  await prisma.space.update({ where: { id: ctx.espacoId }, data: { name: dados.nome } });

  return { ok: true };
}

export async function definirPadrao(prisma: PrismaClient, userId: string, espacoId: string) {
  const membro = await prisma.member.findUnique({
    where: { spaceId_userId: { spaceId: espacoId, userId } },
    select: { id: true },
  });

  if (!membro) {
    throw new ErroDeAcesso('Você não participa deste espaço');
  }

  await prisma.user.update({ where: { id: userId }, data: { defaultSpaceId: espacoId } });

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Família: membros e papéis
// ---------------------------------------------------------------------------

export async function verFamilia(prisma: PrismaClient, ctx: Contexto) {
  const espaco = await prisma.space.findUniqueOrThrow({
    where: { id: ctx.espacoId },
    select: {
      id: true,
      name: true,
      members: {
        orderBy: { createdAt: 'asc' },
        select: {
          role: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  // Convite pendente carrega e-mail de quem ainda não aceitou nada: só quem gerencia vê.
  const convites =
    ctx.papel === 'OWNER'
      ? await prisma.spaceInvite.findMany({
          where: { spaceId: ctx.espacoId, status: 'PENDING', expiresAt: { gt: new Date() } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            email: true,
            role: true,
            personId: true,
            expiresAt: true,
            createdAt: true,
          },
        })
      : [];

  return {
    id: espaco.id,
    nome: espaco.name,
    meuPapel: ctx.papel,
    membros: espaco.members.map((membro) => ({
      usuarioId: membro.user.id,
      nome: membro.user.name,
      email: membro.user.email,
      papel: membro.role,
      desde: membro.createdAt,
      eu: membro.user.id === ctx.userId,
    })),
    convites: convites.map((convite) => ({
      id: convite.id,
      email: convite.email,
      papel: convite.role,
      pessoaId: convite.personId,
      expiraEm: convite.expiresAt,
      criadoEm: convite.createdAt,
    })),
  };
}

/**
 * O espaço tem sempre pelo menos um dono: sem ele ninguém mais convidaria, mudaria papel ou
 * renomearia a casa, e o espaço ficaria preso como está para sempre.
 */
async function garantirOutroDono(tx: Cliente, espacoId: string, saindoId: string) {
  // Sem a trava, dois donos se rebaixando ao mesmo tempo contam um ao outro como "o outro
  // dono" e os dois saem: a casa fica sem dono. A trava na linha do espaço enfileira as duas
  // transações, e a segunda já conta com a primeira gravada.
  await tx.$queryRaw`SELECT id FROM "Space" WHERE id = ${espacoId} FOR UPDATE`;

  const outros = await tx.member.count({
    where: { spaceId: espacoId, role: 'OWNER', userId: { not: saindoId } },
  });

  if (outros === 0) {
    throw new ErroDeRegra('O espaço precisa de pelo menos um dono. Promova outro membro antes.');
  }
}

export async function alterarPapel(
  prisma: PrismaClient,
  ctx: Contexto,
  usuarioId: string,
  papel: PapelNoEspaco,
) {
  return prisma.$transaction(async (tx) => {
    const membro = await tx.member.findUnique({
      where: { spaceId_userId: { spaceId: ctx.espacoId, userId: usuarioId } },
      select: { role: true },
    });

    if (!membro) {
      throw new ErroNaoEncontrado('Membro não encontrado');
    }

    if (membro.role === 'OWNER' && papel !== 'OWNER') {
      await garantirOutroDono(tx, ctx.espacoId, usuarioId);
    }

    await tx.member.update({
      where: { spaceId_userId: { spaceId: ctx.espacoId, userId: usuarioId } },
      data: { role: papel },
    });

    return { ok: true };
  });
}

/**
 * Tira alguém do espaço — ou a própria pessoa saindo.
 *
 * A ficha dela **fica**: os lançamentos em que ela aparece continuam sendo dívidas reais,
 * e apagar a ficha apagaria o histórico da casa junto. O que sai é o acesso, e com ele as
 * liberações de visão daquele espaço, nos dois sentidos.
 */
export async function remover(prisma: PrismaClient, ctx: Contexto, usuarioId: string) {
  const saindoSozinho = usuarioId === ctx.userId;

  if (!saindoSozinho && ctx.papel !== 'OWNER') {
    throw new ErroDeAcesso('Só o dono tira outro membro do espaço');
  }

  return prisma.$transaction(async (tx) => {
    const membro = await tx.member.findUnique({
      where: { spaceId_userId: { spaceId: ctx.espacoId, userId: usuarioId } },
      select: { role: true },
    });

    if (!membro) {
      throw new ErroNaoEncontrado('Membro não encontrado');
    }

    if (membro.role === 'OWNER') {
      await garantirOutroDono(tx, ctx.espacoId, usuarioId);
    }

    await tx.member.delete({
      where: { spaceId_userId: { spaceId: ctx.espacoId, userId: usuarioId } },
    });
    await tx.viewGrant.deleteMany({
      where: {
        spaceId: ctx.espacoId,
        OR: [{ fromUserId: usuarioId }, { toUserId: usuarioId }],
      },
    });
    // Sem isto, a próxima requisição da pessoa tentaria abrir uma casa que já não é dela.
    await tx.user.updateMany({
      where: { id: usuarioId, defaultSpaceId: ctx.espacoId },
      data: { defaultSpaceId: null },
    });

    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Convites para o espaço
// ---------------------------------------------------------------------------

export async function convidar(prisma: PrismaClient, ctx: Contexto, dados: ConvidarMembro) {
  const email = normalizarEmail(dados.email);

  const jaMembro = await prisma.member.findFirst({
    where: { spaceId: ctx.espacoId, user: { email } },
    select: { id: true },
  });

  if (jaMembro) {
    throw new ErroDeConflito('Esta pessoa já participa do espaço');
  }

  if (dados.pessoaId) {
    const pessoa = await prisma.person.findFirst({
      where: { id: dados.pessoaId, spaceId: ctx.espacoId },
      select: { userId: true },
    });

    if (!pessoa) {
      throw new ErroNaoEncontrado('Pessoa não encontrada');
    }

    if (pessoa.userId) {
      throw new ErroDeConflito('Esta pessoa já está ligada a uma conta');
    }
  }

  const quemConvida = await prisma.user.findUniqueOrThrow({
    where: { id: ctx.userId },
    select: { name: true },
  });

  const token = gerarToken();
  const convite = await prisma.$transaction(async (tx) => {
    // Convidar de novo o mesmo e-mail **substitui** o convite anterior. Dois links válidos ao
    // mesmo tempo, com papéis diferentes, deixavam quem recebe escolher o mais permissivo, e
    // o duplo clique em "Gerar convite" criava dois. A trava no espaço enfileira os envios
    // simultâneos: o segundo só lê os pendentes depois que o primeiro gravou o dele.
    await tx.$queryRaw`SELECT id FROM "Space" WHERE id = ${ctx.espacoId} FOR UPDATE`;

    await tx.spaceInvite.updateMany({
      where: { spaceId: ctx.espacoId, email, status: 'PENDING' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    return tx.spaceInvite.create({
      data: {
        spaceId: ctx.espacoId,
        invitedById: ctx.userId,
        email,
        phone: dados.telefone || null,
        personId: dados.pessoaId ?? null,
        role: dados.papel,
        tokenHash: hashDoToken(token),
        expiresAt: calcularExpiracao(),
      },
    });
  });

  return {
    conviteId: convite.id,
    email,
    papel: convite.role,
    urlDoConvite: urlDoConvite(token, 'espaco'),
    urlDoWhatsApp: urlDoWhatsApp(token, {
      telefone: convite.phone,
      nomeDeQuemConvida: quemConvida.name,
      tipo: 'espaco',
    }),
    expiraEm: convite.expiresAt,
  };
}

export async function revogarConvite(prisma: PrismaClient, ctx: Contexto, id: string) {
  const revogado = await prisma.spaceInvite.updateMany({
    where: { id, spaceId: ctx.espacoId, status: 'PENDING' },
    data: { status: 'REVOKED', revokedAt: new Date() },
  });

  if (revogado.count === 0) {
    throw new ErroNaoEncontrado('Convite não encontrado');
  }

  return { ok: true };
}

async function carregarConvitePendente(prisma: Cliente, token: string) {
  const convite = await prisma.spaceInvite.findUnique({
    where: { tokenHash: hashDoToken(token) },
    select: {
      id: true,
      spaceId: true,
      email: true,
      role: true,
      status: true,
      expiresAt: true,
      personId: true,
      space: { select: { name: true } },
      invitedBy: { select: { name: true } },
    },
  });

  // Mesma resposta para inexistente, usado, revogado e expirado: distinguir permitiria
  // sondar tokens.
  if (!convite || convite.status !== 'PENDING' || convite.expiresAt <= new Date()) {
    throw new ErroNaoEncontrado('Convite inválido ou expirado');
  }

  return convite;
}

export async function verConvite(prisma: PrismaClient, token: string) {
  const convite = await carregarConvitePendente(prisma, token);
  const conta = await prisma.user.findUnique({
    where: { email: convite.email },
    select: { id: true },
  });

  return {
    espaco: convite.space.name,
    convidadoPor: convite.invitedBy.name,
    email: convite.email,
    papel: convite.role,
    expiraEm: convite.expiresAt,
    jaTemConta: Boolean(conta),
  };
}

/**
 * Põe o usuário dentro do espaço do convite, já com a ficha.
 *
 * Se o convite apontava para uma pessoa cadastrada, é ela que vira a ficha dele — e o que
 * já estava lançado em nome dela passa a aparecer para ele. Sem pessoa indicada, reaproveita
 * uma ficha que já aponte para a conta (o amigo de rolê que virou membro) ou cria uma nova.
 */
async function entrarNoEspaco(
  tx: Prisma.TransactionClient,
  convite: Awaited<ReturnType<typeof carregarConvitePendente>>,
  usuario: { id: string; name: string; email: string },
) {
  // Consumo condicionado ao estado pendente, dentro da transação: dois aceites simultâneos
  // do mesmo link não podem servir os dois.
  const consumo = await tx.spaceInvite.updateMany({
    where: { id: convite.id, status: 'PENDING' },
    data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedByUserId: usuario.id },
  });

  if (consumo.count === 0) {
    throw new ErroNaoEncontrado('Convite inválido ou expirado');
  }

  const jaMembro = await tx.member.findUnique({
    where: { spaceId_userId: { spaceId: convite.spaceId, userId: usuario.id } },
    select: { id: true },
  });

  if (!jaMembro) {
    await tx.member.create({
      data: { spaceId: convite.spaceId, userId: usuario.id, role: convite.role as MemberRole },
    });
  }

  const fichaExistente = await tx.person.findUnique({
    where: { spaceId_userId: { spaceId: convite.spaceId, userId: usuario.id } },
    select: { id: true },
  });

  if (!fichaExistente) {
    const vinculada = convite.personId
      ? await tx.person.updateMany({
          where: { id: convite.personId, spaceId: convite.spaceId, userId: null },
          data: { userId: usuario.id },
        })
      : { count: 0 };

    if (vinculada.count === 0) {
      // Com cor, como quem é cadastrado pela tela de pessoas: sem ela, quem entra pela casa
      // por convite aparecia cinza no rateio e na fatura.
      const quantas = await tx.person.count({ where: { spaceId: convite.spaceId } });

      await tx.person.create({
        data: {
          name: usuario.name,
          email: usuario.email,
          color: corDaPaleta(quantas),
          ownerId: usuario.id,
          userId: usuario.id,
          spaceId: convite.spaceId,
        },
      });
    }
  }

  return { espacoId: convite.spaceId };
}

/** Aceite por quem **já** tem conta e está logado nela. */
export async function aceitarLogado(prisma: PrismaClient, token: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const convite = await carregarConvitePendente(tx, token);
    const usuario = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });

    // O link foi mandado para um e-mail: aceitar logado em outra conta transformaria um link
    // encaminhado em entrada na casa de alguém.
    if (usuario.email !== convite.email) {
      throw new ErroDeAcesso('Este convite foi enviado para outro e-mail');
    }

    return entrarNoEspaco(tx, convite, usuario);
  });
}

/** Aceite por quem ainda não tem conta: cria a conta, o espaço próprio e entra na família. */
export async function aceitarCriandoConta(
  prisma: PrismaClient,
  token: string,
  dados: AceitarConvite,
  requisicao: DadosDaRequisicao,
) {
  const convite = await carregarConvitePendente(prisma, token);

  if (await prisma.user.findUnique({ where: { email: convite.email }, select: { id: true } })) {
    throw new ErroDeConflito(
      'Já existe uma conta com este e-mail. Entre nela e abra o link de novo.',
    );
  }

  // Fora da transação: o hash leva ~250ms e prenderia a conexão por nada.
  const passwordHash = await hashPassword(dados.senha);

  return prisma.$transaction(async (tx) => {
    const usuario = await tx.user.create({
      data: { name: dados.nome, email: convite.email, passwordHash, role: 'USER' },
      select: { id: true, name: true, email: true },
    });

    await criarEspacoPessoal(tx, usuario);
    await registrarAceite(tx, usuario.id, requisicao);
    const { espacoId } = await entrarNoEspaco(tx, convite, usuario);

    // A casa para onde a pessoa foi convidada é a que ela quer ver ao entrar.
    await tx.user.update({ where: { id: usuario.id }, data: { defaultSpaceId: espacoId } });

    return { usuarioId: usuario.id, espacoId };
  });
}

// ---------------------------------------------------------------------------
// Liberação de visão total
// ---------------------------------------------------------------------------

export async function listarLiberacoes(prisma: PrismaClient, ctx: Contexto) {
  const [concedidas, recebidas] = await Promise.all([
    prisma.viewGrant.findMany({
      where: { spaceId: ctx.espacoId, fromUserId: ctx.userId },
      select: { to: { select: { id: true, name: true } } },
    }),
    prisma.viewGrant.findMany({
      where: { spaceId: ctx.espacoId, toUserId: ctx.userId },
      select: { from: { select: { id: true, name: true } } },
    }),
  ]);

  return {
    concedidas: concedidas.map((item) => ({ usuarioId: item.to.id, nome: item.to.name })),
    recebidas: recebidas.map((item) => ({ usuarioId: item.from.id, nome: item.from.name })),
  };
}

/** Só quem é dono dos lançamentos libera: por isso o `fromUserId` é sempre o pedinte. */
export async function liberarVisao(prisma: PrismaClient, ctx: Contexto, usuarioId: string) {
  if (usuarioId === ctx.userId) {
    throw new ErroDeRegra('Você já vê os próprios lançamentos');
  }

  const membro = await prisma.member.findUnique({
    where: { spaceId_userId: { spaceId: ctx.espacoId, userId: usuarioId } },
    select: { id: true },
  });

  if (!membro) {
    throw new ErroNaoEncontrado('Membro não encontrado neste espaço');
  }

  await prisma.viewGrant.upsert({
    where: {
      spaceId_fromUserId_toUserId: {
        spaceId: ctx.espacoId,
        fromUserId: ctx.userId,
        toUserId: usuarioId,
      },
    },
    create: { spaceId: ctx.espacoId, fromUserId: ctx.userId, toUserId: usuarioId },
    update: {},
  });

  return { ok: true };
}

export async function desfazerLiberacao(prisma: PrismaClient, ctx: Contexto, usuarioId: string) {
  await prisma.viewGrant.deleteMany({
    where: { spaceId: ctx.espacoId, fromUserId: ctx.userId, toUserId: usuarioId },
  });

  return { ok: true };
}
