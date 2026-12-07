import { describe, expect, it } from 'vitest';
import type { LancamentoDaFatura } from '@controle/shared';
import { EU, SEM_CATEGORIA, passaNoFiltro, somar, somarDe } from './filtro-da-fatura';

const MAE = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';

function linha(dados: Partial<LancamentoDaFatura> & { valor: string }): LancamentoDaFatura {
  const cotas = dados.cotas ?? [];
  const cheio = Number(dados.valor);
  const repassado = cotas.reduce((total, cota) => total + Number(cota.valor), 0);

  return {
    id: crypto.randomUUID(),
    data: new Date('2026-08-10'),
    descricao: 'Compra',
    parcelaNumero: null,
    parcelaTotal: null,
    observacao: null,
    apelido: null,
    projetado: false,
    estimado: false,
    categoriaId: null,
    categoriaNome: null,
    categoriaCor: null,
    suaParte: (cheio - repassado).toFixed(2),
    ...dados,
    cotas,
  };
}

const cota = (pessoaId: string, valor: string) => ({ pessoaId, nome: 'x', cor: null, valor });

describe('somar a parte de uma pessoa na fatura', () => {
  /**
   * O caso que quebrou de verdade: o fechamento da Mãe dava um valor e o filtro da fatura
   * dava outro, maior. O filtro somava o valor cheio das compras em que ela aparece; o
   * fechamento soma as cotas dela, que é o que vira obrigação.
   */
  it('soma a cota, e não o valor cheio da compra', () => {
    const itens = [
      linha({ valor: '100.00', cotas: [cota(MAE, '50.00')] }),
      linha({ valor: '30.00', cotas: [cota(MAE, '30.00')] }),
    ];

    expect(somar(itens)).toBe('130.00');
    expect(somarDe(itens, MAE)).toBe('80.00');
  });

  it('ignora a cota de outra pessoa na mesma compra', () => {
    const itens = [linha({ valor: '90.00', cotas: [cota(MAE, '30.00'), cota(BRUNO, '30.00')] })];

    expect(somarDe(itens, MAE)).toBe('30.00');
    expect(somarDe(itens, BRUNO)).toBe('30.00');
    // O que sobra é seu: R$ 90 menos as duas cotas de R$ 30.
    expect(somarDe(itens, EU)).toBe('30.00');
  });

  it('soma a sua parte quando o filtro é você', () => {
    const itens = [
      linha({ valor: '100.00', cotas: [cota(MAE, '40.00')] }),
      linha({ valor: '25.00' }),
    ];

    expect(somarDe(itens, EU)).toBe('85.00');
  });

  it('devolve zero para quem não aparece no recorte', () => {
    expect(somarDe([linha({ valor: '10.00' })], MAE)).toBe('0.00');
  });

  /**
   * O estorno é dinheiro voltando, e volta para quem pagou. Ele já ficou de fora do "eu"
   * porque o corte exigia parte **positiva**, e o total do filtro subia R$ 129,89 acima do
   * que a lista de contas dizia — sem nada na tela explicando a diferença.
   */
  it('desconta o estorno da sua parte', () => {
    const itens = [linha({ valor: '200.00' }), linha({ valor: '-119.90' })];

    expect(somarDe(itens, EU)).toBe('80.10');
  });
});

describe('quem entra no recorte', () => {
  const repassadaInteira = linha({ valor: '80.00', cotas: [cota(MAE, '80.00')] });
  const dividida = linha({ valor: '100.00', cotas: [cota(MAE, '50.00')] });
  const soSua = linha({ valor: '12.00' });

  it('"eu" pega a compra dividida, e não a repassada por inteiro', () => {
    expect(passaNoFiltro(soSua, EU, null)).toBe(true);
    expect(passaNoFiltro(dividida, EU, null)).toBe(true);
    // Passou pelo seu cartão, mas não é gasto seu.
    expect(passaNoFiltro(repassadaInteira, EU, null)).toBe(false);
  });

  it('"eu" pega o estorno, que é parte sua negativa', () => {
    expect(passaNoFiltro(linha({ valor: '-119.90' }), EU, null)).toBe(true);
  });

  it('a pessoa pega toda compra em que ela tem cota', () => {
    expect(passaNoFiltro(repassadaInteira, MAE, null)).toBe(true);
    expect(passaNoFiltro(dividida, MAE, null)).toBe(true);
    expect(passaNoFiltro(soSua, MAE, null)).toBe(false);
  });

  it('os dois eixos se combinam', () => {
    const mercado = linha({ valor: '100.00', categoriaId: 'cat-1', cotas: [cota(MAE, '50.00')] });

    expect(passaNoFiltro(mercado, MAE, 'cat-1')).toBe(true);
    expect(passaNoFiltro(mercado, MAE, 'cat-2')).toBe(false);
    expect(passaNoFiltro(mercado, BRUNO, 'cat-1')).toBe(false);
  });

  it('sem categoria é uma escolha, não a ausência dela', () => {
    expect(passaNoFiltro(soSua, null, SEM_CATEGORIA)).toBe(true);
    expect(passaNoFiltro(linha({ valor: '5.00', categoriaId: 'cat-1' }), null, SEM_CATEGORIA)).toBe(
      false,
    );
  });

  it('sem filtro nenhum, tudo entra', () => {
    for (const item of [repassadaInteira, dividida, soSua]) {
      expect(passaNoFiltro(item, null, null)).toBe(true);
    }
  });
});
