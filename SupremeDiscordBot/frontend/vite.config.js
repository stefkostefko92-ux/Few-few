// frontend/vite.config.js
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { buildEnvProblems } from "./scripts/env-guard.mjs";

// Версията идва от package.json — ЕДИН източник. Закованият низ в интерфейса
// („v2.3 SUPREME“) беше разминат с цял мажор спрямо реалната версия, защото
// остаряването му не чупи нищо и никой не се сеща да го пипне.
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

export default defineConfig(({ command, mode }) => {
  // Примерни стойности от .env.example (фирма, имейл, client id) не стигат до продукцията:
  // продукционният билд спира, `npm run dev` само предупреждава (scripts/env-guard.mjs).
  const problems = buildEnvProblems({ ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env });
  if (problems.length && command === "build" && mode === "production") {
    throw new Error(`Примерни стойности във frontend/.env:\n  - ${problems.join("\n  - ")}`);
  }
  for (const p of problems) console.warn(`⚠️  ${p}`);
  return {
    define: {
      __APP_VERSION__: JSON.stringify(version),
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          // Split stable vendor code from app code so returning visitors keep the
          // cached vendor chunk and the landing-page chunk stays small (CWV/LCP).
          // Vite 8 bundles with Rolldown (not Rollup): the object form of
          // manualChunks is removed and the function form is deprecated, so we use
          // Rolldown's advancedChunks.groups (test-based) — the forward-compatible API.
          advancedChunks: {
            groups: [
              { name: "vendor", test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|@tanstack[\\/]react-query|axios)[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: "http://localhost:3000",
          changeOrigin: true,
        },
        "/archive": {
          target: "http://localhost:3000",
          changeOrigin: true,
        },
        "/public": {
          target: "http://localhost:3000",
          changeOrigin: true,
        },
        // Пренасочването към сървъра за поддръжка е на backend-а (routes/support.js).
        "/support": {
          target: "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
  };
});
