import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/**
 * Gera os PNGs do app instalável e a imagem de compartilhamento a partir do favicon.svg,
 * que é a fonte única da marca (o ícone do Peculium).
 *
 * O SVG sozinho não basta: o Chrome no Android só oferece "Instalar app" com ícones PNG de
 * 192 e 512 px no manifesto, o iOS ignora SVG no `apple-touch-icon`, e WhatsApp e
 * Facebook não mostram SVG no preview de link.
 *
 * Variantes, porque cada sistema recorta o ícone de um jeito:
 * - `icone-*.png` (purpose "any"): cantos arredondados e transparentes, como o favicon;
 * - `icone-mascaravel-512.png` (purpose "maskable"): fundo até a borda, porque o Android
 *   aplica a própria máscara e um canto transparente viraria buraco branco;
 * - `apple-touch-icon.png`: fundo até a borda, sem transparência, que o iOS pinta de preto.
 *
 * O "P" fica a menos de 30% do centro, dentro da zona segura de 40% do ícone mascarável,
 * então a mesma geometria serve às três.
 *
 * Renderiza com o Chromium do Playwright, que o projeto já tem para os testes e2e: o
 * degradê e o arco do "P" desenhados à mão sairiam serrilhados.
 *
 * Rode com: pnpm --filter @controle/web icones
 */

const publico = resolve(dirname(fileURLToPath(import.meta.url)), '../public');
const favicon = readFileSync(resolve(publico, 'favicon.svg'), 'utf8');
// Fundo até a borda: tira o arredondamento do retângulo de fundo.
const faviconQuadrado = favicon.replace(/rx="15"/, 'rx="0"');

const icones = [
  { arquivo: 'icone-192.png', lado: 192, svg: favicon, transparente: true },
  { arquivo: 'icone-512.png', lado: 512, svg: favicon, transparente: true },
  { arquivo: 'icone-mascaravel-512.png', lado: 512, svg: faviconQuadrado, transparente: false },
  { arquivo: 'apple-touch-icon.png', lado: 180, svg: faviconQuadrado, transparente: false },
];

const navegador = await chromium.launch();

try {
  for (const icone of icones) {
    const pagina = await navegador.newPage({
      viewport: { width: icone.lado, height: icone.lado },
    });
    const svg = icone.svg.replace('<svg ', `<svg width="${icone.lado}" height="${icone.lado}" `);

    await pagina.setContent(
      `<html><body style="margin:0;background:transparent">${svg}</body></html>`,
    );

    const png = await pagina.screenshot({ omitBackground: icone.transparente });

    writeFileSync(resolve(publico, icone.arquivo), png);
    console.warn(`${icone.arquivo}: ${icone.lado}px, ${(png.length / 1024).toFixed(1)} kB`);
    await pagina.close();
  }

  // Imagem de compartilhamento (Open Graph), 1200x630: o ícone e o nome sobre fundo escuro.
  const pagina = await navegador.newPage({ viewport: { width: 1200, height: 630 } });

  await pagina.setContent(`
    <html>
      <body style="margin:0;width:1200px;height:630px;display:flex;flex-direction:column;
        align-items:center;justify-content:center;gap:40px;background:#09090b;
        font-family:'Segoe UI',system-ui,sans-serif">
        ${favicon.replace('<svg ', '<svg width="220" height="220" ')}
        <div style="display:flex;flex-direction:column;align-items:center;gap:12px">
          <div style="color:#f4f6ff;font-size:72px;font-weight:700;letter-spacing:-1px">Peculium</div>
          <div style="color:#a1a1aa;font-size:30px">Fatura de cartão, contas da família e o rateio do rolê</div>
        </div>
        <div style="position:fixed;left:0;right:0;bottom:0;height:10px;
          background:linear-gradient(90deg,#4338CA,#B923CC)"></div>
      </body>
    </html>`);

  const og = await pagina.screenshot();

  writeFileSync(resolve(publico, 'og-image.png'), og);
  console.warn(`og-image.png: 1200x630, ${(og.length / 1024).toFixed(1)} kB`);
} finally {
  await navegador.close();
}
