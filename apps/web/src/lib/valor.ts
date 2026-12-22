/** Duas casas é o que existe em dinheiro; o resto é ruído que o backend arredondaria. */
export const CASAS_DECIMAIS = 2;

/**
 * O texto digitado ou colado, virado no número que a API entende: ponto decimal, sem milhar.
 *
 * Aceita o que se escreve e se copia por aí — `R$ 1.909,26`, `1.909,26`, `1909,26`,
 * `1909.26`, `1 909,26` — porque quem preenche um valor pegou de um extrato, de uma mensagem
 * ou de outra tela, e nenhuma delas escreve no formato do `input[type=number]`.
 *
 * **A ambiguidade do ponto** é o miolo disto. `1.909` são mil novecentos e nove, e `1909.26`
 * são mil novecentos e nove e vinte e seis centavos — o mesmo caractere nos dois papéis. A
 * regra que desempata: havendo vírgula, ela é o decimal e todo ponto é milhar; não havendo,
 * um último grupo de exatamente três dígitos é milhar, e qualquer outro tamanho é decimal.
 *
 * O sinal de menos na frente é mantido (saldo inicial negativo existe); quem não aceita
 * negativo é o schema da API, que diz isso com a frase dele.
 *
 * Devolve `null` quando não sobra número nenhum, para o campo ficar como a pessoa deixou em
 * vez de ser limpo por causa de um texto qualquer colado por engano.
 */
export function paraValorCanonico(texto: string): string | null {
  const negativo = /^\s*(R\$\s*)?-/i.test(texto);
  const limpo = texto.replace(/[^\d.,]/g, '');

  if (!/\d/.test(limpo)) return null;

  let inteiro: string;
  let decimais: string;

  if (limpo.includes(',')) {
    // A vírgula manda: o que vem depois dela é centavo, e todo ponto antes é milhar.
    const [antes, ...depois] = limpo.split(',');
    inteiro = antes!.replace(/\./g, '');
    decimais = depois.join('').replace(/\./g, '');
  } else {
    const partes = limpo.split('.');
    const ultima = partes.length > 1 ? partes[partes.length - 1]! : '';

    // Três dígitos no último grupo é milhar (`1.909`); uma ou duas casas é centavo
    // (`1909.26`). Um grupo de quatro ou mais não é nem um nem outro — junta tudo.
    if (partes.length > 1 && ultima.length !== 3 && ultima.length <= CASAS_DECIMAIS) {
      inteiro = partes.slice(0, -1).join('');
      decimais = ultima;
    } else {
      inteiro = partes.join('');
      decimais = '';
    }
  }

  const parteInteira = inteiro.replace(/\D/g, '').replace(/^0+(?=\d)/, '') || '0';
  const centavos = decimais.replace(/\D/g, '').slice(0, CASAS_DECIMAIS);
  const valor = centavos ? `${parteInteira}.${centavos}` : parteInteira;

  return negativo && /[1-9]/.test(valor) ? `-${valor}` : valor;
}
