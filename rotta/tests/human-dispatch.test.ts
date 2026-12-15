import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Разпределянето на курсовете остава човешко (SPEC §6, M33): D.Lgs. 208/2026 (платформен труд) и чл. 1-bis
 * D.Lgs. 152/1997 (информация при автоматизирани системи). Курс получава шофьор, камион или ремарке само от
 * маршрут на офиса с роля; работникът, услугите и задачите не възлагат. За шофьора няма пол, заплата, оценка и
 * класиране (прозрачност на заплащането, AI Act).
 */

const ROOT = fileURLToPath(new URL('../src/', import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

/** Аргументите на всяко извикване `.trip.<запис>(…)`, с балансирани скоби. */
function tripWrites(source: string): string[] {
  const out: string[] = [];
  const re = /\.trip\.(create|createMany|update|updateMany|upsert)\(/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth > 0 && i < source.length) {
      const ch = source[i++];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    out.push(source.slice(re.lastIndex, i));
  }
  return out;
}

const ASSIGN = /\b(driverId|vehicleId|trailerId)\b/;
const OFFICE = /^(http\/routes|cli)\//;

test('M33: само маршрутите на офиса и демото пишат шофьор, камион или ремарке в курса', () => {
  const offenders: string[] = [];
  for (const f of files(ROOT)) {
    const rel = relative(ROOT, f);
    if (OFFICE.test(rel)) continue;
    if (tripWrites(readFileSync(f, 'utf8')).some((args) => ASSIGN.test(args))) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], 'автоматично възлагане извън действие на човек в офиса');
});

test('M33: маршрутите, които възлагат курс, минават през роля на офиса', () => {
  const routes = join(ROOT, 'http/routes');
  let assigning = 0;
  for (const f of files(routes)) {
    const source = readFileSync(f, 'utf8');
    if (!tripWrites(source).some((args) => ASSIGN.test(args))) continue;
    assigning++;
    assert.match(source, /requireRole\('(DISPATCHER|MANAGER|ADMIN|OWNER)'\)/, relative(ROOT, f));
  }
  assert.ok(assigning > 0, 'тестът намира маршрутите на офиса');
});

test('M33: шофьорът няма пол, заплата, оценка или класиране в схемата', () => {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const driver = schema.slice(schema.indexOf('\nmodel Driver {'));
  const body = driver.slice(0, driver.indexOf('\n}'));
  assert.doesNotMatch(
    body,
    /\n\s+(gender|sex|salary\w*|wage\w*|payRate|grossPay|netPay|score\w*|rating|rank\w*)\s/i,
  );
  assert.doesNotMatch(schema, /\n\s+(driverScore|driverRating|performanceScore)\s/);
});
