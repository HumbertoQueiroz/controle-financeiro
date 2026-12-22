import type { MemberRole, Prisma, PrismaClient } from '@prisma/client';

type Cliente = PrismaClient | Prisma.TransactionClient;

/**
 * Quem está pedindo, em que espaço e com que papel.
 *
 * Preenchido pelo `requireAuth` a cada requisição e passado aos services no lugar do antigo
 * `userId`. O espaço é a fronteira dos cadastros: tudo o que se lista ou se cria aqui
 * filtra por `espacoId`. O `userId` continua existindo para o que é da pessoa, e não da
 * casa — a ficha dela, o que ela lançou, o que ela liberou.
 */
export interface Contexto {
  userId: string;
  espacoId: string;
  papel: MemberRole;
  /**
   * Se o espaço ativo é o espaço padrão do usuário.
   *
   * É no espaço padrão que aparecem as dívidas lançadas **fora** dos espaços dele — o
   * amigo que registrou o rolê na própria casa. Mostrá-las em todo espaço faria a mesma
   * dívida aparecer na casa da família e na casa dos pais.
   */
  padrao: boolean;
}

/** Do menor para o maior: cada papel pode tudo o que os anteriores podem. */
export const ORDEM_DOS_PAPEIS: Record<MemberRole, number> = {
  VIEWER: 0,
  COLLABORATOR: 1,
  EDITOR: 2,
  OWNER: 3,
};

export function papelAlcanca(papel: MemberRole, minimo: MemberRole): boolean {
  return ORDEM_DOS_PAPEIS[papel] >= ORDEM_DOS_PAPEIS[minimo];
}

/**
 * Os usuários cujos lançamentos o pedinte vê por inteiro neste espaço: ele mesmo e quem
 * liberou a visão total para ele.
 *
 * O papel não entra aqui de propósito. Dono do espaço não é dono dos lançamentos alheios:
 * sem liberação, ele vê o mesmo que qualquer membro.
 */
export async function autoresVisiveis(prisma: Cliente, ctx: Contexto): Promise<string[]> {
  const liberacoes = await prisma.viewGrant.findMany({
    where: { spaceId: ctx.espacoId, toUserId: ctx.userId },
    select: { fromUserId: true },
  });

  return [ctx.userId, ...liberacoes.map((liberacao) => liberacao.fromUserId)];
}

/**
 * As fichas (`Person`) cujas obrigações o pedinte enxerga.
 *
 * A regra de privacidade inteira cabe aqui: vê-se a obrigação em que uma dessas fichas é
 * devedora ou credora. São elas:
 *
 * - a ficha do próprio usuário no espaço e as de quem liberou a visão para ele;
 * - no espaço padrão, as fichas dele em espaços dos quais **não** é membro — a dívida que
 *   o amigo lançou na casa dele, como sempre funcionou.
 *
 * Lançamento entre terceiros sem login (o filho que deve ao avô) não aparece para ninguém
 * além de quem está nele: é a privacidade padrão do espaço, e não um esquecimento.
 *
 * É filtro de **leitura**. Para escrever, use `fichasPara(..., 'escrita')`.
 */
export async function fichasVisiveis(prisma: Cliente, ctx: Contexto): Promise<string[]> {
  const autores = await autoresVisiveis(prisma, ctx);
  const condicoes: Prisma.PersonWhereInput[] = [{ spaceId: ctx.espacoId, userId: { in: autores } }];

  if (ctx.padrao) {
    const membro = await prisma.member.findMany({
      where: { userId: ctx.userId },
      select: { spaceId: true },
    });
    condicoes.push({
      userId: ctx.userId,
      spaceId: { notIn: membro.map((item) => item.spaceId) },
    });
  }

  const fichas = await prisma.person.findMany({ where: { OR: condicoes }, select: { id: true } });

  return fichas.map((ficha) => ficha.id);
}

