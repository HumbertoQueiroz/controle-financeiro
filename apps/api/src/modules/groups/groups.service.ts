import type { Prisma, PrismaClient } from '@prisma/client';
import type { CriarDespesa, CriarEvento, CriarGrupo } from '@controle/shared';
import { deCentavos, dividirEmPartesIguais, paraCentavos, somarCentavos } from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import {
  fichaNoEspaco,
  fichasPara,
  obrigacaoDasFichas,
  type Contexto,
} from '../../lib/contexto.js';
import { travarObrigacoes } from '../../lib/travas.js';
import { periodoDaData, sincronizarPeriodo, travarGrupo } from './periodo.js';
import { CAMPOS_DO_NOME, nomeDaFicha } from '../../lib/nome-da-ficha.js';

type Transacao = Prisma.TransactionClient;

/**
 * Carrega o grupo garantindo que ele é do espaço ativo.
 *
 * Grupo é cadastro da casa: o rolê dos amigos que um membro organiza a família inteira vê.
 * Os participantes continuam sendo pessoas, e não membros do espaço.
 */
export async function carregarGrupoDoEspaco(prisma: PrismaClient, grupoId: string, ctx: Contexto) {
  const grupo = await prisma.group.findFirst({
    where: { id: grupoId, spaceId: ctx.espacoId },
    select: { id: true, name: true },
  });

  if (!grupo) {
    throw new ErroNaoEncontrado('Grupo não encontrado');
  }

  return grupo;
}

export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const grupos = await prisma.group.findMany({
    where: { spaceId: ctx.espacoId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });

  return grupos.map((grupo) => ({
    id: grupo.id,
    nome: grupo.name,
    quantidadeDeMembros: grupo._count.members,
  }));
}

/**
 * Cria o grupo já com o dono dentro.
 *
 * Quem cria participa: um grupo sem o criador levaria a despesa dele a não entrar no
 * rateio, e o saldo do rolê fecharia errado logo na primeira conta.
 */
export async function criar(prisma: PrismaClient, ctx: Contexto, dados: CriarGrupo) {
  // A ficha de quem cria **neste** espaço, que é o do grupo: uma ficha de outro espaço
  // poria no rateio uma pessoa que a casa não conhece.
  const propria = await fichaNoEspaco(prisma, ctx);

  const grupo = await prisma.group.create({
    data: {
      name: dados.nome,
      ownerUserId: ctx.userId,
      spaceId: ctx.espacoId,
      members: { create: { personId: propria.id } },
    },
    select: { id: true, name: true, _count: { select: { members: true } } },
  });

  return { id: grupo.id, nome: grupo.name, quantidadeDeMembros: grupo._count.members };
}

export async function listarMembros(prisma: PrismaClient, grupoId: string, ctx: Contexto) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const membros = await prisma.groupMember.findMany({
    where: { groupId: grupoId },
    select: { person: { select: { id: true, ...CAMPOS_DO_NOME } } },
    orderBy: { person: { name: 'asc' } },
  });

  return membros.map((membro) => ({
    pessoaId: membro.person.id,
    // A ficha "Eu" de outro membro aparece com o nome da conta dele (EXP-019).
    nome: nomeDaFicha(membro.person, ctx.userId),
    usuarioId: membro.person.userId,
  }));
}

export async function adicionarMembro(
  prisma: PrismaClient,
  grupoId: string,
  ctx: Contexto,
  pessoaId: string,
) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const pessoa = await prisma.person.findFirst({
    where: { id: pessoaId, spaceId: ctx.espacoId },
    select: { id: true },
  });

  if (!pessoa) {
    throw new ErroNaoEncontrado('Pessoa não encontrada');
  }

  await prisma.groupMember.upsert({
    where: { groupId_personId: { groupId: grupoId, personId: pessoaId } },
    create: { groupId: grupoId, personId: pessoaId },
    update: {},
  });

  return listarMembros(prisma, grupoId, ctx);
}

export async function removerMembro(
  prisma: PrismaClient,
  grupoId: string,
  ctx: Contexto,
  pessoaId: string,
) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const temDespesa = await prisma.expenseShare.count({
    where: { personId: pessoaId, expense: { event: { groupId: grupoId } } },
  });

  // Remover quem já participou de despesa apagaria a cota dela por cascata e o saldo de
  // todo mundo mudaria retroativamente, sem ninguém ter pago nada.
  if (temDespesa > 0) {
    throw new ErroDeRegra('Esta pessoa já participou de despesas do grupo e não pode ser removida');
  }

  await prisma.groupMember.deleteMany({ where: { groupId: grupoId, personId: pessoaId } });

  return listarMembros(prisma, grupoId, ctx);
}

