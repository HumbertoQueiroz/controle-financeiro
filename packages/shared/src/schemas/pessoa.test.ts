import { describe, expect, it } from 'vitest';
import { telefoneSchema } from './pessoa.js';

describe('telefone do whatsapp', () => {
  it('guarda só os dígitos', () => {
    expect(telefoneSchema.parse('(65) 98888-7777')).toBe('65988887777');
  });

  it('descarta o código do país', () => {
    // A agenda do celular guarda assim. Manter o 55 faria o link virar wa.me/5555…,
    // com o código do país duas vezes.
    expect(telefoneSchema.parse('+55 65 98888-7777')).toBe('65988887777');
  });

  it('recusa um número que não tenha onze dígitos', () => {
    expect(telefoneSchema.safeParse('6598888777').success).toBe(false);
    expect(telefoneSchema.safeParse('659888877771').success).toBe(false);
  });

  it('aceita o campo vazio, que é opcional', () => {
    expect(telefoneSchema.parse('')).toBe('');
  });

  it('INI-009: recusa um WhatsApp só de pontuação', () => {
    // Virava zero dígito, "sem telefone", e o link do convite saía sem número.
    for (const valor of ['-()', '+++', ' ( ) - ', '...']) {
      expect(telefoneSchema.safeParse(valor).success).toBe(false);
    }
  });
});
