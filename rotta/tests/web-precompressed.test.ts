import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { request, type Server } from 'node:http';
import express from 'express';
import { webRoutes } from '../src/http/routes/web.js';

/**
 * Предварително компресираните файлове на уеба (SPEC инв. 49): билдът пише `.br` и `.gz` до всеки скрипт и стил,
 * сървърът дава най-добрия, който браузърът приема — без компресия при всяка заявка.
 */

let server: Server;
let base = '';
let dir = '';
const JS = `export const x = ${JSON.stringify('rotta '.repeat(400))};\n`;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rotta-pre-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>Rotta</title>');
  await writeFile(join(dir, 'assets', 'app-1a2b3c.js'), JS);
  await writeFile(
    join(dir, 'assets', 'app-1a2b3c.css'),
    `.a{color:red}${'.b{margin:0}'.repeat(200)}`,
  );
  await writeFile(join(dir, 'assets', 'tiny-9f8e7d.js'), 'void 0');
  await writeFile(join(dir, 'secret.js'), 'nope');
  const r = spawnSync('node', [resolve('web/scripts/precompress.mjs'), join(dir, 'assets')], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const app = express();
  app.use(webRoutes(dir));
  server = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((ok) => server.close(() => ok())));

interface Raw {
  status: number;
  headers: { get: (name: string) => string | null };
  body: Buffer;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<Buffer>;
}

/** Суровите байтове: fetch на Node разкомпресира сам, а тук проверяваме какво праща сървърът. */
const get = (path: string, enc: string | null, method = 'GET'): Promise<Raw> =>
  new Promise((ok, fail) => {
    const req = request(
      base + path,
      { method, headers: enc === null ? {} : { 'accept-encoding': enc } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          ok({
            status: res.statusCode ?? 0,
            headers: {
              get: (n) => {
                const v = res.headers[n.toLowerCase()];
                return v === undefined ? null : Array.isArray(v) ? v.join(', ') : v;
              },
            },
            body,
            text: async () => body.toString(),
            arrayBuffer: async () => body,
          });
        });
      },
    );
    req.on('error', fail);
    req.end();
  });

test('49: билдът пише .br и .gz само за скриптове и стилове над 1 KB; разкомпресирани = оригинала', async () => {
  const files = (await readdir(join(dir, 'assets'))).sort();
  assert.deepEqual(files, [
    'app-1a2b3c.css',
    'app-1a2b3c.css.br',
    'app-1a2b3c.css.gz',
    'app-1a2b3c.js',
    'app-1a2b3c.js.br',
    'app-1a2b3c.js.gz',
    'tiny-9f8e7d.js',
  ]);
  const br = await readFile(join(dir, 'assets', 'app-1a2b3c.js.br'));
  const gz = await readFile(join(dir, 'assets', 'app-1a2b3c.js.gz'));
  assert.equal(brotliDecompressSync(br).toString(), JS);
  assert.equal(gunzipSync(gz).toString(), JS);
  assert.ok(br.length < gz.length && gz.length < JS.length);
});

test('49: br за браузър, който го приема; gzip иначе; суровият без Accept-Encoding', async () => {
  const br = await get('/assets/app-1a2b3c.js', 'gzip, deflate, br, zstd');
  assert.equal(br.status, 200);
  assert.equal(br.headers.get('content-encoding'), 'br');
  assert.match(br.headers.get('content-type') ?? '', /javascript/);
  assert.match(br.headers.get('vary') ?? '', /Accept-Encoding/i);
  assert.match(br.headers.get('cache-control') ?? '', /immutable/);
  assert.equal(brotliDecompressSync(Buffer.from(await br.arrayBuffer())).toString(), JS);

  const gz = await get('/assets/app-1a2b3c.js', 'gzip');
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
  assert.equal(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString(), JS);

  const raw = await get('/assets/app-1a2b3c.js', null);
  assert.equal(raw.headers.get('content-encoding'), null);
  assert.equal(await raw.text(), JS);
  assert.match(
    raw.headers.get('vary') ?? '',
    /Accept-Encoding/i,
    'и суровият казва на кеша, че има варианти',
  );

  const css = await get('/assets/app-1a2b3c.css', 'br');
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);
});

test('49: q=0 изключва кодирането; файл без компресиран вариант и HEAD работят', async () => {
  const noBr = await get('/assets/app-1a2b3c.js', 'br;q=0, gzip;q=0.5');
  assert.equal(noBr.headers.get('content-encoding'), 'gzip');
  const none = await get('/assets/app-1a2b3c.js', 'br;q=0, gzip;q=0');
  assert.equal(none.headers.get('content-encoding'), null);
  const tiny = await get('/assets/tiny-9f8e7d.js', 'br');
  assert.equal(tiny.headers.get('content-encoding'), null);
  assert.equal(await tiny.text(), 'void 0');
  const head = await get('/assets/app-1a2b3c.js', 'br', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-encoding'), 'br');
});

test('49: пряко искане на .br и пътища извън assets не минават', async () => {
  assert.equal((await get('/assets/app-1a2b3c.js.br', 'br')).status, 404);
  // express.static отказва пътя с „..“ (403) — файлът извън assets не излиза.
  const out = await get('/assets/..%2fsecret.js', 'br');
  assert.ok(out.status === 403 || out.status === 404, String(out.status));
  assert.ok(!out.body.toString().includes('nope'));
  assert.equal((await get('/assets/missing-000000.js', 'br')).status, 404);
});
