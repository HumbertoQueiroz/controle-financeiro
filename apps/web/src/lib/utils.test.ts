import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIA_DA_VIRADA, mesAtual, mesDeTrabalho } from './utils';

afterEach(() => vi.useRealTimers());

/** Congela o relógio num dia, para a regra da virada ser testável. */
function em(data: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${data}T12:00:00`));
}

describe('mês de trabalho', () => {
  it('é o mês corrente até o dia da virada', () => {
    em('2026-08-01');
    expect(mesDeTrabalho()).toBe('2026-08');

    em(`2026-08-0${DIA_DA_VIRADA}`);
    expect(mesDeTrabalho()).toBe('2026-08');
  });

  it('passa para o mês seguinte depois da virada', () => {
    em('2026-08-06');
    expect(mesDeTrabalho()).toBe('2026-09');

    em('2026-08-31');
    expect(mesDeTrabalho()).toBe('2026-09');
  });

  it('vira o ano em dezembro', () => {
    em('2026-12-20');
    expect(mesDeTrabalho()).toBe('2027-01');
  });

  it('não é o mesmo que o mês corrente', () => {
    em('2026-08-20');

    // As telas de consulta continuam abrindo no mês do calendário: quem procura o que
    // vence em agosto não quer setembro. A diferença entre as duas funções é o ponto.
    expect(mesAtual()).toBe('2026-08');
    expect(mesDeTrabalho()).toBe('2026-09');
  });
});
