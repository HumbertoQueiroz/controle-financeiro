import type { PrismaClient } from '@prisma/client';
import type { DefinirFornecedor } from '@controle/shared';
import { paraCentavos } from '@controle/shared';
import { ErroNaoEncontrado } from '../../lib/erros.js';
import { normalizarDescricao } from '../../lib/dedupe.js';
import { autoresVisiveis, type Contexto } from '../../lib/contexto.js';

/**
 * Quanto dois valores podem diferir e ainda serem "a mesma compra de sempre".
 *
 * Relativa **e** com piso. Só relativa, uma compra de R$ 3 exigiria bater em 75 centavos —
 * absurdo para o refrigerante que às vezes custa 9 e às vezes 12. Só absoluta, uma compra de
 * R$ 3.000 aceitaria qualquer coisa dentro de R$ 3 e nunca casaria com nada.
 */
const TOLERANCIA_RELATIVA = 0.25;
const TOLERANCIA_MINIMA_EM_CENTAVOS = 300;

function valoresProximos(a: number, b: number): boolean {
  const folga = Math.max(
    TOLERANCIA_MINIMA_EM_CENTAVOS,
    Math.round(Math.max(a, b) * TOLERANCIA_RELATIVA),
  );

  return Math.abs(a - b) <= folga;
}

/**
 * O que já se sabe sobre cada fornecedor do espaço, indexado pela descrição normalizada.
 *
 * Fornecedor é cadastro da casa: o apelido "Mercado do bairro" que um membro deu vale para
 * a fatura de todos — é o mesmo lugar, e renomeá-lo duas vezes seria trabalho repetido.
 */
export async function carregarFornecedores(prisma: PrismaClient, ctx: Pick<Contexto, 'espacoId'>) {
  const fornecedores = await prisma.merchant.findMany({
    where: { spaceId: ctx.espacoId },
    select: { descriptionKey: true, nickname: true, categoryId: true },
  });

  return new Map(fornecedores.map((fornecedor) => [fornecedor.descriptionKey, fornecedor]));
}

/**
 * O padrão já usado para uma compra deste fornecedor com este valor.
 *
 * A classificação de um fornecedor **depende do valor**, e é isso que uma sugestão por
 * descrição sozinha erra: no mesmo bar, R$ 10 é o refrigerante de sempre e R$ 180 é o
 * jantar de aniversário. Sugerir a categoria do jantar para o refrigerante faz a pessoa
 * desmarcar a sugestão — e uma sugestão que se desmarca é pior que nenhuma.
 *
 * Entre as compras anteriores do mesmo fornecedor, vence a de **valor mais próximo** dentro
 * da tolerância. Fora dela, cai na categoria padrão do fornecedor, se houver: é o que a
 * pessoa disse que aquele lugar é, independente do valor.
 */
