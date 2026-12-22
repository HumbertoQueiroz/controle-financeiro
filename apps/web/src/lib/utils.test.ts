import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DIA_DA_VIRADA,
  formatarData,
  formatarMomento,
  mesAtual,
  mesDeTrabalho,
  mesDoFechamento,
  rotuloDaFatura,
} from './utils';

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

/**
 * "Fatura de outubro" é ambíguo: quem pensa nas compras entende outubro, quem pensa em pagar
 * entende novembro. O extrato fecha num mês e o dinheiro sai no outro, e as duas leituras
 * aparecem no mesmo app.
 */
describe('como uma fatura se chama', () => {
  it('fecha no mês anterior quando o fechamento vem depois do vencimento', () => {
    // Fecha dia 30, vence dia 6: a fatura de setembro fecha em 30/08 e é paga em 06/09.
    expect(mesDoFechamento('2026-09', 30, 6)).toBe('2026-08');
  });

  it('fecha no próprio mês quando o fechamento vem antes do vencimento', () => {
    // Fecha dia 9, vence dia 10: fecha em 09/10 e vence em 10/10.
    expect(mesDoFechamento('2026-10', 9, 10)).toBe('2026-10');
  });

  it('empate fecha no mês anterior', () => {
    // Fechar e vencer no mesmo dia não daria tempo de pagar o que acabou de entrar.
    expect(mesDoFechamento('2026-10', 10, 10)).toBe('2026-09');
  });

  it('vira o ano junto', () => {
    expect(mesDoFechamento('2026-01', 30, 6)).toBe('2025-12');
  });

  it('diz o vencimento e a referência quando são meses diferentes', () => {
    expect(rotuloDaFatura('2026-11', 6, 30)).toBe('Venc. novembro · ref. outubro de 2026');
  });

  it('diz o vencimento e a referência também quando fecha e vence no mesmo mês', () => {
    expect(rotuloDaFatura('2026-10', 10, 9)).toBe('Venc. outubro · ref. outubro de 2026');
  });
});

describe('datas na tela', () => {
  it('data de calendário pura não passa por fuso', () => {
    expect(formatarData('2026-12-21')).toBe('21/12/2026');
  });

  it('data de calendário vinda da API (meia-noite UTC) mostra o próprio dia', () => {
    expect(formatarData('2026-12-21T00:00:00.000Z')).toBe('21/12/2026');
  });

  it('momento mostra o dia no fuso local, não o de UTC', () => {
    // 22h46 locais de 21/12: em qualquer fuso a oeste de UTC, isso já é 22/12 em UTC.
    const pedido = new Date(2026, 11, 21, 22, 46);

    expect(formatarMomento(pedido)).toBe('21/12/2026');
    expect(formatarMomento(pedido.toISOString())).toBe('21/12/2026');
  });
});
