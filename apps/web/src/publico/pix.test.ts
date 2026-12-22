import { describe, expect, it } from 'vitest';
import { crc16, montarPixCopiaECola, PIX_COPIA_E_COLA } from './pix';

describe('Pix copia e cola', () => {
  it('calcula o CRC16 do padrão (valor de referência "123456789" = 29B1)', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('monta o código com a chave, sem valor, e fecha com o CRC do resto', () => {
    const codigo = montarPixCopiaECola('chave-teste', 'FULANO', 'CIDADE');

    expect(codigo.startsWith('000201')).toBe(true);
    expect(codigo).toContain('0014br.gov.bcb.pix0111chave-teste');
    // Sem o campo 54 (valor): quem paga digita quanto quer.
    expect(codigo).not.toMatch(/54\d{2}\d/);
    expect(codigo.slice(-4)).toBe(crc16(codigo.slice(0, -4)));
  });

  it('o código publicado traz a chave aleatória do Peculium', () => {
    expect(PIX_COPIA_E_COLA).toContain('30c12e3d-fc2d-40c8-8841-0a45ccb241cf');
  });
});
