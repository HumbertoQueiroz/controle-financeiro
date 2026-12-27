import type { Fatura } from '@controle/shared';
import { deslocarMes, hoje } from '@/lib/utils';
import type { ModoDoMes } from '@/features/configuracoes/mes-inicial';

/**
 * A fatura em destaque, as que vêm depois dela e as que já passaram.
 *
 * A **próxima** é a do {@link mesDeTrabalho}: o mês corrente até o dia da virada, o seguinte
 * depois dele. É a mesma regra do dashboard e do mês da importação, e ela vale aqui pelo
 * mesmo motivo — passado o dia 5 a fatura deste mês já venceu, e quem abre a tela está
 * olhando a que vai pagar, não a que acabou.
 *
 * Não é o critério "não paga de menor vencimento" que estava aqui antes. Ele parecia mais
 * esperto e errava na prática: uma fatura antiga que ficou em aberto com saldo zero — porque
 * o pagamento nunca foi importado — segurava o destaque para sempre, e a tela abria mostrando
 * R$ 0,00 no lugar da conta do mês. Fatura vencida e em aberto continua visível, em
 * "anteriores", que agora nasce aberta quando existe alguma.
 *
 * Sem fatura no mês de trabalho, cai na mais próxima à frente. Sem nenhuma à frente, **não há
 * destaque**: o que sobra é mês passado, e apresentá-lo como "fatura atual" mostrava uma conta
 * já paga (R$ 676,45 de novembro) ao lado de um limite zerado. Sem fatura atual, a tela diz
 * zero, e as passadas continuam em "anteriores".
 *
 * O modo vem de Configurações → Datas. No **automático**, a próxima é a primeira que ainda
 * não venceu: o cartão vira depois do vencimento **dele**, e não num dia fixo para todos.
 * Em "mês atual" e "próximo mês", é a do mês escolhido.
 *
 * A partição é pelo **mês de referência** e não pelo vencimento: é o mês que a tela mostra em
 * cada linha, e dividir por um critério que não aparece deixaria a ordem inexplicável.
 */
export function separarFaturas(
  faturas: Fatura[],
  modo: ModoDoMes = 'AUTOMATICO',
  dataDeHoje = hoje(),
): {
  proxima: Fatura | null;
  futuras: Fatura[];
  antigas: Fatura[];
} {
  if (faturas.length === 0) return { proxima: null, futuras: [], antigas: [] };

  const porMes = [...faturas].sort((a, b) => a.mesDeReferencia.localeCompare(b.mesDeReferencia));
  const atual = dataDeHoje.slice(0, 7);
  const aindaNaoVenceu = (fatura: Fatura) =>
    new Date(fatura.vencimento).toISOString().slice(0, 10) >= dataDeHoje;
  const mes =
    modo === 'ATUAL'
      ? atual
      : modo === 'PROXIMO'
        ? deslocarMes(atual, 1)
        : (porMes.find(aindaNaoVenceu)?.mesDeReferencia ?? deslocarMes(atual, 1));

  const proxima =
    porMes.find((fatura) => fatura.mesDeReferencia === mes) ??
    porMes.find((fatura) => fatura.mesDeReferencia > mes) ??
    null;

  // Sem destaque, a referência da partição é o próprio mês de trabalho.
  const corte = proxima?.mesDeReferencia ?? mes;
  const resto = porMes.filter((fatura) => fatura.id !== proxima?.id);

  return {
    proxima,
    // Crescente nas futuras: a primeira da lista é a que vem logo depois da próxima, e é ela
    // que interessa antes das de seis meses à frente. Nas antigas, o inverso — a mais recente
    // primeiro, porque procurar no histórico começa pelo que passou há menos tempo.
    futuras: resto.filter((fatura) => fatura.mesDeReferencia > corte),
    antigas: resto.filter((fatura) => fatura.mesDeReferencia < corte).reverse(),
  };
}
