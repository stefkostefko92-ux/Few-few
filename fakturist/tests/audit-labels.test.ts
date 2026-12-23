import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hasKey } from '../src/i18n.js';
import { HOOK_TOPICS } from '../src/peppol/econnect.js';
import { ROOT } from '../src/paths.js';

/** Одитът се чете от човек (мастър панелът): всяко действие и вид обект в кода имат име на двата езика. */
const source = (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[])
  .filter((name) => name.endsWith('.ts'))
  .map((name) => readFileSync(join(ROOT, 'src', name), 'utf8'))
  .join('\n');
const labels = JSON.parse(readFileSync(join(ROOT, 'locales', 'bg', 'audit.json'), 'utf8')) as {
  actions: Record<string, string>;
  targets: Record<string, string>;
};
const matches = (pattern: RegExp) => [...source.matchAll(pattern)].map((match) => match[1]!);

/** Съставените в движение: `peppol.${topic}`, `recurring.${action}`, `verification.${decision}`. */
const COMPOSED = [
  ...HOOK_TOPICS.map((topic) => `peppol.${topic}`),
  ...['pause', 'resume', 'end'].map((action) => `recurring.${action}`),
  ...['approve', 'needsMore', 'reject'].map((decision) => `verification.${decision}`),
];

test('всяко действие в одита има име с думи', () => {
  // Кодът на действие винаги има точка — така отпадат `action: 'deny'` и подобни. Хваща се и `? 'a.b' : 'c.d'`.
  const code = `[a-z0-9]+(?:\\.[A-Za-z0-9]+)+`;
  const actions = new Set([
    ...COMPOSED,
    ...matches(new RegExp(`(?:action|ACTION)\\s*[:=]\\s*'(${code})'`, 'g')),
    ...matches(new RegExp(`action:[^,;{}']*\\?\\s*'(${code})'`, 'g')),
    ...matches(new RegExp(`action:[^,;{}']*\\?\\s*'${code}'\\s*:\\s*'(${code})'`, 'g')),
  ]);
  assert.ok(actions.size > 110, `намерени са само ${actions.size}`);
  const missing = [...actions].filter((action) => !hasKey('bg', `audit.actions.${action}`));
  assert.deepEqual(missing, [], 'действия без име в locales/bg/audit.json');
});

test('всеки вид обект в одита има име с думи', () => {
  const missing = matches(/targetType:\s*'([A-Za-z]+)'/g).filter(
    (name) => !hasKey('bg', `audit.targets.${name}`),
  );
  assert.deepEqual(missing, []);
});

test('няма име за действие, което вече не съществува', () => {
  const dead = Object.keys(labels.actions).filter(
    (action) => !COMPOSED.includes(action) && !source.includes(`'${action}'`),
  );
  assert.deepEqual(dead, []);
});
