import type { Prisma, PrismaClient } from '@prisma/client';
import type { QuitarFechamento } from '@controle/shared';
import {
  deCentavos,
  descricaoDoAcerto,
  observacaoDaQuitacao,
  paraCentavos,
  somarCentavos,
} from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import { CAMPOS_DO_NOME, nomeDaFicha } from '../../lib/nome-da-ficha.js';
import { autoresVisiveis, fichaNoEspaco, fichasPara, type Contexto } from '../../lib/contexto.js';
import {
  CAMPOS,
  decisorasPara,
  nasceConfirmado,
  origensNoCartao,
  paraSaida,
} from './entries.service.js';
import { paraSaidaDaAgenda } from './agenda.service.js';
import { travarParaPagamento } from '../../lib/travas.js';
import { aplicarResumoDoFamiliar } from './resumo-do-familiar.js';
import { confirmarPagamento, registrarPagamento } from './pagamentos.service.js';

/**
 * O que o título ainda soma a um acerto, descontado tudo o que já foi pago **ou declarado**
 * (EXP-025). A régua é a da baixa avulsa e a do fechamento do grupo: o pagamento pendente
 * ainda não abate a dívida, mas já foi anunciado — contá-lo de novo no acerto faria quem
 * recebe gravar um segundo pagamento por cima da declaração, e o título ficaria pago em
 * dobro quando a declaração fosse confirmada.
 */
function restanteNoAcertoEmCentavos(obrigacao: {
  amount: Prisma.Decimal;
  payments: { amount: Prisma.Decimal }[];
}) {
  const declarado = somarCentavos(
    obrigacao.payments.map((pagamento) => paraCentavos(pagamento.amount.toString())),
  );

  return Math.max(0, paraCentavos(obrigacao.amount.toString()) - declarado);
}

/**
 * Quem pede deve, declarou o valor todo e espera a confirmação de quem recebe: não há o que
 * quitar ali. O título fica fora da seleção, e a quitação o ignora se ele vier mesmo assim.
 */
function aguardaConfirmacao(
  obrigacao: Parameters<typeof nasceConfirmado>[0] & {
    amount: Prisma.Decimal;
    payments: { amount: Prisma.Decimal; confirmed: boolean }[];
  },
  userId: string,
) {
  return (
    !nasceConfirmado(obrigacao, userId) &&
    obrigacao.payments.some((pagamento) => !pagamento.confirmed) &&
    restanteNoAcertoEmCentavos(obrigacao) === 0
  );
}

/**
 * Todas as fichas que representam o participante.
 *
 * O participante é uma pessoa **do espaço ativo**. A ficha da casa é uma; se ele também tem conta, as fichas que **outras** agendas
 * criaram para ele apontam para a mesma pessoa. Fechar contas olhando só a minha ficha
 * deixaria de fora a dívida que ele mesmo lançou no meu nome, e o acerto sairia errado
 * justamente no caso em que os dois lados usam o sistema.
 */
async function fichasDoParticipante(prisma: PrismaClient, participanteId: string, ctx: Contexto) {
  const participante = await prisma.person.findFirst({
    where: { id: participanteId, spaceId: ctx.espacoId },
    select: { id: true, ...CAMPOS_DO_NOME },
  });

  if (!participante) {
    throw new ErroNaoEncontrado('Pessoa não encontrada');
  }

  if (!participante.userId) {
    return { participante, ids: [participante.id] };
  }

  const vinculadas = await prisma.person.findMany({
    where: { userId: participante.userId },
    select: { id: true },
  });

  return { participante, ids: vinculadas.map((ficha) => ficha.id) };
}

/**
 * As fichas **do próprio usuário** que entram num acerto: a dele no espaço e, no espaço
 * padrão, as que terceiros criaram para ele nas casas deles.
 *
 * De propósito sem as fichas de quem liberou a visão (`fichasVisiveis` as inclui): ver as
 * contas do cônjuge não faz de mim parte delas. Com elas aqui, o cônjuge sumiria da lista de
 * participantes — a ficha dele contaria como minha — e eu poderia quitar em lote uma dívida
 * que é dele com um terceiro.
 */
async function fichasProprias(prisma: PrismaClient, ctx: Contexto): Promise<string[]> {
  const condicoes: Prisma.PersonWhereInput[] = [{ spaceId: ctx.espacoId, userId: ctx.userId }];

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

/** Primeiro instante do mês seguinte: o teto exclusivo do período. */
function fimDoMes(mes: string): Date {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1));
}

