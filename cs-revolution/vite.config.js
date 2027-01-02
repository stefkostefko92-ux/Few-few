import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Публичният сайт е чист статичен HTML в public/ (правят го скриптовете — scripts/regen.sh) и се копира в dist/
// както е. Vite сглобява само /admin/ — собствен малък бъндъл с React, който посетителят на сайта не тегли.
// nginx няма SPA fallback, затова /admin/ трябва да е истински dist/admin/index.html.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      compress: { drop_console: true, drop_debugger: true },
    },
    rollupOptions: {
      input: { admin: 'admin/index.html' },
      output: { manualChunks: { react: ['react', 'react-dom'] } },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
});
