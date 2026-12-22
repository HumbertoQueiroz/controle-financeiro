import { describe, expect, it } from 'vitest';
import { hojeUTC } from '../src/lib/datas.js';

describe('hojeUTC (INI-005, fuso do app)', () => {
  it('às 22h de Brasília ainda é o mesmo dia, embora em UTC já seja o seguinte', () => {
    const agora = new Date('2026-12-22T01:00:00Z'); // 21/12, 22h em São Paulo
    expect(hojeUTC(agora, 'America/Sao_Paulo').toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('de manhã devolve o dia corrente à meia-noite UTC', () => {
    const agora = new Date('2026-12-21T12:00:00Z');
    expect(hojeUTC(agora, 'America/Sao_Paulo').toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('respeita outro fuso', () => {
    const agora = new Date('2026-12-22T01:00:00Z');
    expect(hojeUTC(agora, 'UTC').toISOString()).toBe('2026-12-22T00:00:00.000Z');
  });
});
