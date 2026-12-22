import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dataSchema, limparTexto, nomeLimpo } from './texto.js';
import { mesDeReferenciaSchema } from './schemas/cartao.js';
import {
  criarEventoSchema,
  criarGrupoSchema,
  criarDespesaSchema,
  periodoSchema,
} from './schemas/grupo.js';
import { definirAgendaSchema, novoTituloDoAcertoSchema } from './schemas/fechamento.js';

const nome = nomeLimpo(z.string().min(2, 'Informe o nome').max(80));

describe('INI-003: texto sem nada visível', () => {
  it.each([
    ['preenchimento do hangul', '\u3164\u3164'],
    ['braille em branco', '\u2800\u2800'],
    ['marcas de direção', '\u200e\u200f\u202a\u202e\u2066\u2069'],
    ['outros preenchimentos', '\u115f\u1160\uffa0\u180e'],
    ['operadores invisíveis', '\u2061\u2062\u2063\u2064'],
  ])('trata %s como campo vazio', (_rotulo, valor) => {
    expect(limparTexto(valor)).toBe('');
    expect(nome.safeParse(valor).success).toBe(false);
  });

  it('tira a marca que inverte o texto e mantém o resto', () => {
    expect(limparTexto('qa-\u202eabc')).toBe('qa-abc');
  });

  it('exige letra ou número no nome', () => {
    expect(nome.safeParse('--').success).toBe(false);
    expect(nome.safeParse('🍕🍕').success).toBe(false);
    expect(nome.parse('Zé 2')).toBe('Zé 2');
    expect(nome.parse('김민수')).toBe('김민수');
  });
});

describe('INI-008: data', () => {
  it('aceita AAAA-MM-DD, com as pontas aparadas', () => {
    expect(dataSchema.parse('2026-02-28').toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(dataSchema.parse(' 2026-02-28 ').toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(dataSchema.parse('2026-02-28T12:00:00.000Z').toISOString()).toBe(
      '2026-02-28T12:00:00.000Z',
    );
  });

  it.each([
    '1',
    ' 2026-02-31',
    '+275760-09-13',
    '-000001-01-01',
    '1899-12-31',
    '2101-01-01',
    '28/02/2026',
    '',
  ])('recusa %j', (valor) => {
    expect(dataSchema.safeParse(valor).success).toBe(false);
  });

  it('recusa Date inválido ou fora do intervalo', () => {
    expect(dataSchema.safeParse(new Date('x')).success).toBe(false);
    expect(dataSchema.safeParse(new Date(Date.UTC(1800, 0, 1))).success).toBe(false);
    expect(dataSchema.safeParse(new Date(Date.UTC(2026, 0, 1))).success).toBe(true);
  });
});

describe('EXP-020: junções entre caracteres visíveis são ortografia', () => {
  const familia = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  const persa = '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645';

  it('mantém o ZWJ do emoji composto', () => {
    expect(limparTexto(`Família ${familia}`)).toBe(`Família ${familia}`);
    expect(nome.parse(`Ana ${familia}`)).toBe(`Ana ${familia}`);
  });

  it('mantém o ZWNJ da palavra persa', () => {
    expect(limparTexto(persa)).toBe(persa);
    expect(nome.parse(persa)).toBe(persa);
  });

  it('tira a junção solta, nas pontas ou encostada em espaço', () => {
    expect(limparTexto('\u200Dabc\u200C')).toBe('abc');
    expect(limparTexto('ab \u200D cd')).toBe('ab  cd');
  });

  it('continua tratando texto só de junções como vazio', () => {
    expect(limparTexto('\u200C\u200D\u200B')).toBe('');
    expect(nome.safeParse('\u200D\u200D').success).toBe(false);
    expect(nome.safeParse('\u200C\u200C').success).toBe(false);
  });
});

describe('EXP-021: mês de referência entre 1900 e 2100', () => {
  it.each(['1900-01', '2026-12', '2100-12'])('aceita %s', (mes) => {
    expect(mesDeReferenciaSchema.safeParse(mes).success).toBe(true);
    expect(periodoSchema.safeParse(mes).success).toBe(true);
  });

  it.each(['0001-01', '1899-12', '2101-01', '2026-13', '2026-1'])('recusa %s', (mes) => {
    expect(mesDeReferenciaSchema.safeParse(mes).success).toBe(false);
    expect(periodoSchema.safeParse(mes).success).toBe(false);
  });
});

describe('INI-003 / INI-005: textos do grupo e do acerto', () => {
  it('limita o nome do rolê e do grupo a 80 e recusa só invisíveis', () => {
    const data = '2026-12-01';

    expect(criarEventoSchema.safeParse({ nome: 'a'.repeat(80), data }).success).toBe(true);
    expect(criarEventoSchema.safeParse({ nome: 'a'.repeat(81), data }).success).toBe(false);
    expect(criarEventoSchema.safeParse({ nome: '\u3164\u3164', data }).success).toBe(false);
    expect(criarEventoSchema.safeParse({ nome: '\u200B\u200B', data }).success).toBe(false);
    expect(criarEventoSchema.parse({ nome: '\u0000ab', data }).nome).toBe('ab');
    expect(criarGrupoSchema.safeParse({ nome: 'a'.repeat(81) }).success).toBe(false);
    expect(criarGrupoSchema.parse({ nome: '\u0000Viagem' }).nome).toBe('Viagem');
  });

  it('limita a descrição da despesa e do acerto a 120 e tira o byte nulo', () => {
    const despesa = {
      valor: '10.00',
      formaDePagamento: 'CASH',
      pagantePessoaId: '00000000-0000-4000-8000-000000000000',
    };

    expect(criarDespesaSchema.safeParse({ ...despesa, descricao: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(criarDespesaSchema.parse({ ...despesa, descricao: '\u0000ab' }).descricao).toBe('ab');

    const acerto = { vencimento: '2026-12-01', formaDePagamento: 'CASH' };

    expect(
      novoTituloDoAcertoSchema.safeParse({ ...acerto, descricao: 'a'.repeat(120) }).success,
    ).toBe(true);
    expect(
      novoTituloDoAcertoSchema.safeParse({ ...acerto, descricao: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(
      novoTituloDoAcertoSchema.safeParse({ ...acerto, descricao: '\u3164\u3164' }).success,
    ).toBe(false);
    expect(novoTituloDoAcertoSchema.parse({ ...acerto, descricao: '\u0000ab' }).descricao).toBe(
      'ab',
    );
  });
});

describe('INI-007: dia do mês da agenda', () => {
  it('recusa fora de 1–31 com frase em português', () => {
    const resultado = definirAgendaSchema.safeParse({ ativa: true, diaDoMes: 45 });

    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]?.message).toBe('Use um dia entre 1 e 31');
    expect(resultado.error?.issues[0]?.path).toEqual(['diaDoMes']);
  });
});
