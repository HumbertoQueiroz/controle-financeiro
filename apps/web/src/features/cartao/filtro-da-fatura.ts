import { deCentavos, paraCentavos, somarCentavos } from '@controle/shared';
import type { LancamentoDaFatura } from '@controle/shared';

/**
 * As duas escolhas do filtro que não são uma pessoa nem uma categoria.
 *
 * `EU` é o dono do cartão. Não é o mesmo que "sem rateio": a compra dividida meio a meio tem
 * cota do outro **e** parte sua, e precisa aparecer nas duas leituras.
 */
export const EU = 'eu';
export const SEM_CATEGORIA = 'sem-categoria';

/** Soma o valor cheio de um recorte da fatura — o que o banco cobra por aquelas compras. */
export function somar(itens: { valor: string }[]): string {
  return deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.valor))));
}

/**
 * Quanto **daquela pessoa** há num recorte da fatura.
 *
 * É a soma das cotas dela, e não do valor das compras em que ela aparece. A diferença não é
 * sutil, e foi um erro de verdade: filtrar por "Mãe" e somar o valor cheio devolvia um número
 * maior que o fechamento dela, porque a compra de R$ 100 dividida meio a meio pesava R$ 100
 * no filtro e R$ 50 no acerto.
 *
 * O fechamento soma cota, porque é a cota que vira obrigação. O filtro tem de somar a mesma
 * coisa — senão uma tela contradiz a do lado e não há como saber qual das duas está certa.
 */
export function somarDe(itens: LancamentoDaFatura[], pessoaId: string): string {
  if (pessoaId === EU) {
    return deCentavos(somarCentavos(itens.map((item) => paraCentavos(item.suaParte))));
  }

  return deCentavos(
    somarCentavos(
      itens.flatMap((item) =>
        item.cotas
          .filter((cota) => cota.pessoaId === pessoaId)
          .map((cota) => paraCentavos(cota.valor)),
      ),
    ),
  );
}

/**
 * Se a linha entra no recorte escolhido.
 *
 * "Eu" é toda linha em que a sua parte **não é zero**: a que ninguém dividiu, a sua metade da
 * que foi dividida e o estorno, que é negativo. A compra repassada por inteiro fica de fora, e
 * é o certo — ela passou pelo seu cartão e não é gasto seu.
 *
 * O corte já foi `> 0`, e derrubava os estornos junto com as repassadas. O total do filtro
 * ficava R$ 129,89 acima do que a lista de contas dizia, porque o dinheiro que voltou não
 * entrava na conta de ninguém.
 */
export function passaNoFiltro(
  item: LancamentoDaFatura,
  quemPaga: string | null,
  categoria: string | null,
): boolean {
  const dePessoa =
    quemPaga === null ||
    (quemPaga === EU
      ? paraCentavos(item.suaParte) !== 0
      : item.cotas.some((cota) => cota.pessoaId === quemPaga));

  const daCategoria =
    categoria === null ||
    (categoria === SEM_CATEGORIA ? !item.categoriaId : item.categoriaId === categoria);

  return dePessoa && daCategoria;
}
