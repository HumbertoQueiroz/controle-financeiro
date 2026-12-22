import type { PrismaClient } from '@prisma/client';
import type { AtualizarPessoa, CriarPessoa } from '@controle/shared';
import { corDaPaleta } from '@controle/shared';
import { normalizarEmail } from '../../lib/email.js';
import { ErroDeConflito, ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import type { Contexto } from '../../lib/contexto.js';
import { nomeDaFicha } from '../../lib/nome-da-ficha.js';

const CAMPOS_DA_PESSOA = {
  id: true,
  name: true,
  email: true,
  phone: true,
  color: true,
  userId: true,
  // O nome da conta só aparece para a ficha "Eu" de um membro desta casa (EXP-026).
  spaceId: true,
  user: { select: { name: true, memberships: { select: { spaceId: true } } } },
} as const;

interface PessoaDoBanco {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  color: string | null;
  userId: string | null;
  spaceId: string;
  user: { name: string; memberships: { spaceId: string }[] } | null;
}

/**
 * Os usuários que são membros do espaço.
 *
 * A ficha de um membro é a identidade dele nas obrigações daquela casa — é por ela que
 * `fichaNoEspaco` o encontra. Apagá-la ou desvinculá-la deixaria o membro sem contraparte e
 * quebraria os saldos onde ele aparece, seja ela a minha ou a de outro membro.
 */
async function membrosDoEspaco(prisma: PrismaClient, ctx: Contexto) {
  const membros = await prisma.member.findMany({
    where: { spaceId: ctx.espacoId },
    select: { userId: true },
  });

  return new Set(membros.map((membro) => membro.userId));
}

function paraSaida(pessoa: PessoaDoBanco, membros: Set<string>, eu: string) {
  return {
    id: pessoa.id,
    // A ficha "Eu" de outro membro aparece com o nome da conta dele (EXP-019).
    nome: nomeDaFicha(pessoa, eu),
    email: pessoa.email,
    telefone: pessoa.phone,
    cor: pessoa.color,
    usuarioId: pessoa.userId,
    // A ficha de um membro do espaço é a identidade dele nas obrigações. Apagá-la ou
    // desvinculá-la deixaria o membro sem contraparte e quebraria os saldos onde ele aparece.
    editavel: !pessoa.userId || !membros.has(pessoa.userId),
  };
}

/**
 * Carrega uma pessoa garantindo que ela é do espaço ativo.
 *
 * Pessoa é cadastro da casa: qualquer membro vê e (com papel para isso) edita. Devolve 404
 * e não 403 quando é de outro espaço: responder "existe, mas não é sua" permite varrer ids
 * para descobrir quem está cadastrado no sistema.
 */
async function carregarDoEspaco(prisma: PrismaClient, id: string, ctx: Contexto) {
  const pessoa = await prisma.person.findFirst({
    where: { id, spaceId: ctx.espacoId },
    select: CAMPOS_DA_PESSOA,
  });

  if (!pessoa) {
    throw new ErroNaoEncontrado('Pessoa não encontrada');
  }

  return pessoa;
}

export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const [pessoas, membros] = await Promise.all([
    prisma.person.findMany({
      where: { spaceId: ctx.espacoId, anonymizedAt: null },
      select: CAMPOS_DA_PESSOA,
      orderBy: { name: 'asc' },
    }),
    membrosDoEspaco(prisma, ctx),
  ]);

  return pessoas.map((pessoa) => paraSaida(pessoa, membros, ctx.userId));
}

export async function criar(prisma: PrismaClient, ctx: Contexto, dados: CriarPessoa) {
  const email = dados.email ? normalizarEmail(dados.email) : null;

  if (email) {
    const jaExiste = await prisma.person.findFirst({
      where: { spaceId: ctx.espacoId, email, anonymizedAt: null },
      select: { id: true },
    });

    // Duas pessoas com o mesmo e-mail no mesmo espaço tornam ambíguo a quem uma dívida
    // pertence, e o convite não saberia qual delas vincular.
    if (jaExiste) {
      throw new ErroDeConflito('Já existe alguém cadastrado com este e-mail');
    }
  }

  // A cor vem da paleta, girando pela ordem de cadastro. Sortear faria duas pessoas
  // cadastradas em seguida saírem com a mesma cor, e a cor existe justamente para
  // distingui-las. A contagem é do espaço porque é nele que as cores convivem na tela.
  const quantas = await prisma.person.count({ where: { spaceId: ctx.espacoId } });

  const pessoa = await prisma.person.create({
    data: {
      name: dados.nome,
      email,
      phone: dados.telefone || null,
      color: dados.cor ?? corDaPaleta(quantas),
      // Quem cadastrou fica registrado; o escopo é o espaço.
      ownerId: ctx.userId,
      spaceId: ctx.espacoId,
    },
    select: CAMPOS_DA_PESSOA,
  });

  return paraSaida(pessoa, await membrosDoEspaco(prisma, ctx), ctx.userId);
}

