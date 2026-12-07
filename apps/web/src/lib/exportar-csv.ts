/**
 * Baixa uma tabela como CSV que o Excel abre direito.
 *
 * Três detalhes que parecem manha e não são:
 *
 * **Ponto e vírgula** como separador. O Excel em português usa a vírgula como separador
 * decimal, e num arquivo separado por vírgula ele parte `1.234,56` em duas colunas — o valor
 * chega quebrado e a planilha inteira sai torta.
 *
 * **BOM** no começo. Sem ele o Excel lê o arquivo como ANSI e todo acento vira símbolo:
 * "Cartão" abre como "CartÃ£o".
 *
 * **Valor com vírgula decimal e sem separador de milhar.** É assim que o Excel em português
 * reconhece o texto como número; com ponto decimal ele trata a célula como texto, e somar a
 * coluna deixa de funcionar — que é a primeira coisa que alguém faz ao abrir a planilha.
 */
/**
 * O BOM do UTF-8, por codigo em vez do caractere literal.
 *
 * Escrito no fonte, ele e um espaco invisivel que o ESLint recusa e que qualquer edicao
 * futura apaga sem ninguem perceber -- e o sintoma seria acentuacao quebrada no Excel,
 * longe daqui.
 */
const MARCA_DE_ORDEM = String.fromCharCode(0xfeff);

export function baixarCsv(
  nomeDoArquivo: string,
  cabecalhos: string[],
  linhas: (string | number | null)[][],
): void {
  const celula = (valor: string | number | null): string => {
    if (valor === null) return '';

    // Número vai sem aspas e com vírgula decimal: é o que o Excel soma.
    if (typeof valor === 'number') return valor.toFixed(2).replace('.', ',');

    // Aspas dobradas dentro do campo, e o campo inteiro entre aspas: descrição de fatura tem
    // ponto e vírgula com frequência ("MP *BARRADO; LTDA") e sem isso ela vira duas colunas.
    return `"${valor.replace(/"/g, '""')}"`;
  };

  const conteudo = [cabecalhos, ...linhas].map((linha) => linha.map(celula).join(';')).join('\r\n');

  const arquivo = new Blob([MARCA_DE_ORDEM + conteudo], { type: 'text/csv;charset=utf-8' });
  const endereco = URL.createObjectURL(arquivo);
  const ancora = document.createElement('a');

  ancora.href = endereco;
  ancora.download = nomeDoArquivo.endsWith('.csv') ? nomeDoArquivo : `${nomeDoArquivo}.csv`;
  document.body.append(ancora);
  ancora.click();
  ancora.remove();

  // Sem isto o blob fica na memória até a aba fechar, e quem exporta várias vezes seguidas
  // acumula um arquivo inteiro por clique.
  URL.revokeObjectURL(endereco);
}
