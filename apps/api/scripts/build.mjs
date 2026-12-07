import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Empacota a API num único `dist/server.js`.
 *
 * O `tsc` sozinho não serve para produção aqui: `@controle/shared` é consumido como fonte
 * `.ts` (é assim que a web também o usa), então o JS emitido pelo `tsc` importa um `.ts` que o
 * Node não executa — `node dist/server.js` caía com ERR_MODULE_NOT_FOUND. Aqui o pacote
 * compartilhado entra no bundle, e o resto das dependências continua sendo lido de
 * `node_modules` (`packages: 'external'`): o Prisma e o bcrypt trazem binário nativo, que não
 * se empacota.
 *
 * O `tsc --noEmit` do script de build continua sendo quem checa os tipos; o esbuild só
 * remove a anotação.
 */
const aqui = (caminho) => fileURLToPath(new URL(caminho, import.meta.url));

rmSync(aqui('../dist'), { recursive: true, force: true });

await build({
  entryPoints: [aqui('../src/server.ts')],
  outfile: aqui('../dist/server.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  alias: { '@controle/shared': aqui('../../../packages/shared/src/index.ts') },
  logLevel: 'info',
});
