import { describe, expect, it } from 'vitest';
import { selecaoDoFechamento, type TituloDoFechamento } from './selecao-do-fechamento';

function titulo(id: string, campos: Partial<TituloDoFechamento> = {}): TituloDoFechamento {
  return {
    id,
    restante: '100.00',
    restanteNoAcerto: '100.00',
    somenteLeitura: false,
    aguardandoConfirmacao: false,
    atrasado: false,
    ...campos,
  } as TituloDoFechamento;
}

describe('selecaoDoFechamento', () => {
  it('soma pelo restante no acerto, não pelo restante (EXP-025)', () => {
    // R$ 100 em aberto, R$ 40 já declarados: o acerto cobra só os R$ 60.
    const selecao = selecaoDoFechamento(
      [titulo('a', { restante: '100.00', restanteNoAcerto: '60.00' })],
      [titulo('b', { restante: '30.00', restanteNoAcerto: '30.00' })],
      new Set(),
    );

    expect(selecao.totalAReceber).toBe('60.00');
    expect(selecao.totalAPagar).toBe('30.00');
    expect(selecao.saldoEmCentavos).toBe(3000);
    expect(selecao.ids).toEqual(['a', 'b']);
  });

  it('deixa de fora o que aguarda confirmação e o de outra casa', () => {
    const selecao = selecaoDoFechamento(
      [
        titulo('aguarda', { aguardandoConfirmacao: true, restanteNoAcerto: '0.00' }),
        titulo('outra-casa', { somenteLeitura: true }),
        titulo('ok', { restanteNoAcerto: '25.50' }),
      ],
      [],
      new Set(),
    );

    expect(selecao.ids).toEqual(['ok']);
    expect(selecao.totalAReceber).toBe('25.50');
  });

  it('desmarcar tira do total e soma o vencido à parte', () => {
    const selecao = selecaoDoFechamento(
      [],
      [
        titulo('velho', { atrasado: true, restanteNoAcerto: '10.00' }),
        titulo('novo', { restanteNoAcerto: '20.00' }),
        titulo('fora', { restanteNoAcerto: '99.00' }),
      ],
      new Set(['fora']),
    );

    expect(selecao.totalAPagar).toBe('30.00');
    expect(selecao.vencidoAPagar).toBe('10.00');
    expect(selecao.saldoEmCentavos).toBe(-3000);
  });
});
