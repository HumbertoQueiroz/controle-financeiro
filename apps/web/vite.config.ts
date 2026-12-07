/// <reference types="vitest" />
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const raiz = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => {
  // Sem `VITE_API_URL` o cliente cai no endereço de desenvolvimento, e um build de produção
  // com `localhost` dentro sobe "normal": a tela abre, e toda chamada falha com um genérico
  // "Failed to fetch". Falhar aqui, no build, é o único ponto em que a causa ainda é óbvia.
  const variaveis = loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), 'VITE_');

  if (mode === 'production' && !variaveis.VITE_API_URL && !process.env.VITE_API_URL) {
    throw new Error(
      'VITE_API_URL não definida: configure o endereço público da API (ex.: https://api.seudominio.com) nas variáveis do projeto na Vercel.',
    );
  }

  return {
    // O `.env` do projeto é **um só, na raiz**, e o Vite procura o dele na pasta do app.
    // Sem isto, `VITE_API_URL` chegava sempre indefinido e o cliente caía no endereço
    // fixo do fallback — que por coincidência era o valor padrão, então o erro ficou
    // invisível até o dia em que a porta da API mudou e a tela passou a dizer só
    // "Failed to fetch".
    //
    // Só variáveis com o prefixo `VITE_` são expostas ao navegador, então o segredo do JWT
    // e a senha do banco continuam fora do pacote.
    envDir: fileURLToPath(new URL('../..', import.meta.url)),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // Os documentos legais são lidos de Docs/legal para existir uma única versão do
        // texto: uma cópia aqui divergiria um dia da versão que o usuário aceitou, e é o
        // texto aceito que precisa ser demonstrável.
        '@legal': fileURLToPath(new URL('../../Docs/legal', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      // Sem isto o servidor de desenvolvimento recusa servir arquivos fora de apps/web.
      fs: { allow: [raiz, fileURLToPath(new URL('../..', import.meta.url))] },
    },
    build: {
      // Sem sourcemap em produção: o mapa reconstrói o código original e não há motivo para
      // publicá-lo junto de um app financeiro.
      sourcemap: false,
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
    },
  };
});