export async function listarEventos(prisma: PrismaClient, grupoId: string, ctx: Contexto) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const eventos = await prisma.groupEvent.findMany({
    where: { groupId: grupoId },
    orderBy: { date: 'desc' },
    select: { id: true, name: true, date: true, expenses: { select: { amount: true } } },
  });

  return eventos.map((evento) => ({
    id: evento.id,
    nome: evento.name,
    data: evento.date,
    total: deCentavos(
      somarCentavos(evento.expenses.map((despesa) => paraCentavos(despesa.amount.toString()))),
    ),
  }));
}

export async function criarEvento(
  prisma: PrismaClient,
  grupoId: string,
  ctx: Contexto,
  dados: CriarEvento,
) {
  await carregarGrupoDoEspaco(prisma, grupoId, ctx);

  const evento = await prisma.groupEvent.create({
    data: { groupId: grupoId, name: dados.nome, date: dados.data },
  });

  return { id: evento.id, nome: evento.name, data: evento.date, total: '0.00' };
}

async function carregarEventoDoEspaco(prisma: PrismaClient, eventoId: string, ctx: Contexto) {
  const evento = await prisma.groupEvent.findFirst({
    where: { id: eventoId, group: { spaceId: ctx.espacoId } },
    select: { id: true, date: true, groupId: true },
  });

  if (!evento) {
    throw new ErroNaoEncontrado('Rolê não encontrado');
  }

  return evento;
}

/**
 * Membros do grupo a que o rolê pertence.
 *
 * A tela de despesas precisa saber entre quem dividir, e chegar nela pela URL do rolê não
 * dá acesso ao id do grupo — pedir que a interface guarde esse vínculo faria a página
 * quebrar em recarregamento ou link compartilhado.
 */
export async function listarMembrosDoEvento(prisma: PrismaClient, eventoId: string, ctx: Contexto) {
  const evento = await carregarEventoDoEspaco(prisma, eventoId, ctx);

  return listarMembros(prisma, evento.groupId, ctx);
}

/**
 * Calcula as cotas da despesa, em centavos.
 *
 * Com cotas explícitas, a soma tem de bater **exatamente** com o valor. Aceitar diferença
 * faria o rateio distribuir um total diferente do que foi gasto, e o erro só apareceria no
 * fechamento, como um saldo que não zera.
 */
function calcularCotas(
  totalEmCentavos: number,
  participantes: string[],
  cotas: Record<string, string> | undefined,
): Map<string, number> {
  if (cotas) {
    const resultado = new Map(
      Object.entries(cotas).map(([pessoaId, valor]) => [pessoaId, paraCentavos(valor)]),
    );

    const soma = somarCentavos([...resultado.values()]);

    if (soma !== totalEmCentavos) {
      throw new ErroDeRegra(
        `A soma das cotas (${deCentavos(soma)}) não bate com o valor da despesa (${deCentavos(totalEmCentavos)})`,
      );
    }

    return resultado;
  }

  const partes = dividirEmPartesIguais(totalEmCentavos, participantes.length);

  return new Map(participantes.map((pessoaId, indice) => [pessoaId, partes[indice]!]));
}

/**
 * Registra a despesa e gera as obrigações do rateio.
 *
 * Cada participante que não pagou passa a dever a sua cota a quem pagou. A cota de quem
 * pagou não vira obrigação: ninguém deve a si mesmo, e o banco recusaria a linha.
 */
