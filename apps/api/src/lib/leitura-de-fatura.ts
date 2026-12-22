import { lerCsv, type ResultadoDaLeitura } from './csv/parser.js';
import { ehOfx, lerOfx } from './ofx/parser.js';

/**
 * Lê o arquivo da fatura, seja CSV ou OFX.
 *
 * Decide pelo conteúdo, e não pela extensão: o arquivo baixado do banco às vezes vem
 * renomeado, ou sem extensão, e o começo de um OFX (`OFXHEADER:` ou `<?xml … <OFX>`) não
 * se confunde com o cabeçalho de um CSV.
 */
export function lerArquivoDeFatura(conteudo: Buffer | string): ResultadoDaLeitura {
  return ehOfx(conteudo) ? lerOfx(conteudo) : lerCsv(conteudo);
}
