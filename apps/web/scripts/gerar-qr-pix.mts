import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { PIX_COPIA_E_COLA } from '../src/publico/pix';

/**
 * Gera o QR Code do Pix da página Apoie (`public/apoie/qr-pix.svg`) a partir do mesmo texto
 * que a página mostra como "copia e cola": trocar a chave em `src/publico/pix.ts` e rodar
 * de novo mantém os dois iguais.
 *
 * SVG, e não PNG: fica nítido em qualquer tela e pesa pouco. Margem de 2 módulos e fundo
 * branco fixo, porque leitor de QR em tema escuro não lê módulo claro sobre fundo escuro.
 *
 * Rode com: pnpm --filter @controle/web qr-pix
 */
const destino = resolve(dirname(fileURLToPath(import.meta.url)), '../public/apoie');
mkdirSync(destino, { recursive: true });

const svg = await QRCode.toString(PIX_COPIA_E_COLA, {
  type: 'svg',
  errorCorrectionLevel: 'M',
  margin: 2,
  color: { dark: '#18181b', light: '#ffffff' },
});

writeFileSync(resolve(destino, 'qr-pix.svg'), svg, 'utf8');
console.warn('qr-pix.svg gerado');
