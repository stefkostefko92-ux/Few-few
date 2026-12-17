import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WARNINGS } from '../src/domain/worktime/types.js';
import { WARNING } from '../src/payroll/export/pdf-labels.js';

/**
 * Всеки сигнал за часовете (SPEC инв. 91) има име навсякъде, където се показва: в PDF-а за консултанта и в уеба
 * на трите езика. Иначе офисът вижда суров код (така стоеше ABSENCE_WITH_WORK до 05.12.2026).
 */

test('91: всеки сигнал има етикет в PDF-а', () => {
  for (const w of WARNINGS) assert.ok(WARNING[w], w);
});

test('91: уебът познава същите сигнали и ги има на it, en и bg', () => {
  const schema = readFileSync('web/src/api/payrollSchemas.ts', 'utf8');
  const block = /export const WARNINGS = \[([^\]]*)\]/.exec(schema)?.[1] ?? '';
  const web = [...block.matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...web].sort(), [...WARNINGS].sort());
  for (const lang of ['it', 'en', 'bg']) {
    const text = readFileSync(`web/src/i18n/payroll.${lang}.ts`, 'utf8');
    for (const w of WARNINGS) assert.ok(text.includes(`'pay.warn.${w}':`), `${lang}: ${w}`);
  }
});
