import { describe, expect, it } from 'vitest';
import { mesDoCartao, mesFinanceiro, quintoDiaUtil } from './mes-inicial';

describe('mês em que as telas abrem', () => {
  it('acha o 5º dia útil pulando o fim de semana', () => {
    // Janeiro de 2027 começa numa sexta: 1, 4, 5, 6, 7.
    expect(quintoDiaUtil('2027-01')).toBe(7);
    // Fevereiro de 2027 começa numa segunda: 1 a 5.
    expect(quintoDiaUtil('2027-02')).toBe(5);
  });

  it('no automático vira depois do 5º dia útil', () => {
    expect(mesFinanceiro('AUTOMATICO', '2027-01-07')).toBe('2027-01');
    expect(mesFinanceiro('AUTOMATICO', '2027-01-08')).toBe('2027-02');
    expect(mesFinanceiro('AUTOMATICO', '2026-12-31')).toBe('2027-01');
  });

  it('mês atual e próximo mês não olham o dia', () => {
    expect(mesFinanceiro('ATUAL', '2027-01-28')).toBe('2027-01');
    expect(mesFinanceiro('PROXIMO', '2027-01-02')).toBe('2027-02');
    expect(mesFinanceiro('PROXIMO', '2027-12-02')).toBe('2028-01');
  });

  it('o cartão vira depois do dia de vencimento dele', () => {
    expect(mesDoCartao('AUTOMATICO', 16, '2027-01-16')).toBe('2027-01');
    expect(mesDoCartao('AUTOMATICO', 16, '2027-01-17')).toBe('2027-02');
    expect(mesDoCartao('ATUAL', 16, '2027-01-20')).toBe('2027-01');
  });
});
