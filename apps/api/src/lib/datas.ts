import { env } from '../env.js';

/**
 * O dia de hoje como data de calendário, à meia-noite UTC — o mesmo formato em que os
 * vencimentos são gravados.
 *
 * Só a data importa ao dizer se algo venceu: comparar o vencimento (meia-noite) com o
 * instante atual punha como atrasada, já de manhã, a conta que vence hoje (INI-005).
 *
 * O "hoje" é o do fuso do app (`TZ_APP`, padrão `America/Sao_Paulo`), não o do UTC: em
 * UTC, depois das 21h de Brasília o dia já virou, e a conta que vence hoje voltava a
 * aparecer atrasada.
 */
export function hojeUTC(agora: Date = new Date(), fuso: string = env.TZ_APP): Date {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);

  const parte = (tipo: Intl.DateTimeFormatPartTypes) =>
    Number(partes.find((p) => p.type === tipo)?.value);

  return new Date(Date.UTC(parte('year'), parte('month') - 1, parte('day')));
}
