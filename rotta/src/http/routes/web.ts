import express, { Router } from 'express';
import { join, resolve, sep } from 'node:path';
import { precompressed } from '../precompressed.js';

/**
 * Уебът за офиса от `dist/web` на същия адрес (SPEC инв. 49): файловете с хеш — immutable за година,
 * `index.html` — no-cache, SPA fallback за всичко друго освен API-то, линковете за клиенти и служебните пътища.
 */
const RESERVED = /^\/(api|t|c|tiles)(\/|$)|^\/health$|^\/\.well-known(\/|$)/i;
/** Път с разширение е файл: ако го няма, е 404, не index.html. */
const FILE = /\/[^/]+\.[a-z0-9]{1,8}$/i;
/** Снимките на публичния сайт са за търсачките (SPEC инв. 88); всичко друго остава `noindex` (инв. 30). */
const SITE_IMAGE = /\.(webp|png)$/i;
/** Шрифтовете и снимките се сменят рядко: седмица кеш. Имената им нямат хеш, затова без `immutable`;
 *  CSS и скриптовете остават `no-cache` (ETag → 304), за да стигне нов стил веднага след деплой. */
const WEEK_CACHE = /\.(woff2|webp|png)$/i;

export function webRoutes(dir: string): Router {
  const r = Router();
  r.use('/assets', precompressed(join(dir, 'assets')));
  r.use(
    '/assets',
    express.static(join(dir, 'assets'), {
      immutable: true,
      maxAge: '365d',
      index: false,
      fallthrough: false,
    }),
  );
  const siteImages = resolve(dir, 'landing') + sep;
  r.use(
    express.static(dir, {
      index: false,
      setHeaders: (res, file) => {
        res.setHeader(
          'Cache-Control',
          WEEK_CACHE.test(file) ? 'public, max-age=604800' : 'no-cache',
        );
        if (file.startsWith(siteImages) && SITE_IMAGE.test(file)) res.removeHeader('X-Robots-Tag');
      },
    }),
  );
  r.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (RESERVED.test(req.path) || FILE.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(dir, 'index.html'));
  });
  return r;
}
