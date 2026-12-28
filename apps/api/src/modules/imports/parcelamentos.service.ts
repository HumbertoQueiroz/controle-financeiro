import type { PrismaClient } from '@prisma/client';
import { deCentavos, paraCentavos } from '@controle/shared';
import { ErroDeRegra, ErroNaoEncontrado } from '../../lib/erros.js';
import type { Contexto } from '../../lib/contexto.js';
import { CAMPOS_DO_NOME, nomeDaFicha } from '../../lib/nome-da-ficha.js';
import {
  cancelarCota,
  filtroDeCartoesVisiveis,
  sincronizarRateio,
} from '../cards/faturas.service.js';

const CAMPOS = {
  id: true,
  description: true,
  amount: true,
  installments: true,
  firstNumber: true,
  responsiblePersonId: true,
  card: { select: { id: true, name: true } },
  responsible: { select: { name: true } },
  entries: {
    select: {
      id: true,
      installmentNumber: true,
      amount: true,
      projected: true,
      invoice: { select: { referenceMonth: true, status: true } },
    },
    orderBy: { installmentNumber: 'asc' as const },
  },
} as const;

/**
 * Onde o parcelamento está: a parcela atual e quantas já foram pagas.
 *
 * São duas perguntas diferentes. A **atual** é a última que o banco já cobrou — a que veio
 * no extrato. **Paga** é a que saiu do bolso: fatura quitada, ou, na compra repassada, a cota
 * com baixa. A 3ª de 3 numa fatura que ainda vai vencer é a atual, mas não está paga, e
 * contá-la como paga zerava o "falta" de uma conta ainda por pagar.
 *
 * As anteriores à primeira lançada aqui contam como cobradas e pagas: um parcelamento que
 * entrou no sistema na 3ª já teve a 1ª e a 2ª pagas antes, fora do sistema.
 */
function situacao(
  parcelamento: { firstNumber: number; installments: number },
  parcelas: { numero: number | null; projetada: boolean; paga: boolean }[],
) {
  const anteriores = Math.max(parcelamento.firstNumber - 1, 0);
  const cobradas = parcelas.filter((parcela) => !parcela.projetada);
  const atual = Math.max(anteriores, ...cobradas.map((parcela) => parcela.numero ?? 0));
  const pagas = anteriores + cobradas.filter((parcela) => parcela.paga).length;

  return {
    parcelaAtual: Math.min(atual, parcelamento.installments),
    parcelasPagas: Math.min(pagas, parcelamento.installments),
  };
}

/**
 * Lista os parcelamentos do usuário.
 *
 * Cada parcelamento traz o cartão em que foi passado e cada parcela traz o mês da fatura
 * em que caiu — as duas informações que faltam quando se olha um lançamento solto e não se
 * sabe de onde ele veio nem quanto ainda falta.
 */
export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const parcelamentos = await prisma.installment.findMany({
    where: { card: await filtroDeCartoesVisiveis(prisma, ctx, 'leitura') },
    select: CAMPOS,
    orderBy: { createdAt: 'desc' },
  });

  const proprios = parcelamentos.map((parcelamento) => {
    const valorDaParcela = paraCentavos(parcelamento.amount.toString());
    const parcelas = parcelamento.entries.map((parcela) => ({
      id: parcela.id,
      numero: parcela.installmentNumber,
      fatura: parcela.invoice.referenceMonth.trim(),
      valor: deCentavos(paraCentavos(parcela.amount.toString())),
      projetada: parcela.projected,
      // Para o titular, paga é a parcela de fatura quitada.
      paga: !parcela.projected && parcela.invoice.status === 'PAID',
    }));
    const { parcelaAtual, parcelasPagas } = situacao(parcelamento, parcelas);

    return {
      id: parcelamento.id,
      descricao: parcelamento.description,
      valorDaParcela: deCentavos(valorDaParcela),
      valorTotal: deCentavos(valorDaParcela * parcelamento.installments),
      quantidadeDeParcelas: parcelamento.installments,
      cartaoId: parcelamento.card.id,
      cartao: parcelamento.card.name,
      responsavelPessoaId: parcelamento.responsiblePersonId,
      responsavel: parcelamento.responsible?.name ?? null,
      parcelaAtual,
      parcelasPagas,
      restante: deCentavos(valorDaParcela * Math.max(parcelamento.installments - parcelasPagas, 0)),
      parcelas,
      somenteLeitura: false,
    };
  });

  return [...proprios, ...(await parcelamentosNoCartaoDeOutro(prisma, ctx, proprios))];
}

