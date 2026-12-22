import { describe, expect, it } from 'vitest';
import { paraValorCanonico } from './valor';

describe('paraValorCanonico', () => {
  it.each([
    ['R$ 1.000,50', '1000.50'],
    ['1.000,50', '1000.50'],
    ['1000,5', '1000.5'],
    ['1.909', '1909'],
    ['1909.26', '1909.26'],
    ['R$ 1.234.567,89', '1234567.89'],
    ['  R$ 45,90 (total)  ', '45.90'],
    ['10,999', '10.99'],
    ['1850.00', '1850.00'],
    ['-500,00', '-500.00'],
    ['R$ -12,30', '-12.30'],
    ['007', '7'],
  ])('%s vira %s', (texto, esperado) => {
    expect(paraValorCanonico(texto)).toBe(esperado);
  });

  it('devolve null quando não há número', () => {
    expect(paraValorCanonico('nada')).toBeNull();
  });
});
