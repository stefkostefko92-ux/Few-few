import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

/**
 * Уебът за офиса: билдът отива в ../dist/web и се сервира от сървъра на същия адрес (SPEC инв. 49), така че
 * бисквитката и CSP работят без CORS. В разработка /api отива към локалния сървър.
 */
export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    // CSP без inline скриптове: без polyfill-а, който Vite вмъква в index.html.
    modulePreload: { polyfill: false },
    // Библиотеките в отделен файл: сменят се рядко и остават в кеша на браузъра между нашите версии.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] } },
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:4390', changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    css: false,
  },
});
