import { converterValor } from '@controle/shared';
import { ErroDeRegra } from '../erros.js';
import { ehPagamento, extrairParcela } from '../csv/comum.js';
import type { ResultadoDaLeitura } from '../csv/parser.js';
import type { LinhaDaFatura } from '../csv/tipos.js';

/**
 * Leitura de OFX (Open Financial Exchange), o outro formato que os bancos exportam.
 *
 * Devolve as mesmas `LinhaDaFatura` do CSV, de propósito: a regra de idempotência, de
 * parcelamento e de pagamento mora no serviço de importação e não precisa saber de que
 * formato a linha veio. A consequência que importa é que a **mesma compra gera o mesmo
 * hash** nos dois formatos — importar o OFX e depois o CSV do mesmo mês não duplica nada.
 *
 * Por isso o `FITID` não entra em lugar nenhum. Ele seria a chave natural, mas o Nubank dá
 * ao estorno o mesmo `FITID` da compra estornada: deduplicar por ele descartaria o estorno
 * e a fatura ficaria maior do que a do banco.
 */

/** O texto começa como OFX: cabeçalho SGML (`OFXHEADER:`) ou XML com a tag raiz. */
export function ehOfx(conteudo: Buffer | string): boolean {
  const inicio = decodificar(conteudo).slice(0, 2048).trimStart();

  return /^OFXHEADER\s*:/i.test(inicio) || (/^<\?xml/i.test(inicio) && /<OFX>/i.test(inicio));
}

/**
 * O cabeçalho SGML declara `CHARSET:1252`, mas o Nubank grava UTF-8. Confiar no cabeçalho
 * transformaria "emissão" em "emissÃ£o". Lê como UTF-8 e só cai para Windows-1252 quando
 * o UTF-8 não é válido — o caso do banco que de fato grava no que declara.
 */
function decodificar(conteudo: Buffer | string): string {
  if (typeof conteudo === 'string') return conteudo;

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(conteudo);
  } catch {
    return new TextDecoder('windows-1252').decode(conteudo);
  }
}

/**
 * Desfaz as entidades de XML. O `&` **solto** fica como está: o Nubank exporta
 * "Lanchinhos & Cia" sem escapar, e é por isso que este leitor não usa parser de XML —
 * um parser estrito pararia nessa linha e recusaria a fatura inteira.
 */
function decodificarEntidades(texto: string): string {
  return texto
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

/**
 * Valor de uma tag folha dentro de um bloco.
 *
 * Termina no primeiro `<` ou quebra de linha, o que cobre as duas variantes: o OFX 1.x
 * SGML, em que a tag folha não fecha (`<TRNAMT>-8.99` e a próxima tag em seguida, às vezes
 * na mesma linha), e o XML, em que fecha (`<TRNAMT>-8.99</TRNAMT>`).
 */
function tag(bloco: string, nome: string): string | undefined {
  const achado = new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i').exec(bloco);
  const valor = achado?.[1]?.trim();

  return valor ? decodificarEntidades(valor) : undefined;
}

/**
 * Data em `AAAAMMDD[HHMMSS[.XXX]][fuso]`. Só o dia interessa: os bancos mandam a hora
 * zerada, e o fuso só serviria para mudar a data de dia — o que faria a mesma compra cair
 * em dias diferentes no CSV e no OFX, e duplicar.
 */
function converterDataOfx(texto: string): Date | null {
  const achado = /^(\d{4})(\d{2})(\d{2})/.exec(texto.trim());

  if (!achado) return null;

  const [, ano, mes, dia] = achado;
  const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));

  return data.getUTCMonth() === Number(mes) - 1 && data.getUTCDate() === Number(dia) ? data : null;
}

/** Troca o sinal sem passar por `Number`, para os centavos chegarem como vieram. */
function inverterSinal(valor: string): string {
  return valor.startsWith('-') ? valor.slice(1) : `-${valor}`;
}

function converterTransacao(bloco: string): LinhaDaFatura | null {
  const data = converterDataOfx(tag(bloco, 'DTPOSTED') ?? '');
  const valorNoOfx = converterValor(tag(bloco, 'TRNAMT') ?? '');
  // O Nubank só preenche `MEMO`; outros bancos põem o estabelecimento em `NAME`.
  const descricao = tag(bloco, 'MEMO') ?? tag(bloco, 'NAME') ?? tag(bloco, 'PAYEE');

  if (!data || valorNoOfx === null || !descricao) return null;

  const pagamento = ehPagamento(descricao) || tag(bloco, 'TRNTYPE')?.toUpperCase() === 'PAYMENT';
  const parcela = extrairParcela(descricao);

  // No OFX a compra é negativa (saiu da conta) e o estorno e o pagamento são positivos — o
  // contrário do CSV do mesmo banco. Inverter aqui é o que faz a linha ficar igual à do CSV:
  // compra positiva, estorno negativo, e o hash de deduplicação coincide.
  const valor = inverterSinal(valorNoOfx);

  return {
    tipo: pagamento ? 'PAGAMENTO' : 'LANCAMENTO',
    data,
    descricao,
    // Mesma regra do CSV: pagamento é quanto se pagou, sempre positivo.
    valor: pagamento ? valor.replace('-', '') : valor,
    parcelaNumero: parcela.numero,
    parcelaTotal: parcela.total,
  };
}

export function lerOfx(conteudo: Buffer | string): ResultadoDaLeitura {
  const bruto = decodificar(conteudo);
  const texto = bruto.charCodeAt(0) === 0xfeff ? bruto.slice(1) : bruto;

  if (texto.trim() === '') {
    throw new ErroDeRegra('O arquivo está vazio');
  }

  // Extrato de conta corrente também é OFX válido, e importá-lo num cartão lançaria cada
  // Pix e cada salário como gasto na fatura.
  if (!/<CREDITCARDMSGSRSV1>/i.test(texto)) {
    throw new ErroDeRegra(
      /<BANKMSGSRSV1>/i.test(texto)
        ? 'Este OFX é um extrato de conta corrente, não a fatura de um cartão'
        : 'O arquivo OFX não tem fatura de cartão de crédito',
    );
  }

  // Cada bloco vai até o fechamento, ou até o próximo bloco, para o SGML que não fecha.
  const blocos = texto.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];

  const linhas: LinhaDaFatura[] = [];
  let ignoradas = 0;

  for (const bloco of blocos) {
    const linha = converterTransacao(bloco);

    if (linha) {
      linhas.push(linha);
    } else {
      ignoradas += 1;
    }
  }

  if (linhas.length === 0) {
    throw new ErroDeRegra('Nenhum lançamento foi reconhecido no arquivo');
  }

  return { layout: 'ofx', linhas, ignoradas };
}