export async function atualizar(
  prisma: PrismaClient,
  id: string,
  ctx: Contexto,
  dados: AtualizarPessoa,
) {
  const existente = await carregarDoEspaco(prisma, id, ctx);

  // Auto-edição: nome (apelido), telefone e cor livres. Só o e-mail é travado — é o login,
  // e trocá-lo aqui divergiria da conta sem passar pela troca de credencial. O mesmo vale
  // para a ficha de qualquer outra conta: o e-mail dela é de quem a usa.
  if (existente.userId && dados.email !== undefined) {
    throw new ErroDeRegra(
      existente.userId === ctx.userId
        ? 'Você não pode editar seu e-mail, ele é o seu login'
        : 'O e-mail de quem tem conta é o login dele e não pode ser editado aqui',
    );
  }

  const pessoa = await prisma.person.update({
    where: { id },
    data: {
      ...(dados.nome !== undefined && { name: dados.nome }),
      ...(dados.email !== undefined && {
        email: dados.email ? normalizarEmail(dados.email) : null,
      }),
      ...(dados.telefone !== undefined && { phone: dados.telefone || null }),
      ...(dados.cor !== undefined && { color: dados.cor }),
    },
    select: CAMPOS_DA_PESSOA,
  });

  return paraSaida(pessoa, await membrosDoEspaco(prisma, ctx), ctx.userId);
}

/**
 * Exclui a pessoa, ou a anonimiza quando ela é parte de alguma obrigação.
 *
 * Apagar de verdade quem já aparece num saldo faria o outro lado deixar de ter o valor a
 * receber sem ninguém ter pago — o mesmo motivo pelo qual a exclusão de conta anonimiza.
 * Quando não há obrigação nenhuma, não há saldo para proteger e o registro sai inteiro,
 * que é o que o direito de exclusão pede.
 */
export async function excluir(prisma: PrismaClient, id: string, ctx: Contexto) {
  const pessoa = await carregarDoEspaco(prisma, id, ctx);

  if (pessoa.userId === ctx.userId) {
    throw new ErroDeRegra('Você não pode excluir a si mesmo da lista de pessoas');
  }

  if (pessoa.userId && (await membrosDoEspaco(prisma, ctx)).has(pessoa.userId)) {
    throw new ErroDeRegra('Esta pessoa é membro do espaço; remova-a da família antes');
  }

  const temObrigacoes = await prisma.obligation.count({
    where: { OR: [{ debtorId: id }, { creditorId: id }] },
  });

  if (temObrigacoes > 0) {
    await prisma.person.update({
      where: { id },
      data: {
        name: 'Pessoa excluída',
        email: null,
        phone: null,
        userId: null,
        anonymizedAt: new Date(),
      },
    });

    return { anonimizada: true };
  }

  await prisma.person.delete({ where: { id } });

  return { anonimizada: false };
}

/**
 * Vincula uma pessoa da agenda a uma conta existente.
 *
 * O vínculo é sempre iniciado pelo dono, nunca automático por coincidência de e-mail. Não
 * há verificação de e-mail no cadastro: alguém que criasse conta com o e-mail de outra
 * pessoa herdaria as dívidas lançadas em nome dela e passaria a enxergá-las. O caminho
 * seguro para o convidado assumir a própria ficha é o convite, onde quem escolhe a pessoa
 * é o dono.
 */
export async function vincularUsuario(
  prisma: PrismaClient,
  id: string,
  ctx: Contexto,
  email: string,
) {
  const pessoa = await carregarDoEspaco(prisma, id, ctx);

  if (pessoa.userId) {
    throw new ErroDeConflito('Esta pessoa já está vinculada a uma conta');
  }

  const usuario = await prisma.user.findUnique({
    where: { email: normalizarEmail(email) },
    select: { id: true, active: true, anonymizedAt: true },
  });

  if (!usuario || !usuario.active || usuario.anonymizedAt) {
    throw new ErroNaoEncontrado('Não existe conta ativa com este e-mail');
  }

  const jaVinculada = await prisma.person.findFirst({
    where: { spaceId: ctx.espacoId, userId: usuario.id },
    select: { id: true },
  });

  // Duas pessoas do mesmo espaço apontando para a mesma conta duplicariam o que aquela
  // conta deve, e o saldo dela apareceria dobrado.
  if (jaVinculada) {
    throw new ErroDeConflito('Já existe outra pessoa vinculada a esta conta');
  }

  const atualizada = await prisma.person.update({
    where: { id },
    data: { userId: usuario.id },
    select: CAMPOS_DA_PESSOA,
  });

  return paraSaida(atualizada, await membrosDoEspaco(prisma, ctx), ctx.userId);
}

export async function desvincularUsuario(prisma: PrismaClient, id: string, ctx: Contexto) {
  const pessoa = await carregarDoEspaco(prisma, id, ctx);

  if (pessoa.userId === ctx.userId) {
    throw new ErroDeRegra('Você não pode desvincular a si mesmo');
  }

  const membros = await membrosDoEspaco(prisma, ctx);

  // Desvincular a ficha de um membro o deixaria no espaço sem identidade nas obrigações.
  if (pessoa.userId && membros.has(pessoa.userId)) {
    throw new ErroDeRegra('Esta pessoa é membro do espaço; remova-a da família antes');
  }

  const atualizada = await prisma.person.update({
    where: { id },
    data: { userId: null },
    select: CAMPOS_DA_PESSOA,
  });

  return paraSaida(atualizada, membros, ctx.userId);
}
