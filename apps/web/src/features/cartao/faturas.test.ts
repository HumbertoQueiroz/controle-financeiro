import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fatura } from '@controle/shared';
import { separarFaturas } from './faturas';

afterEach(() => vi.useRealTimers());

/** Congela o relógio num dia, para a regra da virada ser testável. */
function em(data: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${data}T12:00:00`));
}

function fatura(mes: string, status: Fatura['status'] = 'OPEN'): Fatura {
  return {
    id: mes,
    cartaoId: 'cartao',
    mesDeReferencia: mes,
    fechamento: new Date(`${mes}-09T12:00:00`),
    vencimento: new Date(`${mes}-10T12:00:00`),
    status,
    total: '0.00',
    totalRealizado: '0.00',
    totalPrevisto: '0.00',
    totalPago: '0.00',
  };
}

const doCartao = [
  fatura('2026-07', 'PAID'),
  fatura('2026-08'),
  fatura('2026-09'),
  fatura('2026-10'),
];

describe('separar faturas', () => {
  it('destaca a fatura do mês corrente até o dia da virada', () => {
    em('2026-08-03');
    const { proxima, futuras, antigas } = separarFaturas(doCartao);

    expect(proxima?.mesDeReferencia).toBe('2026-08');
    expect(futuras.map((f) => f.mesDeReferencia)).toEqual(['2026-09', '2026-10']);
    expect(antigas.map((f) => f.mesDeReferencia)).toEqual(['2026-07']);
  });

  it('passa para a do mês seguinte depois da virada', () => {
    em('2026-08-25');
    const { proxima, futuras, antigas } = separarFaturas(doCartao);

    expect(proxima?.mesDeReferencia).toBe('2026-09');
    expect(futuras.map((f) => f.mesDeReferencia)).toEqual(['2026-10']);
    // A de agosto em aberto não segura mais o destaque — ela desce para as anteriores,
    // que nascem abertas justamente para não sumir.
    expect(antigas.map((f) => f.mesDeReferencia)).toEqual(['2026-08', '2026-07']);
  });

  it('sem fatura no mês de trabalho, cai na mais próxima à frente', () => {
    em('2026-08-25');
    const { proxima, antigas } = separarFaturas([fatura('2026-06'), fatura('2026-11')]);

    expect(proxima?.mesDeReferencia).toBe('2026-11');
    expect(antigas.map((f) => f.mesDeReferencia)).toEqual(['2026-06']);
  });

  it('sem nenhuma à frente, não destaca mês passado como atual', () => {
    em('2026-08-25');
    const { proxima, futuras, antigas } = separarFaturas([fatura('2026-05'), fatura('2026-06')]);

    // A tela diz zero em vez de apresentar uma fatura antiga como a atual.
    expect(proxima).toBeNull();
    expect(futuras).toEqual([]);
    expect(antigas.map((f) => f.mesDeReferencia)).toEqual(['2026-06', '2026-05']);
  });

  it('sem faturas, não há destaque', () => {
    expect(separarFaturas([])).toEqual({ proxima: null, futuras: [], antigas: [] });
  });
});

describe('separar faturas pela preferência de datas', () => {
  it('no automático vira depois do vencimento do próprio cartão', () => {
    // Vence dia 10: no dia 10 ainda é a de agosto, no dia 11 já é a de setembro.
    expect(separarFaturas(doCartao, 'AUTOMATICO', '2026-08-10').proxima?.mesDeReferencia).toBe(
      '2026-08',
    );
    expect(separarFaturas(doCartao, 'AUTOMATICO', '2026-08-11').proxima?.mesDeReferencia).toBe(
      '2026-09',
    );
  });

  it('em mês atual e próximo mês ignora o vencimento', () => {
    expect(separarFaturas(doCartao, 'ATUAL', '2026-08-25').proxima?.mesDeReferencia).toBe(
      '2026-08',
    );
    expect(separarFaturas(doCartao, 'PROXIMO', '2026-08-02').proxima?.mesDeReferencia).toBe(
      '2026-09',
    );
  });
});
