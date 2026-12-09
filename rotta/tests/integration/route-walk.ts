import { Writable } from 'node:stream';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/logger.js';
import type { Harness } from './harness.js';

/**
 * Всички маршрути на офиса след сесията („METHOD /път“, относително към /api/v1), обходени по стека на Express.
 * Без `/auth` и поканата — те са преди сесията. Тестът за ролите (SPEC инв. 91) удря всеки от тях.
 */

interface Layer {
  rawPath?: unknown;
  route?: { path: unknown; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

const PRE_SESSION = [/^\/auth(\/|$)/, /^\/invite\//];

function collect(stack: Layer[], prefix: string, out: Set<string>): void {
  for (const l of stack) {
    if (l.route && typeof l.route.path === 'string') {
      const path = prefix + l.route.path;
      for (const [m, on] of Object.entries(l.route.methods)) {
        if (on && m !== '_all') out.add(`${m.toUpperCase()} ${path}`);
      }
    } else if (l.handle?.stack) {
      const p = typeof l.rawPath === 'string' && l.rawPath !== '/' ? l.rawPath : '';
      collect(l.handle.stack, prefix + p, out);
    }
  }
}

export function officeRoutePaths(h: Harness): string[] {
  const sink = new Writable({ write: (_c, _e, cb) => cb() });
  const app = createApp({ config: h.config, db: h.db, logger: createLogger(sink) }) as unknown as {
    router: { stack: Layer[] };
  };
  const office = app.router.stack.find((l) => l.rawPath === '/api/v1' && l.handle?.stack);
  if (!office?.handle?.stack) throw new Error('офисът не е намерен в стека');
  const out = new Set<string>();
  collect(office.handle.stack, '', out);
  return [...out].filter((p) => !PRE_SESSION.some((re) => re.test(p.split(' ')[1] ?? ''))).sort();
}