/**
 * As compras parceladas que são suas no cartão de outra pessoa da casa.
 *
 * O cartão não é seu, e a lista de cima só enxerga cartão visível: sem isto, a Diene não via
 * em Parcelamentos as compras parceladas que fez no cartão do Humberto, embora elas estejam
 * nas contas a pagar dela. Entra só o que tem cota **na sua ficha**, com o **valor da sua
 * cota** — a parte dos outros e a fatura do titular continuam fora, como no resto do resumo.
 * Vem só para leitura: quem paga e as parcelas futuras são decisão do titular.
 */
async function parcelamentosNoCartaoDeOutro(
  prisma: PrismaClient,
  ctx: Contexto,
  jaListados: { id: string }[],
) {
  const ficha = await prisma.person.findFirst({
    where: { userId: ctx.userId, spaceId: ctx.espacoId },
    select: { id: true },
  });

  if (!ficha) return [];

  const parcelamentos = await prisma.installment.findMany({
    where: {
      id: { notIn: jaListados.map((item) => item.id) },
      card: { spaceId: ctx.espacoId },
      entries: { some: { cotas: { some: { personId: ficha.id } } } },
    },
    select: {
      id: true,
      description: true,
      installments: true,
      firstNumber: true,
      card: { select: { id: true, name: true, ownerUserId: true } },
      entries: {
        select: {
          id: true,
          installmentNumber: true,
          projected: true,
          invoice: { select: { referenceMonth: true } },
          cotas: { where: { personId: ficha.id }, select: { id: true, amount: true } },
        },
        orderBy: { installmentNumber: 'asc' as const },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (parcelamentos.length === 0) return [];

  // Para quem usa o cartão, paga é a cota com baixa na conta dela — a fatura do titular pode
  // estar quitada sem que ela tenha acertado com ele, e o contrário também.
  const quitadas = await prisma.obligation.findMany({
    where: {
      debtorId: ficha.id,
      originType: 'CARD_ENTRY',
      status: 'SETTLED',
      originId: {
        in: parcelamentos.flatMap((item) =>
          item.entries.flatMap((parcela) => parcela.cotas.map((cota) => cota.id)),
        ),
      },
    },
    select: { originId: true },
  });
  const cotasQuitadas = new Set(quitadas.map((obrigacao) => obrigacao.originId));

  const titulares = await prisma.person.findMany({
    where: {
      spaceId: ctx.espacoId,
      userId: { in: [...new Set(parcelamentos.map((item) => item.card.ownerUserId))] },
    },
    select: CAMPOS_DO_NOME,
  });
  const nomeDoTitular = new Map(
    titulares.map((titular) => [titular.userId, nomeDaFicha(titular, ctx.userId)]),
  );

  return parcelamentos.map((parcelamento) => {
    // Só as parcelas em que você tem cota: o "Não fui eu" aceito tira a cota de uma delas.
    const suas = parcelamento.entries.filter((parcela) => parcela.cotas.length > 0);
    const valorDe = (parcela: (typeof suas)[number]) =>
      paraCentavos(parcela.cotas[0]!.amount.toString());
    const valorDaParcela = valorDe(suas[0]!);
    const parcelas = suas.map((parcela) => ({
      id: parcela.id,
      numero: parcela.installmentNumber,
      fatura: parcela.invoice.referenceMonth.trim(),
      valor: deCentavos(valorDe(parcela)),
      projetada: parcela.projected,
      paga: cotasQuitadas.has(parcela.cotas[0]!.id),
    }));
    const { parcelaAtual, parcelasPagas } = situacao(parcelamento, parcelas);
    const titular = nomeDoTitular.get(parcelamento.card.ownerUserId);

    return {
      id: parcelamento.id,
      descricao: parcelamento.description,
      valorDaParcela: deCentavos(valorDaParcela),
      valorTotal: deCentavos(valorDaParcela * parcelamento.installments),
      quantidadeDeParcelas: parcelamento.installments,
      cartaoId: parcelamento.card.id,
      cartao: titular ? `${parcelamento.card.name} de ${titular}` : parcelamento.card.name,
      // Nulo cai em "Meus" no filtro da tela: a compra é sua.
      responsavelPessoaId: null,
      responsavel: null,
      parcelaAtual,
      parcelasPagas,
      restante: deCentavos(valorDaParcela * Math.max(parcelamento.installments - parcelasPagas, 0)),
      parcelas,
      somenteLeitura: true,
    };
  });
}

/**
 * Troca o responsável de um parcelamento inteiro.
 *
 * Vale para todas as parcelas, inclusive as futuras: se a compra era do Bruno, todas as
 * doze são dele. Corrigir uma a uma seria trabalho repetido e abriria espaço para metade
 * ficar num responsável e metade em outro.
 */
export async function trocarResponsavel(
  prisma: PrismaClient,
  id: string,
  ctx: Contexto,
  pessoaId: string | null,
) {
  const parcelamento = await prisma.installment.findFirst({
    where: { id, card: await filtroDeCartoesVisiveis(prisma, ctx, 'escrita') },
    select: { id: true, entries: { select: { id: true, amount: true } } },
  });

  if (!parcelamento) {
    throw new ErroNaoEncontrado('Parcelamento não encontrado');
  }

  if (pessoaId) {
    const pessoa = await prisma.person.findFirst({
      where: { id: pessoaId, spaceId: ctx.espacoId },
      select: { id: true },
    });

    if (!pessoa) {
      throw new ErroNaoEncontrado('Pessoa não encontrada');
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.installment.update({
      where: { id },
      data: { responsiblePersonId: pessoaId },
    });

    // Cada parcela tem o próprio "a receber": trocar o responsável precisa refazer todos,
    // senão o antigo continuaria devendo as parcelas que ainda não venceram.
    //
    // O responsável do parcelamento é dono da parcela **inteira**: uma cota do valor cheio.
    // As cotas antigas são canceladas antes de apagadas, senão sobraria cobrança órfã
    // apontando para uma cota que já não existe.
    for (const parcela of parcelamento.entries) {
      const antigas = await tx.entryShare.findMany({
        where: { entryId: parcela.id },
        select: { id: true },
      });

      for (const cota of antigas) {
        await cancelarCota(tx, cota.id);
        await tx.entryShare.delete({ where: { id: cota.id } });
      }

      if (pessoaId) {
        await tx.entryShare.create({
          data: { entryId: parcela.id, personId: pessoaId, amount: parcela.amount },
        });
      }

      await sincronizarRateio(tx, parcela.id);
    }
  });

  return { ok: true };
}

/**
 * Remove o parcelamento e as parcelas que ainda não apareceram em extrato.
 *
 * As que já vieram do banco ficam: elas são fato consumado, e apagá-las mudaria o total de
 * faturas passadas.
 */
export async function excluir(prisma: PrismaClient, id: string, ctx: Contexto) {
  const parcelamento = await prisma.installment.findFirst({
    where: { id, card: await filtroDeCartoesVisiveis(prisma, ctx, 'escrita') },
    select: { id: true, entries: { select: { id: true, projected: true, invoiceId: true } } },
  });

  if (!parcelamento) {
    throw new ErroNaoEncontrado('Parcelamento não encontrado');
  }

  const projetadas = parcelamento.entries.filter((parcela) => parcela.projected);

  if (projetadas.length === 0) {
    throw new ErroDeRegra('Todas as parcelas já apareceram em extrato e não podem ser removidas');
  }

  const { sincronizarFatura } = await import('../cards/faturas.service.js');

  await prisma.$transaction(async (tx) => {
    await tx.obligation.deleteMany({
      where: { originType: 'CARD_ENTRY', originId: { in: projetadas.map((p) => p.id) } },
    });

    await tx.invoiceEntry.deleteMany({ where: { id: { in: projetadas.map((p) => p.id) } } });

    for (const faturaId of new Set(projetadas.map((p) => p.invoiceId))) {
      await sincronizarFatura(tx, faturaId);
    }

    await tx.installment.delete({ where: { id } });
  });

  return { ok: true, parcelasRemovidas: projetadas.length };
}
