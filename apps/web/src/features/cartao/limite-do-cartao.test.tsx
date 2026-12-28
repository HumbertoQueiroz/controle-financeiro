import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Cartao } from '@controle/shared';
import { LimiteNaLista } from './limite-do-cartao';

const cartao: Cartao = {
  id: '00000000-0000-4000-8000-000000000001',
  nome: 'Cida Croma',
  bandeira: 'Mastercard',
  finalDoCartao: '7863',
  diaDeFechamento: 9,
  diaDeVencimento: 16,
  ativo: true,
  compartilhado: false,
  cor: null,
  limite: '10416.58',
  usado: '5978.16',
  disponivel: '259.48',
  parcelasAVencer: '4178.94',
  partes: [],
  ultimaImportacao: null,
};

describe('barra do limite do cartão', () => {
  it('separa gasto e parcelas a vencer em duas cores, com a legenda dos valores', () => {
    const { container, getByRole } = render(
      <MemoryRouter>
        <LimiteNaLista cartao={cartao} />
      </MemoryRouter>,
    );

    const [gasto, parcelas] = container.querySelectorAll<HTMLElement>('.h-2 > div');
    // Proporção do limite: 57,4% de gasto e 40,1% de parcelas; o resto é o disponível.
    expect(Number.parseFloat(gasto!.style.width)).toBeCloseTo(57.39, 1);
    expect(Number.parseFloat(parcelas!.style.width)).toBeCloseTo(40.12, 1);
    expect(gasto!.className).toContain('bg-destaque');
    expect(parcelas!.className).toContain('bg-saida');

    const legenda = getByRole('img').getAttribute('aria-label');
    expect(legenda).toContain('Gasto: R$');
    expect(legenda).toContain('5.978,16');
    expect(legenda).toContain('Parcelas a vencer');
    expect(legenda).toContain('Disponível');
    expect(legenda).toContain('259,48');
  });
});