export async function criarDespesa(
  prisma: PrismaClient,
  eventoId: string,
  ctx: Contexto,
  dados: CriarDespesa,
) {
  const evento = await carregarEventoDoEspaco(prisma, eventoId, ctx);

  // A ordem importa e não pode vir do banco: `dividirEmPartesIguais` dá o centavo que
  // sobra ao **primeiro** participante, e sem `orderBy` o Postgres devolve as linhas na
  // ordem que quiser. O mesmo rateio, repetido, cobrava o centavo de outra pessoa — e o
  // erro só apareceria no fechamento, como um saldo que ninguém consegue explicar.
  const membros = await prisma.groupMember.findMany({
    where: { groupId: evento.groupId },
    select: { personId: true },
    orderBy: { person: { name: 'asc' } },
  });
  const idsDosMembros = new Set(membros.map((membro) => membro.personId));

  if (!idsDosMembros.has(dados.pagantePessoaId)) {
    throw new ErroDeRegra('Quem pagou precisa ser membro do grupo');
  }

  const participantes = dados.participantes.length > 0 ? dados.participantes : [...idsDosMembros];

  const foraDoGrupo = participantes.find((pessoaId) => !idsDosMembros.has(pessoaId));

  if (foraDoGrupo) {
    throw new ErroDeRegra('Todos os participantes precisam ser membros do grupo');
  }

  const totalEmCentavos = paraCentavos(dados.valor);
  const cotas = calcularCotas(totalEmCentavos, participantes, dados.cotas);

  const foraDoGrupoNasCotas = [...cotas.keys()].find((pessoaId) => !idsDosMembros.has(pessoaId));

  if (foraDoGrupoNasCotas) {
    throw new ErroDeRegra('Todos os participantes precisam ser membros do grupo');
  }

  // Quem lança precisa estar na despesa, pagando ou dividindo, pela própria ficha nesta casa.
  // O grupo é da casa, mas a obrigação que a despesa gera cai no extrato privado de quem
  // está nela: sem esta regra, um membro criaria uma dívida no nome de outro, que ele mesmo
  // não enxerga e não consegue desfazer.
  const [minhaFicha] = await fichasPara(prisma, ctx, 'escrita');

  if (!minhaFicha || (dados.pagantePessoaId !== minhaFicha && !cotas.has(minhaFicha))) {
    throw new ErroDeRegra('Você precisa pagar ou participar da despesa para lançá-la');
  }

  return prisma.$transaction(async (tx) => {
    // Na fila do fechamento: a despesa não entra no meio de um fechamento do mesmo grupo.
    await travarGrupo(tx, evento.groupId);

    const despesa = await tx.groupExpense.create({
      data: {
        eventId: eventoId,
        createdByUserId: ctx.userId,
        payerPersonId: dados.pagantePessoaId,
        description: dados.descricao,
        amount: dados.valor,
        paymentMethod: dados.formaDePagamento,
      },
    });

    for (const [pessoaId, centavos] of cotas) {
      const cota = await tx.expenseShare.create({
        data: { expenseId: despesa.id, personId: pessoaId, amount: deCentavos(centavos) },
      });

      if (pessoaId === dados.pagantePessoaId || centavos === 0) {
        continue;
      }

      await tx.obligation.create({
        data: {
          debtorId: pessoaId,
          creditorId: dados.pagantePessoaId,
          description: dados.descricao,
          amount: deCentavos(centavos),
          dueDate: evento.date,
          paymentMethod: dados.formaDePagamento,
          originType: 'GROUP_EXPENSE',
          // A cota, e não a despesa: cada obrigação fica rastreável até a linha exata que
          // a originou, o que importa quando só uma delas é acertada.
          originId: cota.id,
        },
      });
    }

    // Despesa nova num período já fechado reabre o fechamento: há obrigação aberta nele de
    // novo, e quem está nela precisa poder fechar (EXP-016).
    await sincronizarPeriodo(tx, evento.groupId, periodoDaData(evento.date));

    return carregarDespesa(tx, despesa.id, ctx.userId);
  });
}

async function carregarDespesa(tx: Transacao, despesaId: string, eu: string) {
  const despesa = await tx.groupExpense.findUniqueOrThrow({
    where: { id: despesaId },
    select: {
      id: true,
      description: true,
      amount: true,
      paymentMethod: true,
      payerPersonId: true,
      payer: { select: CAMPOS_DO_NOME },
      shares: { select: { personId: true, amount: true, person: { select: CAMPOS_DO_NOME } } },
    },
  });

  return {
    id: despesa.id,
    descricao: despesa.description,
    valor: despesa.amount.toString(),
    formaDePagamento: despesa.paymentMethod,
    pagantePessoaId: despesa.payerPersonId,
    pagante: nomeDaFicha(despesa.payer, eu),
    cotas: despesa.shares.map((cota) => ({
      pessoaId: cota.personId,
      nome: nomeDaFicha(cota.person, eu),
      valor: cota.amount.toString(),
    })),
  };
}

export async function listarDespesas(prisma: PrismaClient, eventoId: string, ctx: Contexto) {
  await carregarEventoDoEspaco(prisma, eventoId, ctx);

  const despesas = await prisma.groupExpense.findMany({
    where: { eventId: eventoId },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });

  return Promise.all(despesas.map((despesa) => carregarDespesa(prisma, despesa.id, ctx.userId)));
}

/**
 * Quem pode excluir a despesa.
 *
 * Quem a lançou (`createdByUserId`) — é a mesma régua de criar: só lança quem está nela, e
 * quem lançou desfaz o que lançou, inclusive a despesa paga por um amigo sem conta.
 *
 * As despesas anteriores ao campo não têm autor. Para elas vale: quem está na despesa pela
 * própria ficha nesta casa, desde que esteja também em toda obrigação dela que envolve a
 * ficha de **outra conta**. Obrigação só entre fichas sem conta não é de ninguém, e exigir
 * a ficha nela deixaria a despesa sem quem a exclua; obrigação de outro membro é dele, e
 * excluí-la seria escrever no extrato alheio.
 */
