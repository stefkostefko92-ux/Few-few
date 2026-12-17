import { existsSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';

/**
 * Предварително компресираните скриптове и стилове на уеба (SPEC инв. 49): билдът пише `.br` и `.gz` до файла
 * (`web/scripts/precompress.mjs`), тук се дава най-добрият, който браузърът приема. Списъкът се чете веднъж —
 * папката на версията не се мени, докато сървърът работи.
 */

type Encoding = 'br' | 'gzip';
const SUFFIX: Record<Encoding, string> = { br: '.br', gzip: '.gz' };
const NAME = /^\/[A-Za-z0-9._-]+\.(js|css)$/;
const COMPRESSED = /\.(br|gz)$/i;

/** Кодирането с най-високо q (> 0); при равенство — br. `*` приема и двете. */
export function pickEncoding(header: string | undefined): Encoding | null {
  if (!header) return null;
  const q: Partial<Record<Encoding | '*', number>> = {};
  for (const part of header.split(',')) {
    const [rawName, ...params] = part.trim().split(';');
    const name = (rawName ?? '').trim().toLowerCase();
    if (name !== 'br' && name !== 'gzip' && name !== '*') continue;
    const qp = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const value = qp ? Number(qp.slice(2)) : 1;
    q[name] = Number.isFinite(value) ? value : 0;
  }
  const of = (e: Encoding): number => q[e] ?? q['*'] ?? 0;
  const br = of('br');
  const gz = of('gzip');
  if (br <= 0 && gz <= 0) return null;
  return br >= gz ? 'br' : 'gzip';
}

export function precompressed(dir: string) {
  const files = new Set(existsSync(dir) ? readdirSync(dir) : []);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    // Компресираният файл е вариант, не адрес: пряко искане — 404.
    if (COMPRESSED.test(req.path)) {
      res.status(404).end();
      return;
    }
    res.vary('Accept-Encoding');
    if (!NAME.test(req.path)) return next();
    const name = req.path.slice(1);
    const enc = pickEncoding(req.get('accept-encoding'));
    if (!enc || !files.has(name + SUFFIX[enc])) return next();
    res.type(extname(name));
    res.setHeader('Content-Encoding', enc);
    res.sendFile(join(dir, name + SUFFIX[enc]), { maxAge: '365d', immutable: true }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  };
}
