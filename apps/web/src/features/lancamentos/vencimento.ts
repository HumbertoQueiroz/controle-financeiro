import { formatarData, formatarMes } from '@/lib/utils';

/**
 * O vencimento como se lê na tela: a data, ou só o mês quando o titular do cartão não o
 * liberou para você (`vencimentoOculto`). O servidor manda o dia 1º nesse caso, e mostrar
 * "01/01" seria afirmar um dia que ninguém disse.
 */
export function textoDoVencimento(item: { vencimento: Date | string; vencimentoOculto?: boolean }) {
  return item.vencimentoOculto
    ? `em ${formatarMes(String(item.vencimento).slice(0, 7))}`
    : formatarData(item.vencimento);
}