/**
 * Ler ou escrever. Visão é só visão: a liberação (`ViewGrant`) e o ramo do espaço padrão
 * mostram o lançamento, mas não dão o direito de mexer nele.
 */
export type Acesso = 'leitura' | 'escrita';

/**
 * Os autores cujos cadastros com dono (cartão, fatura, recorrência) o pedinte pode tocar.
 *
 * Na leitura, ele e quem liberou a visão para ele. Na escrita, **só ele**: quem liberou a
 * visão mostrou a fatura, não entregou o cartão.
 */
export async function autoresPara(
  prisma: Cliente,
  ctx: Contexto,
  acesso: Acesso,
): Promise<string[]> {
  return acesso === 'escrita' ? [ctx.userId] : autoresVisiveis(prisma, ctx);
}

/**
 * As fichas cujas obrigações o pedinte pode tocar.
 *
 * Na leitura, `fichasVisiveis`. Na escrita, só a ficha dele **no espaço ativo**: altera o
 * lançamento quem lançou ou aparece nele pela própria ficha nesta casa. Quem vê por
 * liberação, e quem está fora da casa (o ex-membro, o amigo ligado a uma ficha daqui, o
 * ramo do espaço padrão), só lê.
 */
export async function fichasPara(
  prisma: Cliente,
  ctx: Contexto,
  acesso: Acesso,
): Promise<string[]> {
  if (acesso === 'leitura') return fichasVisiveis(prisma, ctx);

  const ficha = await prisma.person.findFirst({
    where: { userId: ctx.userId, spaceId: ctx.espacoId },
    select: { id: true },
  });

  return ficha ? [ficha.id] : [];
}

/**
 * As fichas, nesta casa, de quem decide um pedido de alteração além do próprio pedinte: outro
 * membro da casa ativa com papel de editar (é a régua de `podeDecidir` nas solicitações).
 *
 * Um lançamento sem nenhuma delas não tem quem decida — a dívida lançada na casa de outra
 * pessoa, vista de fora, ou o lançamento só do pedinte —, e um pedido sobre ele ficaria
 * pendente para sempre.
 */
export async function fichasQueDecidemPedidos(
  prisma: Cliente,
  ctx: Pick<Contexto, 'userId' | 'espacoId'>,
): Promise<Set<string>> {
  const fichas = await prisma.person.findMany({
    where: {
      spaceId: ctx.espacoId,
      user: {
        id: { not: ctx.userId },
        memberships: { some: { spaceId: ctx.espacoId, role: { in: ['EDITOR', 'OWNER'] } } },
      },
    },
    select: { id: true },
  });

  return new Set(fichas.map((ficha) => ficha.id));
}

/** A ficha do usuário no espaço ativo: é ela que fica devedora ou credora do que ele lança. */
export async function fichaNoEspaco(prisma: Cliente, ctx: Pick<Contexto, 'userId' | 'espacoId'>) {
  return prisma.person.findFirstOrThrow({
    where: { userId: ctx.userId, spaceId: ctx.espacoId },
    select: { id: true },
  });
}

/** Filtro de obrigação visível, para compor com outros filtros do `where`. */
export function obrigacaoDasFichas(fichas: string[]): Prisma.ObligationWhereInput {
  return { OR: [{ debtorId: { in: fichas } }, { creditorId: { in: fichas } }] };
}

/**
 * Marca todas as rotas de um módulo como **da pessoa**, e não da casa: senha, termos, LGPD,
 * consentimentos. Qualquer papel usa — o leitor de um espaço continua dono da própria conta.
 *
 * Precisa ser chamado antes de declarar as rotas: o gancho `onRoute` só vê as que vêm depois.
 */
export function rotasDaPessoa(app: {
  addHook(nome: 'onRoute', gancho: (rota: { config?: unknown }) => void): unknown;
}) {
  app.addHook('onRoute', (rota) => {
    const config = (rota.config ?? {}) as { papel?: MemberRole };
    rota.config = { ...config, papel: config.papel ?? 'VIEWER' };
  });
}
