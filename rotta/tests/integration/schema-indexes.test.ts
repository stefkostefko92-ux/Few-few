import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DB_URL, enabled, startHarness, type Harness } from './harness.js';

/**
 * Всеки външен ключ има индекс, който започва с неговите колони. PostgreSQL не го прави сам: без него триенето на
 * реда отгоре (каскада, SET NULL) и съединенията четат цялата таблица.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/**
 * Изходът на `migrate diff` (SQL-ът на разликата) без командния ред: той носи DB_URL с паролата, а съобщението на
 * провален тест стига до лога на CI.
 */
function diffOutput(e: unknown): string {
  if (!(e instanceof Error)) return '';
  const rec: Record<string, unknown> = { ...e };
  return [rec.stdout, rec.stderr]
    .filter((p): p is string => typeof p === 'string')
    .join('\n')
    .replace(/\/\/[^@\s/]*@/g, '//***@');
}

describe('схемата', { skip }, () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => {
    await h?.close();
  });

  test('всеки външен ключ има индекс със същите водещи колони', async () => {
    const missing = await h.db.$queryRaw<{ name: string }[]>`
      SELECT c.conname AS name
      FROM pg_constraint c
      WHERE c.contype = 'f'
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
            AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey)
      ORDER BY 1`;
    assert.deepEqual(
      missing.map((m) => m.name),
      [],
    );
  });

  test('миграциите дават точно schema.prisma (без разминаване)', async () => {
    // Базата на тестовете е вдигната само с `migrate deploy`: всяка разлика спрямо схемата е забравена миграция.
    const run = promisify(execFile);
    const r = await run(
      'npx',
      [
        'prisma',
        'migrate',
        'diff',
        '--from-url',
        DB_URL,
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      { env: process.env },
    ).catch((e: unknown) => e);
    assert.ok(!(r instanceof Error), diffOutput(r));
  });
});