/**
 * O saldo em aberto com cada participante, do maior devedor ao maior credor.
 *
 * O fechamento já respondia isto para **uma** pessoa por vez, o que obriga a abrir uma
 * tela por participante para descobrir com quem as contas estão desacertadas — justamente
 * a pergunta que se faz primeiro.
 *
 * O recorte é o mesmo do fechamento: **até** o fim do mês, e não dentro dele. Uma conta de
 * junho que ninguém pagou continua devida em agosto, e ignorá-la mostraria saldo zero com
 * alguém que deve há três meses.
 */
export async function listarSaldos(prisma: PrismaClient, ctx: Contexto, mes: string) {
  const minhasFichas = await fichasProprias(prisma, ctx);

  // As pessoas do espaço, inclusive os outros membros da casa: acertar contas com o cônjuge
  // é o mesmo gesto que acertar com o amigo do rolê.
  const pessoas = await prisma.person.findMany({
    where: { spaceId: ctx.espacoId, id: { notIn: minhasFichas }, anonymizedAt: null },
    select: { id: true, color: true, ...CAMPOS_DO_NOME },
    orderBy: { name: 'asc' },
  });

  if (pessoas.length === 0) return { mes, participantes: [] };

  // Uma consulta só, e o agrupamento em memória: uma por pessoa seria N consultas para
  // responder uma tela, e a lista de pessoas cresce.
  const obrigacoes = await prisma.obligation.findMany({
    where: {
      OR: [{ debtorId: { in: minhasFichas } }, { creditorId: { in: minhasFichas } }],
      status: { in: ['OPEN', 'PARTIAL'] },
      dueDate: { lt: fimDoMes(mes) },
    },
    select: CAMPOS,
  });

  // Da ficha para o participante. Quem tem conta aparece em várias agendas, e todas essas
  // fichas são a mesma pessoa — sem o mapa, a dívida que ele lançou no meu nome ficaria
  // fora do saldo, que é o caso em que os dois lados usam o sistema.
  const comConta = pessoas.filter((pessoa) => pessoa.userId !== null);
  const vinculadas = comConta.length
    ? await prisma.person.findMany({
        where: { userId: { in: comConta.map((pessoa) => pessoa.userId!) } },
        select: { id: true, userId: true },
      })
    : [];

  const participantePorFicha = new Map<string, string>();

  for (const pessoa of pessoas) participantePorFicha.set(pessoa.id, pessoa.id);

  for (const ficha of vinculadas) {
    const dono = comConta.find((pessoa) => pessoa.userId === ficha.userId);

    if (dono && !minhasFichas.includes(ficha.id)) participantePorFicha.set(ficha.id, dono.id);
  }

  const totais = new Map<string, { aReceber: number; aPagar: number; titulos: number }>();

  for (const obrigacao of obrigacoes) {
    const souCredor = obrigacao.creditorId !== null && minhasFichas.includes(obrigacao.creditorId);
    const outraPonta = souCredor ? obrigacao.debtorId : obrigacao.creditorId;
    const participanteId = outraPonta ? participantePorFicha.get(outraPonta) : undefined;

    // Contraparte nula é a instituição do cartão, não uma pessoa; ficha de fora da agenda
    // não é participante deste usuário.
    if (!participanteId) continue;

    const saida = paraSaida(obrigacao, minhasFichas);
    const restante = paraCentavos(saida.restante);

    if (restante <= 0) continue;

    const atual = totais.get(participanteId) ?? { aReceber: 0, aPagar: 0, titulos: 0 };

    if (souCredor) atual.aReceber += restante;
    else atual.aPagar += restante;

    atual.titulos += 1;
    totais.set(participanteId, atual);
  }

  const participantes = pessoas
    .map((pessoa) => {
      const total = totais.get(pessoa.id) ?? { aReceber: 0, aPagar: 0, titulos: 0 };

      return {
        id: pessoa.id,
        nome: nomeDaFicha(pessoa, ctx.userId),
        cor: pessoa.color,
        temConta: pessoa.userId !== null,
        aReceber: deCentavos(total.aReceber),
        aPagar: deCentavos(total.aPagar),
        saldo: deCentavos(total.aReceber - total.aPagar),
        titulos: total.titulos,
      };
    })
    // Do maior credor ao maior devedor: quem tem saldo zero é quem não exige nada, e vai
    // para o fim sem sumir — ele existe na agenda e a lista precisa dizer que está quite.
    .sort(
      (a, b) =>
        paraCentavos(b.saldo) - paraCentavos(a.saldo) || a.nome.localeCompare(b.nome, 'pt-BR'),
    );

  return { mes, participantes };
}

