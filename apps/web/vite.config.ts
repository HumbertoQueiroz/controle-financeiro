/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const raiz = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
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
});
