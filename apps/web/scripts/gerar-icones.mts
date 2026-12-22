import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Gera os ícones PNG do app instalável (PWA) a partir do mesmo desenho do favicon.svg.
 *
 * O SVG sozinho não basta: o Chrome no Android só oferece "Instalar app" com ícones PNG de
 * 192 e 512 px no manifesto, e o iOS ignora SVG no `apple-touch-icon` — sem PNG, a tela
 * inicial do iPhone mostra um print da página no lugar do ícone.
 *
 * Três variantes, porque cada sistema recorta o ícone de um jeito:
 * - `icone-*.png` (purpose "any"): cantos arredondados e transparentes, como o favicon;
 * - `icone-mascaravel-512.png` (purpose "maskable"): fundo até a borda, porque o Android
 *   aplica a própria máscara (círculo, gota, quadrado) e um canto transparente viraria
 *   um buraco branco;
 * - `apple-touch-icon.png`: fundo até a borda e sem transparência, que o iOS pinta de preto.
 *
 * As barras ficam dentro do círculo de 40% do centro, a zona segura do ícone mascarável,
 * então a mesma geometria serve às três. Montado à mão com o `zlib` do Node, como o
 * og-image, para não trazer biblioteca gráfica nativa ao projeto.
 *
 * Rode com: pnpm --filter @controle/web icones
 */

type Rgba = [number, number, number, number];

const DESTAQUE: Rgba = [0x4f, 0x46, 0xe5, 255];
// A barra menor do favicon é branca com 65% de opacidade sobre o índigo: já misturada aqui.
const BARRA_MENOR: Rgba = [0xc7, 0xc4, 0xf5, 255];
const CLARO: Rgba = [0xff, 0xff, 0xff, 255];

/** Retângulo arredondado na grade de 32 do favicon.svg. */
type Forma = { x: number; y: number; largura: number; altura: number; raio: number; cor: Rgba };

const BARRAS: Forma[] = [
  { x: 8, y: 15, largura: 5, altura: 10, raio: 1.5, cor: BARRA_MENOR },
  { x: 19, y: 7, largura: 5, altura: 18, raio: 1.5, cor: CLARO },
];

function dentro(forma: Forma, x: number, y: number): boolean {
  if (x < forma.x || x > forma.x + forma.largura || y < forma.y || y > forma.y + forma.altura) {
    return false;
  }

  const dx = Math.max(forma.x + forma.raio - x, x - (forma.x + forma.largura - forma.raio), 0);
  const dy = Math.max(forma.y + forma.raio - y, y - (forma.y + forma.altura - forma.raio), 0);

  return dx * dx + dy * dy <= forma.raio * forma.raio;
}

/** Cor de um ponto da grade de 32; `null` é transparente. */
function corEm(x: number, y: number, cantosArredondados: boolean): Rgba | null {
  const fundo: Forma = {
    x: 0,
    y: 0,
    largura: 32,
    altura: 32,
    raio: cantosArredondados ? 7 : 0,
    cor: DESTAQUE,
  };

  if (!dentro(fundo, x, y)) return null;

  return BARRAS.find((barra) => dentro(barra, x, y))?.cor ?? DESTAQUE;
}

// 4x4 amostras por pixel: sem isso as bordas das barras saem serrilhadas no ícone de 192.
const AMOSTRAS = 4;

function desenhar(lado: number, cantosArredondados: boolean): Buffer {
  const pixels = Buffer.alloc(lado * lado * 4);
  const escala = 32 / lado;

  for (let py = 0; py < lado; py += 1) {
    for (let px = 0; px < lado; px += 1) {
      const soma = [0, 0, 0, 0];

      for (let sy = 0; sy < AMOSTRAS; sy += 1) {
        for (let sx = 0; sx < AMOSTRAS; sx += 1) {
          const cor = corEm(
            (px + (sx + 0.5) / AMOSTRAS) * escala,
            (py + (sy + 0.5) / AMOSTRAS) * escala,
            cantosArredondados,
          );

          if (!cor) continue;

          // Soma pré-multiplicada pelo alfa, para a borda não puxar para o preto.
          soma[0]! += cor[0];
          soma[1]! += cor[1];
          soma[2]! += cor[2];
          soma[3]! += 255;
        }
      }

      const cobertas = soma[3]! / 255;
      const posicao = (py * lado + px) * 4;

      if (cobertas === 0) continue;

      pixels[posicao] = Math.round(soma[0]! / cobertas);
      pixels[posicao + 1] = Math.round(soma[1]! / cobertas);
      pixels[posicao + 2] = Math.round(soma[2]! / cobertas);
      pixels[posicao + 3] = Math.round(soma[3]! / (AMOSTRAS * AMOSTRAS));
    }
  }

  return pixels;
}

const TABELA_CRC = Array.from({ length: 256 }, (_, indice) => {
  let valor = indice;

  for (let bit = 0; bit < 8; bit += 1) {
    valor = valor & 1 ? 0xedb88320 ^ (valor >>> 1) : valor >>> 1;
  }

  return valor >>> 0;
});

function crc32(dados: Buffer): number {
  let valor = 0xffffffff;

  for (const byte of dados) {
    valor = TABELA_CRC[(valor ^ byte) & 0xff]! ^ (valor >>> 8);
  }

  return (valor ^ 0xffffffff) >>> 0;
}

function bloco(tipo: string, dados: Buffer): Buffer {
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length);

  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo));

  return Buffer.concat([tamanho, corpo, crc]);
}

function png(lado: number, pixels: Buffer, comAlfa: boolean): Buffer {
  const canais = comAlfa ? 4 : 3;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = comAlfa ? 6 : 2; // RGBA ou RGB

  const linhas: Buffer[] = [];

  for (let linha = 0; linha < lado; linha += 1) {
    // Cada linha começa com o byte de filtro; 0 = sem filtro.
    linhas.push(Buffer.from([0]));

    for (let coluna = 0; coluna < lado; coluna += 1) {
      const posicao = (linha * lado + coluna) * 4;
      linhas.push(pixels.subarray(posicao, posicao + canais));
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', deflateSync(Buffer.concat(linhas), { level: 9 })),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

const publico = resolve(dirname(fileURLToPath(import.meta.url)), '../public');

const icones = [
  { arquivo: 'icone-192.png', lado: 192, arredondado: true, alfa: true },
  { arquivo: 'icone-512.png', lado: 512, arredondado: true, alfa: true },
  { arquivo: 'icone-mascaravel-512.png', lado: 512, arredondado: false, alfa: false },
  { arquivo: 'apple-touch-icon.png', lado: 180, arredondado: false, alfa: false },
];

for (const icone of icones) {
  const dados = png(icone.lado, desenhar(icone.lado, icone.arredondado), icone.alfa);

  writeFileSync(resolve(publico, icone.arquivo), dados);
  console.warn(`${icone.arquivo}: ${icone.lado}px, ${(dados.length / 1024).toFixed(1)} kB`);
}
