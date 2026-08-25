import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Input } from './campo';

/**
 * Colar valor no campo de dinheiro.
 *
 * O `type="number"` faz o próprio parse antes de qualquer código nosso ver o campo: em pt-BR,
 * `R$ 1.909,26` colado virava **1,90**, porque o navegador lê o ponto de milhar como decimal
 * e para na vírgula. O valor entrava errado por duas ordens de grandeza, sem sinal na tela.
 */
describe('campo de dinheiro', () => {
  const campo = () => screen.getByLabelText('Valor') as HTMLInputElement;

  const montar = () =>
    render(<Input aria-label="Valor" type="number" step="0.01" inputMode="decimal" />);

  const colar = async (texto: string) => {
    await userEvent.click(campo());
    await userEvent.paste(texto);
  };

  it('entende o formato com cifrão, milhar e vírgula', async () => {
    montar();
    await colar('R$ 1.909,26');

    expect(campo().value).toBe('1909.26');
  });

  it('entende milhar e vírgula sem o cifrão', async () => {
    montar();
    await colar('1.909,26');

    expect(campo().value).toBe('1909.26');
  });

  it('entende o ponto como decimal quando não há vírgula', async () => {
    montar();
    await colar('1909.26');

    expect(campo().value).toBe('1909.26');
  });

  it('entende o ponto como milhar quando o último grupo tem três dígitos', async () => {
    montar();
    // `1.909` são mil novecentos e nove. É o mesmo caractere do decimal em outro papel, e
    // o tamanho do último grupo é o que desempata.
    await colar('1.909');

    expect(campo().value).toBe('1909');
  });

  it('entende mais de um separador de milhar', async () => {
    montar();
    await colar('R$ 1.234.567,89');

    expect(campo().value).toBe('1234567.89');
  });

  it('descarta espaço e texto em volta do número', async () => {
    montar();
    await colar('  R$ 45,90 (total)  ');

    // O zero à direita some porque o próprio campo numérico normaliza a leitura do valor:
    // 45.9 e 45.90 são o mesmo número, e o schema aceita as duas escritas.
    expect(campo().value).toBe('45.9');
  });

  it('corta o que passa de dois centavos', async () => {
    montar();
    await colar('10,999');

    expect(campo().value).toBe('10.99');
  });

  it('aceita o valor cru que a própria API devolve', async () => {
    montar();
    await colar('1850.00');

    expect(campo().value).toBe('1850');
  });

  it('não mexe no campo quando o texto colado não tem número', async () => {
    montar();
    await userEvent.type(campo(), '12');
    await colar('nada de número aqui');

    // Cair no comportamento nativo é melhor que limpar o campo de quem colou por engano.
    expect(campo().value).toBe('12');
  });
});
