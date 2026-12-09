import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOURS_INFO_TEXT, HOURS_INFO_TEXT_REV } from '../src/payroll/info.js';

/**
 * Ревизията на текста на информацията (SPEC инв. 93) е една и съща в сървъра и в приложението: текстът се показва
 * на телефона, потвърждението се приема само за ревизията на сървъра.
 */
test('93: HOURS_INFO_TEXT_REV е равна на HoursInfoText.REV в Android', () => {
  const kotlin = readFileSync(
    new URL(
      '../android/app/src/main/java/eu/carbonstealth/rotta/core/HoursInfoText.kt',
      import.meta.url,
    ),
    'utf8',
  );
  const rev = /const val REV = (\d+)/.exec(kotlin)?.[1];
  assert.equal(Number(rev), HOURS_INFO_TEXT_REV);
  assert.equal(HOURS_INFO_TEXT, `t${HOURS_INFO_TEXT_REV}`);
});