/**
 * O que há para acertar com um participante até o fim de um mês.
 *
 * O recorte é **até** o mês, e não dentro dele: uma conta de junho que ninguém pagou
 * continua devida em agosto, e um fechamento que a ignorasse produziria um acerto que não
 * acerta nada — a dívida velha seguiria pendurada, invisível, para sempre.
 */
export async function obterDadosFechamento(
  prisma: PrismaClient,
  ctx: Contexto,
  participanteId: string,
  mes: string,
) {
  // O número vem do espaço: dois membros fechando contas na mesma casa precisam de uma
  // sequência só, senão a casa teria dois "fechamento nº 7".
  const [{ participante, ids: idsDoParticipante }, minhasFichas, espaco, autores] =
    await Promise.all([
      fichasDoParticipante(prisma, participanteId, ctx),
      fichasProprias(prisma, ctx),
      prisma.space.findUniqueOrThrow({
        where: { id: ctx.espacoId },
        select: { nextSettlementNumber: true },
      }),
      autoresVisiveis(prisma, ctx),
    ]);

  // A agenda tem autor: a de outro membro, sem visão liberada, não aparece aqui.
  const agenda = await prisma.settlementSchedule.findFirst({
    where: { personId: participanteId, spaceId: ctx.espacoId, ownerId: { in: autores } },
    select: { active: true, dayOfMonth: true, lastMonth: true },
  });

  const obrigacoes = await prisma.obligation.findMany({
    where: {
      // As duas pontas, nos dois sentidos. Sem isso o fechamento seria de um lado só.
      OR: [
        { debtorId: { in: idsDoParticipante }, creditorId: { in: minhasFichas } },
        { debtorId: { in: minhasFichas }, creditorId: { in: idsDoParticipante } },
      ],
      status: { in: ['OPEN', 'PARTIAL'] },
      dueDate: { lt: fimDoMes(mes) },
    },
    select: CAMPOS,
    orderBy: [{ dueDate: 'asc' }, { description: 'asc' }],
  });

  const origens = await origensNoCartao(prisma, obrigacoes);
  const [deEscrita, decisoras] = await Promise.all([
    fichasPara(prisma, ctx, 'escrita'),
    decisorasPara(prisma, ctx),
  ]);
  // O familiar vê o detalhe do acerto, mas o vencimento do cartão alheio continua do titular.
  const lancamentos = await aplicarResumoDoFamiliar(
    prisma,
    ctx,
    obrigacoes.map((obrigacao) => ({
      ...paraSaida(obrigacao, minhasFichas, origens, deEscrita, ctx.userId, decisoras),
      aguardandoConfirmacao: aguardaConfirmacao(obrigacao, ctx.userId),
      restanteNoAcerto: deCentavos(restanteNoAcertoEmCentavos(obrigacao)),
    })),
  );
  const aReceber = lancamentos.filter((item) => item.direcao === 'RECEIVABLE');
  const aPagar = lancamentos.filter((item) => item.direcao === 'PAYABLE');

  // O que conta é o **restante**, não o valor cheio: um título pago pela metade entra no
  // acerto pela metade que falta, senão o saldo cobraria duas vezes o que já foi pago. E o
  // restante desconta o que foi declarado e espera confirmação (EXP-025), como a quitação.
  const totalAReceber = somarCentavos(aReceber.map((item) => paraCentavos(item.restanteNoAcerto)));
  const totalAPagar = somarCentavos(aPagar.map((item) => paraCentavos(item.restanteNoAcerto)));

  return {
    participante: {
      id: participante.id,
      nome: nomeDaFicha(participante, ctx.userId),
      temConta: participante.userId !== null,
    },
    mes,
    proximoNumero: espaco.nextSettlementNumber,
    aReceber,
    aPagar,
    totalAReceber: deCentavos(totalAReceber),
    totalAPagar: deCentavos(totalAPagar),
    saldo: deCentavos(totalAReceber - totalAPagar),
    totaisPorCartao: totaisPorCartao(lancamentos),
    agenda: paraSaidaDaAgenda(agenda),
  };
}

