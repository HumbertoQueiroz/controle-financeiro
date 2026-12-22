import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerCsv } from '../csv/parser.js';
import { lerArquivoDeFatura } from '../leitura-de-fatura.js';
import { ehOfx, lerOfx } from './parser.js';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../../../test/fixtures');
const ler = (caminho: string) => readFileSync(resolve(raiz, caminho));

const CABECALHO = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  'SECURITY:NONE',
  'ENCODING:USASCII',
  'CHARSET:1252',
  'COMPRESSION:NONE',
  'OLDFILEUID:NONE',
  'NEWFILEUID:NONE',
].join('\n');

/** Um OFX de cartão com as transações dadas, no formato do Nubank (tags fechadas). */
function ofxDeCartao(...transacoes: string[]): string {
  return `${CABECALHO}
<OFX>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>
<CURDEF>BRL</CURDEF>
<CCACCTFROM><ACCTID>conta</ACCTID></CCACCTFROM>
<BANKTRANLIST>
${transacoes.join('\n')}
</BANKTRANLIST>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>
</OFX>
`;
}

function transacao(tipo: string, data: string, valor: string, memo: string, fitid = data + valor) {
  return `<STMTTRN>
<TRNTYPE>${tipo}</TRNTYPE>
<DTPOSTED>${data}000000[-3:BRT]</DTPOSTED>
<TRNAMT>${valor}</TRNAMT>
<FITID>${fitid}</FITID>
<MEMO>${memo}</MEMO>
</STMTTRN>`;
}

describe('leitura de OFX', () => {
  it('devolve as mesmas linhas que o CSV do mesmo extrato', () => {
    // É o que mantém a importação idempotente entre formatos: mesma linha, mesmo hash.
    // Importar o OFX e depois o CSV do mesmo mês não pode duplicar nada.
    const doOfx = lerOfx(ler('ofx/nubank-agosto.ofx'));
    const doCsv = lerCsv(ler('csv/nubank-agosto.csv'));

    expect(doOfx.layout).toBe('ofx');
    expect(doOfx.linhas).toEqual(doCsv.linhas);
  });

  it('inverte o sinal: compra positiva, estorno negativo', () => {
    const { linhas } = lerOfx(
      ofxDeCartao(
        transacao('DEBIT', '20261208', '-17.57', 'Mercadolivre*Fulano - Parcela 1/2'),
        transacao('CREDIT', '20261126', '59.99', 'Estorno de compra (Mp *Lojavirtual)'),
      ),
    );

    expect(linhas).toEqual([
      {
        tipo: 'LANCAMENTO',
        data: new Date('2026-12-08T00:00:00.000Z'),
        descricao: 'Mercadolivre*Fulano - Parcela 1/2',
        valor: '17.57',
        parcelaNumero: 1,
        parcelaTotal: 2,
      },
      expect.objectContaining({ tipo: 'LANCAMENTO', valor: '-59.99' }),
    ]);
  });

  it('reconhece o pagamento da fatura e o registra positivo', () => {
    const { linhas } = lerOfx(
      ofxDeCartao(transacao('CREDIT', '20261109', '6704.64', 'Pagamento recebido')),
    );

    expect(linhas[0]).toMatchObject({ tipo: 'PAGAMENTO', valor: '6704.64' });
  });

  it('mantém o estorno que tem o mesmo FITID da compra', () => {
    // O Nubank dá ao estorno o FITID da compra estornada. Deduplicar por ele descartaria o
    // estorno, e a fatura ficaria maior do que a do banco.
    const { linhas } = lerOfx(
      ofxDeCartao(
        transacao('DEBIT', '20261119', '-59.99', 'Ec *Lojavirtual', 'mesmo'),
        transacao('CREDIT', '20261126', '59.99', 'Estorno de compra (Ec *Lojavirtual)', 'mesmo'),
      ),
    );

    expect(linhas.map((l) => l.valor)).toEqual(['59.99', '-59.99']);
  });

  it('aceita o & sem escape que o Nubank exporta, e desfaz as entidades', () => {
    // Um parser de XML estrito recusaria a fatura inteira por causa desta linha.
    const { linhas } = lerOfx(
      ofxDeCartao(
        transacao('DEBIT', '20261117', '-16.00', 'Lanches Exemplo'),
        transacao('DEBIT', '20261117', '-20.00', 'Pao &amp; Cia'),
      ),
    );

    expect(linhas.map((l) => l.descricao)).toEqual(['Lanches Exemplo', 'Pao & Cia']);
  });

  it('lê UTF-8 mesmo com o cabeçalho declarando Windows-1252', () => {
    const texto = ofxDeCartao(transacao('DEBIT', '20261119', '-10.00', 'Taxa de emissão'));

    expect(lerOfx(Buffer.from(texto, 'utf8')).linhas[0]!.descricao).toBe('Taxa de emissão');
  });

  it('lê Windows-1252 quando o arquivo de fato está nele', () => {
    const texto = ofxDeCartao(transacao('DEBIT', '20261119', '-10.00', 'Taxa de emissão'));

    expect(lerOfx(Buffer.from(texto, 'latin1')).linhas[0]!.descricao).toBe('Taxa de emissão');
  });

  it('lê o SGML que não fecha as tags, mesmo com tudo numa linha', () => {
    const texto = `${CABECALHO}
<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205<TRNAMT>-24,50<FITID>1<NAME>Loja Conveniencia</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206<TRNAMT>-52.88<FITID>2<MEMO>Churrascaria Exemplo
</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;

    // Valor com vírgula decimal e descrição só em NAME: os dois aparecem fora do Nubank.
    expect(lerOfx(texto).linhas).toEqual([
      expect.objectContaining({ descricao: 'Loja Conveniencia', valor: '24.50' }),
      expect.objectContaining({ descricao: 'Churrascaria Exemplo', valor: '52.88' }),
    ]);
  });

  it('recusa extrato de conta corrente', () => {
    // Importado num cartão, cada Pix e cada salário viraria gasto na fatura.
    const conta = `${CABECALHO}
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
${transacao('CREDIT', '20261205', '3000.00', 'Salario')}
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    expect(() => lerOfx(conta)).toThrow(/conta corrente/);
  });

  it('recusa OFX de cartão sem nenhuma transação', () => {
    expect(() => lerOfx(ofxDeCartao())).toThrow(/Nenhum lançamento/);
  });
});

describe('escolha do leitor', () => {
  it('reconhece OFX pelo conteúdo, nos dois cabeçalhos', () => {
    expect(ehOfx(ler('ofx/nubank-agosto.ofx'))).toBe(true);
    expect(ehOfx('<?xml version="1.0"?>\n<?OFX OFXHEADER="200"?>\n<OFX>')).toBe(true);
    expect(ehOfx(ler('csv/nubank-agosto.csv'))).toBe(false);
  });

  it('manda cada formato para o seu leitor', () => {
    expect(lerArquivoDeFatura(ler('ofx/nubank-agosto.ofx')).layout).toBe('ofx');
    expect(lerArquivoDeFatura(ler('csv/nubank-agosto.csv')).layout).toBe('nubank');
  });
});
