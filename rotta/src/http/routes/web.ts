import express, { Router } from 'express';
import { join } from 'node:path';

/**
 * Уебът за офиса от `dist/web` на същия адрес (SPEC инв. 49): файловете с хеш — immutable за година,
 * `index.html` — no-cache, SPA fallback за всичко друго освен API-то, линковете за клиенти и служебните пътища.
 */
const RESERVED = /^\/(api|t|c|tiles)(\/|$)|^\/health$|^\/\.well-known(\/|$)/i;
/** Път с разширение е файл: ако го няма, е 404, не index.html. */
const FILE = /\/[^/]+\.[a-z0-9]{1,8}$/i;

export function webRoutes(dir: string): Router {
  const r = Router();
  r.use(
    '/assets',
    express.static(join(dir, 'assets'), {
      immutable: true,
      maxAge: '365d',
      index: false,
      fallthrough: false,
    }),
  );
  r.use(
    express.static(dir, {
      index: false,
      setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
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