/**
 * Quanto o acerto tem de cada cartão, para o resumo dizer de onde o valor vem.
 *
 * Quem racha o cartão com alguém acerta o mês olhando a fatura: "o que é do Nubank" é a
 * pergunta que se faz antes de conferir linha por linha. Um total único obriga a somar as
 * compras à mão para chegar nesse número.
 *
 * Só o que veio de cartão entra — lançamento à mão e rateio de rolê não têm cartão, e
 * inventar um grupo "outros" aqui repetiria o total que já está logo acima.
 */
function totaisPorCartao(
  lancamentos: {
    cartaoId: string | null;
    cartao: string | null;
    cartaoCor: string | null;
    restanteNoAcerto: string;
  }[],
) {
  const porCartao = new Map<string, { nome: string; cor: string | null; valores: number[] }>();

  for (const lancamento of lancamentos) {
    if (!lancamento.cartaoId) continue;

    const atual = porCartao.get(lancamento.cartaoId) ?? {
      nome: lancamento.cartao!,
      cor: lancamento.cartaoCor,
      valores: [],
    };

    atual.valores.push(paraCentavos(lancamento.restanteNoAcerto));
    porCartao.set(lancamento.cartaoId, atual);
  }

  return [...porCartao.entries()]
    .map(([cartaoId, dados]) => ({
      cartaoId,
      nome: dados.nome,
      cor: dados.cor,
      total: deCentavos(somarCentavos(dados.valores)),
    }))
    .sort((a, b) => paraCentavos(b.total) - paraCentavos(a.total));
}

/**
 * Os fechamentos já feitos, do mais recente ao mais antigo.
 *
 * Os itens vêm da cópia gravada no dia, e não das obrigações: o título pode ter sido
 * editado depois, e o papel assinado precisa continuar batendo com o que foi assinado.
 */
export async function listarHistorico(
  prisma: PrismaClient,
  ctx: Contexto,
  participanteId?: string,
) {
  // O fechamento tem autor: cada membro vê os que fez e os de quem liberou a visão.
  const fechamentos = await prisma.participantSettlement.findMany({
    where: {
      spaceId: ctx.espacoId,
      ownerId: { in: await autoresVisiveis(prisma, ctx) },
      ...(participanteId ? { personId: participanteId } : {}),
    },
    select: {
      id: true,
      number: true,
      month: true,
      personId: true,
      person: { select: CAMPOS_DO_NOME },
      totalReceivable: true,
      totalPayable: true,
      balance: true,
      settledAt: true,
      adjustmentId: true,
      entries: {
        select: { obligationId: true, description: true, amount: true, receivable: true },
      },
    },
    orderBy: { number: 'desc' },
  });

  // O apelido não é copiado para o papel: ele vale retroativamente, e o que a pessoa
  // reconhece é o nome de hoje. Resolvido pela obrigação de origem, que pode ter sumido —
  // nesse caso o item fica só com a descrição gravada.
  const obrigacoes = await prisma.obligation.findMany({
    where: {
      id: {
        in: fechamentos.flatMap((fechamento) =>
          fechamento.entries.map((item) => item.obligationId),
        ),
      },
    },
    select: { id: true, originType: true, originId: true },
  });

  const origens = await origensNoCartao(prisma, obrigacoes);
  const apelidoDaObrigacao = new Map(
    obrigacoes.map((obrigacao) => [
      obrigacao.id,
      (obrigacao.originId ? origens.get(obrigacao.originId)?.apelido : null) ?? null,
    ]),
  );

  return fechamentos.map((fechamento) => ({
    id: fechamento.id,
    numero: fechamento.number,
    mes: fechamento.month.trim(),
    participanteId: fechamento.personId,
    participante: nomeDaFicha(fechamento.person, ctx.userId),
    totalAReceber: fechamento.totalReceivable.toString(),
    totalAPagar: fechamento.totalPayable.toString(),
    saldo: fechamento.balance.toString(),
    fechadoEm: fechamento.settledAt,
    itens: fechamento.entries.map((item) => ({
      descricao: item.description,
      apelido: apelidoDaObrigacao.get(item.obligationId) ?? null,
      valor: item.amount.toString(),
      aReceber: item.receivable,
    })),
    acertoId: fechamento.adjustmentId,
  }));
}

/**
 * Quita em lote os títulos escolhidos e, se sobrar diferença, lança o acerto.
 *
 * Tudo em uma transação: um fechamento que baixasse metade dos títulos e falhasse no
 * acerto deixaria a conta em um estado que ninguém sabe desfazer — e o número do
 * fechamento já teria sido consumido.
 */