export async function sugestoesPorFornecedor(prisma: PrismaClient, ctx: Contexto) {
  // As compras anteriores são dado com autor: o histórico que alimenta a sugestão é só o
  // dos cartões que o pedinte vê por inteiro, senão a sugestão vazaria o que o outro gastou.
  const autores = await autoresVisiveis(prisma, ctx);
  const [classificados, fornecedores] = await Promise.all([
    prisma.invoiceEntry.findMany({
      where: {
        invoice: { card: { spaceId: ctx.espacoId, ownerUserId: { in: autores } } },
        OR: [{ categoryId: { not: null } }, { cotas: { some: {} } }],
      },
      select: {
        description: true,
        amount: true,
        categoryId: true,
        cotas: { select: { personId: true }, take: 1 },
        category: { select: { archived: true } },
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    carregarFornecedores(prisma, ctx),
  ]);

  const porChave = new Map<
    string,
    { valor: number; categoriaId: string | null; responsavelPessoaId: string | null }[]
  >();

  for (const lancamento of classificados) {
    const chave = normalizarDescricao(lancamento.description);
    const anteriores = porChave.get(chave) ?? [];

    anteriores.push({
      // Categoria arquivada não sugere: seria oferecer de volta o que a pessoa tirou das
      // listas de propósito.
      categoriaId: lancamento.category?.archived ? null : lancamento.categoryId,
      // Só a cota única serve de sugestão: uma compra rateada entre três não tem "o
      // responsável", e escolher um deles seria inventar.
      responsavelPessoaId: lancamento.cotas.length === 1 ? lancamento.cotas[0]!.personId : null,
      valor: paraCentavos(lancamento.amount.toString()),
    });

    porChave.set(chave, anteriores);
  }

  return function sugerir(descricao: string, valor: string) {
    const chave = normalizarDescricao(descricao);
    const fornecedor = fornecedores.get(chave);
    const emCentavos = paraCentavos(valor);
    const anteriores = porChave.get(chave) ?? [];

    const proximas = anteriores
      .filter((anterior) => valoresProximos(anterior.valor, emCentavos))
      .sort((a, b) => Math.abs(a.valor - emCentavos) - Math.abs(b.valor - emCentavos));

    const maisProxima = proximas[0];

    return {
      apelido: fornecedor?.nickname ?? null,
      // A ordem importa: o padrão de uma compra de valor parecido é mais específico que o
      // padrão do fornecedor inteiro, e por isso vem primeiro.
      categoriaSugerida: maisProxima?.categoriaId ?? fornecedor?.categoryId ?? null,
      responsavelSugerido: maisProxima?.responsavelPessoaId ?? null,
      /** Verdadeiro quando a sugestão veio de uma compra de valor parecido, e não do padrão. */
      porValorParecido: Boolean(maisProxima?.categoriaId || maisProxima?.responsavelPessoaId),
    };
  };
}

/** Os fornecedores que já apareceram nas faturas, com o que se sabe de cada um. */
export async function listar(prisma: PrismaClient, ctx: Contexto) {
  const autores = await autoresVisiveis(prisma, ctx);
  const lancamentos = await prisma.invoiceEntry.groupBy({
    by: ['description'],
    where: { invoice: { card: { spaceId: ctx.espacoId, ownerUserId: { in: autores } } } },
    _count: { _all: true },
    _sum: { amount: true },
  });

  const fornecedores = await carregarFornecedores(prisma, ctx);

  const agrupado = new Map<string, { descricao: string; compras: number; total: number }>();

  for (const linha of lancamentos) {
    const chave = normalizarDescricao(linha.description);
    const atual = agrupado.get(chave) ?? { descricao: linha.description, compras: 0, total: 0 };

    atual.compras += linha._count._all;
    atual.total += paraCentavos((linha._sum.amount ?? 0).toString());
    agrupado.set(chave, atual);
  }

  return [...agrupado.entries()]
    .map(([chave, dados]) => ({
      chave,
      descricao: dados.descricao,
      apelido: fornecedores.get(chave)?.nickname ?? null,
      categoriaId: fornecedores.get(chave)?.categoryId ?? null,
      compras: dados.compras,
    }))
    .sort((a, b) => b.compras - a.compras || a.descricao.localeCompare(b.descricao, 'pt-BR'));
}

/**
 * Define o apelido e a categoria padrão de um fornecedor.
 *
 * `upsert` sobre o único (espaço, chave): a linha do fornecedor nasce na primeira vez que
 * alguém o renomeia, e não na importação. Criar uma para cada descrição que passa pelo CSV
 * encheria a tabela de fornecedores que ninguém quis nomear.
 */
export async function definir(prisma: PrismaClient, ctx: Contexto, dados: DefinirFornecedor) {
  if (dados.categoriaId) {
    const categoria = await prisma.category.findFirst({
      where: { id: dados.categoriaId, spaceId: ctx.espacoId },
      select: { id: true },
    });

    if (!categoria) throw new ErroNaoEncontrado('Categoria não encontrada');
  }

  const chave = normalizarDescricao(dados.descricao);

  const fornecedor = await prisma.merchant.upsert({
    where: { spaceId_descriptionKey: { spaceId: ctx.espacoId, descriptionKey: chave } },
    create: {
      ownerId: ctx.userId,
      spaceId: ctx.espacoId,
      descriptionKey: chave,
      nickname: dados.apelido || null,
      categoryId: dados.categoriaId ?? null,
    },
    update: {
      ...(dados.apelido !== undefined && { nickname: dados.apelido || null }),
      ...(dados.categoriaId !== undefined && { categoryId: dados.categoriaId || null }),
    },
    select: { descriptionKey: true, nickname: true, categoryId: true },
  });

  return {
    chave: fornecedor.descriptionKey,
    apelido: fornecedor.nickname,
    categoriaId: fornecedor.categoryId,
  };
}
