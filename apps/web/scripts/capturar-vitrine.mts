import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/**
 * Tira as capturas de tela do carrossel da página inicial (`public/vitrine/`).
 *
 * As imagens são do próprio app, rodando local com uma conta de demonstração: uma imagem
 * desenhada à parte envelheceria a cada mudança de tela sem ninguém notar.
 *
 * Precisa da API e da web no ar (`pnpm dev`) e de uma conta com dados de exemplo, passada
 * por variável de ambiente para a senha nunca entrar no repositório:
 *
 *   VITRINE_EMAIL=... VITRINE_SENHA=... VITRINE_ROLE=<id do rolê> VITRINE_MES=AAAA-MM pnpm --filter @controle/web vitrine
 */

const WEB = process.env.VITRINE_WEB ?? 'http://localhost:5173';
const API = process.env.VITRINE_API ?? 'http://localhost:4000';
const { VITRINE_EMAIL: email, VITRINE_SENHA: senha, VITRINE_ROLE: role } = process.env;

if (!email || !senha || !role) {
  throw new Error('Defina VITRINE_EMAIL, VITRINE_SENHA e VITRINE_ROLE.');
}

const destino = resolve(dirname(fileURLToPath(import.meta.url)), '../public/vitrine');
mkdirSync(destino, { recursive: true });

// O mês das telas mensais. Fixo, para as capturas mostrarem o mês em que os dados de
// exemplo estão, e não o mês corrente, que pode estar vazio.
const mes = process.env.VITRINE_MES ?? new Date().toISOString().slice(0, 7);

const CAPTURAS = [
  { arquivo: 'role.jpg', caminho: `/app/roles/${role}` },
  { arquivo: 'a-receber.jpg', caminho: `/app/a-receber?mes=${mes}` },
  { arquivo: 'participantes.jpg', caminho: `/app/participantes?mes=${mes}` },
];

const navegador = await chromium.launch();
const contexto = await navegador.newContext({
  viewport: { width: 390, height: 780 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
  locale: 'pt-BR',
});

const login = await contexto.request.post(`${API}/auth/login`, {
  data: { email, senha },
  headers: { Origin: WEB },
});
if (!login.ok()) throw new Error(`login recusado: ${login.status()}`);

const pagina = await contexto.newPage();

for (const { arquivo, caminho } of CAPTURAS) {
  await pagina.goto(`${WEB}${caminho}`, { waitUntil: 'networkidle' });
  // Os esqueletos de carregamento somem depois da última resposta; um respiro garante.
  await pagina.waitForTimeout(2500);
  await pagina.screenshot({ path: resolve(destino, arquivo), type: 'jpeg', quality: 82 });
  console.warn(`capturado: ${arquivo}`);
}

await navegador.close();