export async function quitarFechamento(
  prisma: PrismaClient,
  ctx: Contexto,
  participanteId: string,
  dados: QuitarFechamento,
) {
  const { ids: idsDoParticipante } = await fichasDoParticipante(prisma, participanteId, ctx);
  const minhasFichas = await fichasProprias(prisma, ctx);

  const selecionados = await prisma.obligation.findMany({
    where: {
      id: { in: dados.lancamentosIds },
      OR: [
        { debtorId: { in: idsDoParticipante }, creditorId: { in: minhasFichas } },
        { debtorId: { in: minhasFichas }, creditorId: { in: idsDoParticipante } },
      ],
      status: { in: ['OPEN', 'PARTIAL'] },
    },
    select: CAMPOS,
  });

  // Recusar em vez de quitar o que deu para achar: um id que não é deste participante, ou
  // que já foi quitado noutra aba, muda o saldo — e o acerto sairia de um total que a
  // pessoa não viu na tela.
  if (selecionados.length !== dados.lancamentosIds.length) {
    throw new ErroDeRegra('Algum lançamento selecionado mudou. Recarregue o fechamento');
  }

  // Visão é só visão, e quem está fora da casa só lê: no espaço padrão o acerto mostra a
  // dívida que o amigo lançou na casa dele, mas quitá-la é escrever numa casa da qual não
  // participo. Quem quita lá é quem está lá.
  const deEscrita = await fichasPara(prisma, ctx, 'escrita');
  const deOutraCasa = selecionados.some(
    (obrigacao) =>
      !(
        (obrigacao.debtorId !== null && deEscrita.includes(obrigacao.debtorId)) ||
        (obrigacao.creditorId !== null && deEscrita.includes(obrigacao.creditorId))
      ),
  );

  if (deOutraCasa) {
    throw new ErroDeRegra(
      'Há lançamento de outra casa na seleção. Ele só pode ser quitado por quem está nela',
    );
  }

  return prisma.$transaction(async (tx) => {
    // Duplo clique em "Confirmar fechamento" (INI-001): os dois pedidos leram os mesmos
    // títulos abertos fora da transação e cada um gravava o pagamento inteiro e o próprio
    // acerto. Travar os títulos e relê-los aqui dentro faz o segundo esperar o primeiro e
    // enxergar o que ele gravou. A trava segue a ordem do sistema (`lib/travas.ts`): o grupo
    // dos títulos de despesa de grupo e depois os títulos, em ordem de id — a mesma da baixa
    // e do fechamento do grupo, para os três fazerem fila sem deadlock.
    await travarParaPagamento(tx, dados.lancamentosIds);

    const relidos = await tx.obligation.findMany({
      where: { id: { in: dados.lancamentosIds }, status: { in: ['OPEN', 'PARTIAL'] } },
      select: CAMPOS,
    });

    // O título que o outro pedido quitou já não está aberto: a tela estava velha, e o saldo
    // que a pessoa viu não é mais o que seria acertado.
    if (relidos.length !== selecionados.length) {
      throw new ErroDeRegra('Algum lançamento selecionado mudou. Recarregue o fechamento');
    }

    // A dívida minha com outra conta que eu já declarei por inteiro não tem o que quitar: só
    // espera a confirmação de quem recebe (EXP-025). A tela não a oferece
    // (`aguardandoConfirmacao`), e se vier mesmo assim fica de fora — recusar tudo por causa
    // dela prendia a pessoa num "mudou" que voltava a cada recarga.
    const atuais = relidos.filter((obrigacao) => !aguardaConfirmacao(obrigacao, ctx.userId));

    if (atuais.length === 0) {
      throw new ErroDeRegra(
        'Os lançamentos selecionados já foram declarados como pagos e aguardam a confirmação de quem recebe',
      );
    }

    // `increment` e não ler-somar-gravar: dois fechamentos simultâneos receberiam o mesmo
    // número, e dois papéis diferentes passariam a se chamar "fechamento nº 7". A sequência
    // é do espaço, como o único `(spaceId, number)` exige.
    const { nextSettlementNumber } = await tx.space.update({
      where: { id: ctx.espacoId },
      data: { nextSettlementNumber: { increment: 1 } },
      select: { nextSettlementNumber: true },
    });

    const numero = nextSettlementNumber - 1;
    const observacao = observacaoDaQuitacao(numero, dados.mes);

    // Calculado antes de gravar: é o que cada título soma ao acerto, descontado o que já foi
    // pago ou declarado. É também o valor que vai para o papel.
    const restantes = new Map(
      atuais.map((obrigacao) => [obrigacao.id, restanteNoAcertoEmCentavos(obrigacao)]),
    );

    for (const obrigacao of atuais) {
      // A mesma regra da baixa avulsa: quitar uma dívida **minha** com quem tem conta
      // continua dependendo da palavra de quem recebe. O fechamento organiza o acerto,
      // não dá ao devedor um atalho para dar a própria dívida por paga.
      const confirmado = nasceConfirmado(obrigacao, ctx.userId);

      // Quem recebe confirma o que o devedor já declarou, em vez de gravar outro pagamento
      // por cima (EXP-025) — o que `quitarNoFechamento` do grupo já fazia.
      if (confirmado) {
        for (const pagamento of obrigacao.payments.filter((item) => !item.confirmed)) {
          await confirmarPagamento(tx, pagamento.id, obrigacao.id);
        }
      }

      const restante = restantes.get(obrigacao.id)!;

      if (restante <= 0) continue;

      await registrarPagamento(tx, obrigacao.id, {
        valor: deCentavos(restante),
        pagoEm: dados.dataDaQuitacao,
        observacao,
        confirmed: confirmado,
      });
    }

    // Os valores do dia, para o registro. Calculados uma vez só e reaproveitados no acerto:
    // recalcular no meio da transação abriria espaço para os dois números divergirem.
    const itens = atuais.map((obrigacao) => ({
      obligationId: obrigacao.id,
      description: obrigacao.description,
      amount: deCentavos(restantes.get(obrigacao.id)!),
      receivable: obrigacao.creditorId !== null && minhasFichas.includes(obrigacao.creditorId),
    }));

    const totalAReceber = somarCentavos(
      itens.filter((item) => item.receivable).map((item) => paraCentavos(item.amount)),
    );
    const totalAPagar = somarCentavos(
      itens.filter((item) => !item.receivable).map((item) => paraCentavos(item.amount)),
    );
    const saldo = totalAReceber - totalAPagar;

    let acertoId: string | null = null;

    if (dados.novoTitulo) {
      if (saldo !== 0) {
        const minhaFicha = await fichaNoEspaco(tx, ctx);

        // O saldo positivo vira um a receber do participante; o negativo, um a pagar meu.
        // O valor é sempre absoluto: quem é devedor e quem é credor está nos dois campos,
        // e um valor negativo faria a mesma informação existir em dois lugares.
        const acerto = await tx.obligation.create({
          data: {
            ...(saldo > 0
              ? { creditorId: minhaFicha.id, debtorId: participanteId }
              : { debtorId: minhaFicha.id, creditorId: participanteId }),
            description: dados.novoTitulo.descricao || descricaoDoAcerto(numero, dados.mes),
            amount: deCentavos(Math.abs(saldo)),
            dueDate: dados.novoTitulo.vencimento,
            paymentMethod: dados.novoTitulo.formaDePagamento,
            originType: 'MANUAL',
          },
          select: { id: true },
        });

        acertoId = acerto.id;
      }
    }

    // O registro do fechamento, com os títulos como estavam hoje. As descrições e os
    // valores são cópias de propósito: o título pode ser editado depois, e o papel
    // assinado precisa continuar batendo com o que foi assinado.
    await tx.participantSettlement.create({
      data: {
        ownerId: ctx.userId,
        spaceId: ctx.espacoId,
        personId: participanteId,
        number: numero,
        month: dados.mes,
        totalReceivable: deCentavos(totalAReceber),
        totalPayable: deCentavos(totalAPagar),
        balance: deCentavos(saldo),
        adjustmentId: acertoId,
        settledAt: dados.dataDaQuitacao,
        entries: { createMany: { data: itens } },
      },
    });

    // A agenda avança para o mês fechado, e para de cobrar este acerto. `updateMany` para
    // não falhar quando não há agenda: a maioria dos fechamentos é avulsa.
    await tx.settlementSchedule.updateMany({
      where: { personId: participanteId, spaceId: ctx.espacoId, ownerId: ctx.userId },
      data: { lastMonth: dados.mes },
    });

    return { numero, quitados: atuais.length, acertoId };
  });
}
