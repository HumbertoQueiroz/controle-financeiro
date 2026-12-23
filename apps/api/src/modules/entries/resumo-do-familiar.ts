import type { PrismaClient } from '@prisma/client';
import { autoresVisiveis, type Contexto } from '../../lib/contexto.js';

/** O mínimo da saída de um lançamento que a regra lê e reescreve. */
interface SaidaDeLancamento {
  direcao: 'PAYABLE' | 'RECEIVABLE';
  origem: string;
  cartaoId: string | null;
  vencimento: Date;
  atrasado: boolean;
  resumoDoCartao: boolean;
  vencimentoOculto: boolean;
}

/** `AAAA-MM` de uma data, em UTC — o mesmo corte de mês do resto do sistema. */
function mesDe(data: Date): string {
  return data.toISOString().slice(0, 7);
}

/**
 * Marca as compras que você deve no cartão de **outro membro da casa**.
 *
 * Para o familiar, a compra no cartão alheio é resumo: o nome do cartão e quanto é dele. O
 * vencimento é do titular, e só aparece se ele liberou para aquela pessoa (`CardAccess`);
 * sem liberação, o vencimento sai no dia 1º do mês em que vence — a conta continua caindo
 * no mês certo da lista — e a tela mostra só o mês.
 *
 * Esconder aqui, e não na tela, é o ponto: o dia de vencimento nem chega ao navegador de
 * quem não tem a liberação.
 *
 * Fica de fora quem recebeu a **visão total** do titular (já vê tudo dele) e quem não é
 * membro da casa do cartão (o amigo de fora continua vendo como sempre viu).
 */
export async function aplicarResumoDoFamiliar<T extends SaidaDeLancamento>(
  prisma: PrismaClient,
  ctx: Contexto,
  saidas: T[],
): Promise<T[]> {
  const alvo = saidas.filter(
    (saida) => saida.direcao === 'PAYABLE' && saida.origem === 'CARD_ENTRY' && saida.cartaoId,
  );

  if (alvo.length === 0) return saidas;

  const [cartoes, membro, autores] = await Promise.all([
    prisma.creditCard.findMany({
      where: { id: { in: [...new Set(alvo.map((saida) => saida.cartaoId!))] } },
      select: {
        id: true,
        ownerUserId: true,
        spaceId: true,
        acessos: { where: { userId: ctx.userId }, select: { showDueDate: true } },
      },
    }),
    prisma.member.findMany({ where: { userId: ctx.userId }, select: { spaceId: true } }),
    autoresVisiveis(prisma, ctx),
  ]);

  const casas = new Set(membro.map((item) => item.spaceId));
  const doFamiliar = new Map(
    cartoes
      .filter(
        (cartao) =>
          cartao.ownerUserId !== ctx.userId &&
          casas.has(cartao.spaceId) &&
          !autores.includes(cartao.ownerUserId),
      )
      .map((cartao) => [cartao.id, cartao.acessos[0]?.showDueDate ?? false]),
  );

  const mesAtual = mesDe(new Date());

  for (const saida of alvo) {
    const verVencimento = doFamiliar.get(saida.cartaoId!);

    if (verVencimento === undefined) continue;

    saida.resumoDoCartao = true;

    if (!verVencimento) {
      const mes = mesDe(saida.vencimento);
      saida.vencimento = new Date(`${mes}-01T00:00:00.000Z`);
      saida.vencimentoOculto = true;
      // Atrasado pelo dia revelaria o dia: só conta como atrasado o que venceu em mês passado.
      saida.atrasado = saida.atrasado && mes < mesAtual;
    }
  }

  return saidas;
}
