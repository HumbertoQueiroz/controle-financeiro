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
      invoice: { select: { referenceMonth: true } },
    },
    orderBy: { installmentNumber: 'asc' as const },
  },
} as const;

/**
 * Quantas parcelas já foram cobradas.
 *
 * As anteriores à primeira lançada aqui contam: um parcelamento que entrou no sistema na 3ª
 * de 3 já teve a 1ª e a 2ª cobradas antes, e contar só o que veio no extrato mostrava
 * "1 de 3" e duas parcelas faltando numa compra que já terminou.
 */
function parcelasPagas(
  parcelamento: { firstNumber: number; installments: number },
  vindasNoExtrato: number,
) {
  return Math.min(
    Math.max(parcelamento.firstNumber - 1, 0) + vindasNoExtrato,
    parcelamento.installments,
  );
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
    // "Paga" aqui é a parcela que já apareceu num extrato de verdade; a projetada ainda
    // não aconteceu, e contá-la faria o restante parecer menor do que é.
    const pagas = parcelasPagas(
      parcelamento,
      parcelamento.entries.filter((parcela) => !parcela.projected).length,
    );

    return {
      id: parcelamento.id,
      descricao: parcelamento.description,
      valorDaParcela: parcelamento.amount.toString(),
      valorTotal: deCentavos(valorDaParcela * parcelamento.installments),
      quantidadeDeParcelas: parcelamento.installments,
      cartaoId: parcelamento.card.id,
      cartao: parcelamento.card.name,
      responsavelPessoaId: parcelamento.responsiblePersonId,
      responsavel: parcelamento.responsible?.name ?? null,
      parcelasPagas: pagas,
      restante: deCentavos(valorDaParcela * Math.max(parcelamento.installments - pagas, 0)),
      parcelas: parcelamento.entries.map((parcela) => ({
        id: parcela.id,
        numero: parcela.installmentNumber,
        fatura: parcela.invoice.referenceMonth.trim(),
        valor: parcela.amount.toString(),
        projetada: parcela.projected,
      })),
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
          cotas: { where: { personId: ficha.id }, select: { amount: true } },
        },
        orderBy: { installmentNumber: 'asc' as const },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (parcelamentos.length === 0) return [];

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
    const pagas = parcelasPagas(parcelamento, suas.filter((parcela) => !parcela.projected).length);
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
      parcelasPagas: pagas,
      restante: deCentavos(valorDaParcela * Math.max(parcelamento.installments - pagas, 0)),
      parcelas: suas.map((parcela) => ({
        id: parcela.id,
        numero: parcela.installmentNumber,
        fatura: parcela.invoice.referenceMonth.trim(),
        valor: deCentavos(valorDe(parcela)),
        projetada: parcela.projected,
      })),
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
