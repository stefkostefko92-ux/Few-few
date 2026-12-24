import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { z } from 'zod';
import { createLogger, safeIssues } from '../src/logger.js';

function capture(): { lines: string[]; stream: Writable } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { lines, stream };
}

test('в логовете няма координати, имейли, токени и пароли (инв. 21)', () => {
  const { lines, stream } = capture();
  const log = createLogger(stream);
  log.info(
    {
      lat: 44.49489,
      lng: 11.34262,
      sample: { lat: 45.1, lng: 9.2 },
      email: 'autista@example.it',
      password: 'segreto-lungo-123',
      accessToken: 'eyJhbGciOi.secret',
      refreshToken: 'abc.def',
      code: 'id.secretpart',
      req: { headers: { authorization: 'Bearer x', cookie: 'rotta_session=x' } },
    },
    'проба',
  );
  const out = lines.join('');
  assert.ok(out.includes('проба'), 'контрол: логерът наистина е записал реда');
  for (const leak of [
    '44.49489',
    '11.34262',
    '45.1',
    'autista@example.it',
    'segreto-lungo-123',
    'eyJhbGciOi',
    'abc.def',
    'secretpart',
    'Bearer x',
    'rotta_session=x',
  ]) {
    assert.ok(!out.includes(leak), `изтича: ${leak}`);
  }
});

test('грешките на валидацията се логват само с път и код, без стойностите (H6)', () => {
  const r = z
    .object({ lat: z.number().max(90), email: z.email() })
    .safeParse({ lat: 912.3456, email: 'not-an-email@@x' });
  assert.equal(r.success, false);
  if (r.success) return;
  const issues = safeIssues(r.error);
  const text = JSON.stringify(issues);
  assert.ok(!text.includes('912.3456'));
  assert.ok(!text.includes('not-an-email'));
  assert.deepEqual(
    issues.map((i) => i.path),
    ['lat', 'email'],
  );
  for (const i of issues) assert.deepEqual(Object.keys(i).sort(), ['code', 'path']);
});
