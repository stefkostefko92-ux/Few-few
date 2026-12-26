// Бекъп по график.
//
// Тестват се решенията, които се чупят тихо: кога графикът СЕ ПУСКА (фиксиран час,
// първо пускане, догонване на изпуснат час) и че включен-но-неработещ график вдига
// отделна аларма.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  BackupSchedule,
  scheduleChecks,
} from '../src/backupsched.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csd-bsched-'));
// Локално време, за да съвпада с `new Date(now).getHours()` в due().
const at = (h, day = 15) => new Date(2026, 6, day, h, 5, 0).getTime();
const CFG = { backups: { schedule: { enabled: true, everyHours: 24, atHour: 3 } } };

// ── Кога се пуска ────────────────────────────────────────────────────────────
test('график: първото пускане ЧАКА нощния час, не тръгва при инсталация', () => {
  const s = new BackupSchedule(tmp());
  assert.equal(s.due(CFG, at(14)), false, 'инсталация в 14:00 не бива да пуска двучасова задача');
  assert.equal(s.due(CFG, at(3)), true);
});

test('график: в рамките на кадънса мълчи, дори в правилния час', () => {
  const s = new BackupSchedule(tmp());
  s.state.lastRunAt = new Date(at(3, 15)).toISOString();
  assert.equal(s.due(CFG, at(3, 15) + 3600000), false, '4:05 същия ден — минали са 1 час');
  assert.equal(s.due(CFG, at(3, 16)), true, 'на другия ден в 3 — време е');
});

test('график: изпуснатият час се ДОГОНВА, вместо да чака цял ден', () => {
  const s = new BackupSchedule(tmp());
  s.state.lastRunAt = new Date(at(3, 10)).toISOString();
  // 10:05 на 12-ти: часът НЕ е 3, но са минали >48h → пуска се въпреки това.
  assert.equal(s.due(CFG, at(10, 12)), true);
  // На същия ден в 10:05 (само 7 часа след пускането) — не.
  const s2 = new BackupSchedule(tmp());
  s2.state.lastRunAt = new Date(at(3, 12)).toISOString();
  assert.equal(s2.due(CFG, at(10, 12)), false);
});

test('график: изключен значи изключен', () => {
  const s = new BackupSchedule(tmp());
  assert.equal(s.due({ backups: { schedule: { enabled: false } } }, at(3)), false);
});

test('график: безсмислен час/каданс пада на разумното, не чупи', () => {
  const s = new BackupSchedule(tmp());
  // `everyHours: 0` пада на 24 (подразбирането), НЕ на 1: клампването надолу би
  // значело пълен дъмп на всеки час — по-лошо от стойността, която човекът е
  // сгрешил. Нагоре има твърд таван.
  assert.equal(s.status({ backups: { schedule: { everyHours: 0, atHour: 99 } } }).everyHours, 24);
  assert.equal(s.status({ backups: { schedule: { everyHours: 'хикс' } } }).everyHours, 24);
  assert.equal(s.status({ backups: { schedule: { everyHours: 999999 } } }).everyHours, 24 * 30);
  for (const h of [99, -1, 3.5, 'нощем', null]) {
    assert.equal(s.status({ backups: { schedule: { atHour: h } } }).atHour, 3, `atHour=${h}`);
  }
  assert.equal(s.status({ backups: { schedule: { atHour: 0 } } }).atHour, 0, 'полунощ е валиден час');
});

// ── Резултатът е факт, не намерение ──────────────────────────────────────────
test('график: успехът обновява „последен успешен", провалът — не', () => {
  const dir = tmp();
  const s = new BackupSchedule(dir);
  s.record({ ok: false, code: 1, output: 'psql не отговори' });
  assert.equal(s.state.lastOkAt, null, 'провалът не бива да минава за успех');
  assert.ok(s.state.lastRunAt);
  s.record({ ok: true, code: 0, output: '✔' });
  assert.ok(s.state.lastOkAt);
  // Преживява рестарт.
  const again = new BackupSchedule(dir);
  assert.equal(again.state.lastOkAt, s.state.lastOkAt);
  assert.equal(fs.statSync(path.join(dir, 'backup-sched.json')).mode & 0o777, 0o600);
});

// ── Алармите на самия график ─────────────────────────────────────────────────
test('график: провален планиран бекъп е КРИТИЧЕН', () => {
  const s = new BackupSchedule(tmp());
  s.record({ ok: false, code: 2, output: 'нула бази — това не е успех' });
  const c = scheduleChecks(CFG, s, at(4));
  const failed = c.find((x) => x.key === 'backup:sched-failed');
  assert.equal(failed.severity, 'critical');
  assert.match(failed.body, /нула бази/, 'диагнозата трябва да е в известието');
});

test('график: включен, но непускан от дълго — отделна аларма', () => {
  const s = new BackupSchedule(tmp());
  s.record({ ok: true, code: 0, output: '✔' });
  s.state.lastRunAt = new Date(at(3, 1)).toISOString();
  const c = scheduleChecks(CFG, s, at(3, 10)); // 9 дни по-късно, каданс 24h
  const stale = c.find((x) => x.key === 'backup:sched-stale');
  assert.equal(stale.severity, 'warning');
  assert.match(stale.title, /не е пускан/);
});

test('график: изключен → info, не критично (не буди човек в 3 сутринта)', () => {
  const c = scheduleChecks({ backups: { schedule: { enabled: false } } }, new BackupSchedule(tmp()));
  assert.deepEqual(c.map((x) => x.key), ['backup:sched-off']);
  assert.equal(c[0].severity, 'info');
});

test('график: скоро пускан и успешен → нула аларми', () => {
  const s = new BackupSchedule(tmp());
  s.record({ ok: true, code: 0, output: '✔' });
  assert.deepEqual(scheduleChecks(CFG, s), []);
});

// ── Валидации на изнасянето ──────────────────────────────────────────────────