async function podeExcluirDespesa(
  prisma: PrismaClient,
  ctx: Contexto,
  despesa: {
    createdByUserId: string | null;
    payerPersonId: string;
    shares: { id: string; personId: string }[];
  },
): Promise<boolean> {
  if (despesa.createdByUserId !== null) return despesa.createdByUserId === ctx.userId;

  const [minhaFicha] = await fichasPara(prisma, ctx, 'escrita');

  if (!minhaFicha) return false;

  const estouNela =
    despesa.payerPersonId === minhaFicha ||
    despesa.shares.some((cota) => cota.personId === minhaFicha);

  if (!estouNela) return false;

  const deOutraConta = await prisma.obligation.count({
    where: {
      originType: 'GROUP_EXPENSE',
      originId: { in: despesa.shares.map((cota) => cota.id) },
      OR: [
        { debtor: { userId: { not: null, notIn: [ctx.userId] } } },
        { creditor: { userId: { not: null, notIn: [ctx.userId] } } },
      ],
      NOT: obrigacaoDasFichas([minhaFicha]),
    },
  });

  return deOutraConta === 0;
}

/**
 * Apaga a despesa e as obrigações que ela gerou.
 *
 * Só é permitido enquanto nenhuma das obrigações tem pagamento — confirmado **ou pendente**:
 * apagar depois sumiria com o registro de um dinheiro que já trocou de mãos, ou com o acerto
 * que outro membro gravou ao fechar a parte dele, e o fechamento do período ficaria "Parcial"
 * para sempre, com um plano que não existe mais (EXP-017). Quem quer excluir estorna antes.
 */
export async function excluirDespesa(prisma: PrismaClient, despesaId: string, ctx: Contexto) {
  const despesa = await prisma.groupExpense.findFirst({
    where: { id: despesaId, event: { group: { spaceId: ctx.espacoId } } },
    select: {
      id: true,
      createdByUserId: true,
      payerPersonId: true,
      shares: { select: { id: true, personId: true } },
      event: { select: { groupId: true, date: true } },
    },
  });

  // O grupo é da casa, mas as obrigações da despesa são privadas de quem está nelas, e
  // excluir é escrever. Quem não pode excluir ouve o mesmo 404 de um id que não existe.
  if (!despesa || !(await podeExcluirDespesa(prisma, ctx, despesa))) {
    throw new ErroNaoEncontrado('Despesa não encontrada');
  }

  const idsDasCotas = despesa.shares.map((cota) => cota.id);

  await prisma.$transaction(async (tx) => {
    // Na fila do fechamento: o acerto gravado por um fechamento simultâneo entra na conta.
    await travarGrupo(tx, despesa.event.groupId);

    // E as obrigações, na ordem do sistema (grupo → obrigações), antes de contar os
    // pagamentos (EXP-023). A baixa avulsa também trava o grupo do título, então ou ela
    // terminou antes — e o pagamento dela aparece na contagem abaixo, que responde 422 — ou
    // espera esta exclusão e responde 404. Sem isso, a contagem não via o pagamento ainda
    // não gravado, e o `deleteMany` o apagava em cascata com as duas respostas 200.
    const obrigacoes = await tx.obligation.findMany({
      where: { originType: 'GROUP_EXPENSE', originId: { in: idsDasCotas } },
      select: { id: true },
    });
    await travarObrigacoes(
      tx,
      obrigacoes.map((obrigacao) => obrigacao.id),
    );

    const jaAcertada = await tx.obligation.count({
      where: {
        originType: 'GROUP_EXPENSE',
        originId: { in: idsDasCotas },
        OR: [{ status: 'SETTLED' }, { settledAmount: { gt: 0 } }, { payments: { some: {} } }],
      },
    });

    if (jaAcertada > 0) {
      throw new ErroDeRegra(
        'Esta despesa já tem pagamento registrado e não pode ser excluída. Estorne o pagamento antes',
      );
    }

    await tx.obligation.deleteMany({
      where: { originType: 'GROUP_EXPENSE', originId: { in: idsDasCotas } },
    });
    await tx.groupExpense.delete({ where: { id: despesaId } });

    await sincronizarPeriodo(tx, despesa.event.groupId, periodoDaData(despesa.event.date));
  });

  return { ok: true };
}
