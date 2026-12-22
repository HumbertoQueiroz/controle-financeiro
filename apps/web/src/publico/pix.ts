/**
 * Pix "copia e cola" (BR Code estático) para a página de apoio.
 *
 * O formato é o EMV QR Code do Banco Central: campos `ID + tamanho + valor`, encerrados por
 * um CRC16 de todo o resto. Sem valor no código, a pessoa digita quanto quer mandar no app
 * do banco. O mesmo texto vira o QR Code (`scripts/gerar-qr-pix.mts`), então os dois nunca
 * divergem.
 *
 * Nome e cidade são só informativos: o app do banco mostra o titular real da chave antes
 * de confirmar o pagamento.
 */
export const CHAVE_PIX = '30c12e3d-fc2d-40c8-8841-0a45ccb241cf';
const NOME_DO_RECEBEDOR = 'HUMBERTO QUEIROZ';
const CIDADE_DO_RECEBEDOR = 'CAMPO VERDE';

function campo(id: string, valor: string): string {
  return `${id}${String(valor.length).padStart(2, '0')}${valor}`;
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como o padrão do Pix exige. */
export function crc16(texto: string): string {
  let crc = 0xffff;

  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function montarPixCopiaECola(
  chave = CHAVE_PIX,
  nome = NOME_DO_RECEBEDOR,
  cidade = CIDADE_DO_RECEBEDOR,
): string {
  const semCrc = [
    campo('00', '01'),
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)),
    campo('52', '0000'),
    campo('53', '986'),
    campo('58', 'BR'),
    campo('59', nome.slice(0, 25)),
    campo('60', cidade.slice(0, 15)),
    // "***" é o identificador de transação de um código estático, sem cobrança atrelada.
    campo('62', campo('05', '***')),
    '6304',
  ].join('');

  return semCrc + crc16(semCrc);
}

export const PIX_COPIA_E_COLA = montarPixCopiaECola();
