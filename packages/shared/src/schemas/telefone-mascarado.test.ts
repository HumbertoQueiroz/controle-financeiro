import { describe, expect, it } from 'vitest';
import { telefoneSchema } from './pessoa.js';

describe('telefone mascarado pela interface', () => {
  it('aceita o formato que o campo agora envia', () => {
    // A máscara é assunto da interface: o campo manda `(66) 99999-9999` e o schema devolve
    // dígitos. Se estes dois deixarem de casar, o convite sai com link quebrado.
    expect(telefoneSchema.parse('(66) 99999-9999')).toBe('66999999999');
  });

  it('aceita o formato cheio da agenda, com código do país e pontuação', () => {
    expect(telefoneSchema.parse('+55 (66) 9.9999-9999')).toBe('66999999999');
  });

  it('segue aceitando dígitos crus, que é o que o banco guarda', () => {
    expect(telefoneSchema.parse('66999999999')).toBe('66999999999');
  });
});
