// Причината в самата аларма, една аларма на проблем и пълното покритие (v1.24.0).
//
// Инцидент 26.12.2026 (снимка от Discord): „«имейл» се рестартира в цикъл" — без
// име; „portfolio-api.service … 2401 рестарта" и „adblock-filters.service failed" —
// без причина, тоест човекът пак трябва да отиде по SSH. Критерии за приемане:
//  К1. Името на шаблонна услуга (`x@y.service`) НЕ е имейл; истинският имейл пак се крие.
//  К2. Алармата за паднала/циклична услуга носи последните редове от лога ѝ —
//      маскирани, без шума на systemd, с таван на дължината.
//  К3. Логът на medqr и редовете с данни на базата (DETAIL/CONTEXT) не излизат.
//  К4. Причината се пази в активната аларма (панелът я показва), не само в известието.
//  К5. Продукт, който не отговаря, вдига ЕДНА критична аларма, не две; след като се
//      върне, SLO-то не започва да вика за същия инцидент. Самостоятелното
//      изгаряне на бюджета (мигащ сайт) продължава да се чува.
//  К6. Продукт, който е качен на машината, се следи и без ръчно добавяне; качен
//      ли не е — не се следи. Човешкият избор има предимство.
//  К7. Автоматична проба, която НИКОГА не е минавала, не буди човек и не хаби бюджет.
//  К8. „Пусни пак" минава през същите предпазители като рестарта.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { maskSecrets, clean } from '../src/discord.js';
import { maskMessage } from '../src/logmine.js';
import { pickReason, unitCause } from '../src/cause.js';
import { AlertEngine, mergeOutages } from '../src/alerts.js';
import { deployedProbes } from '../src/probefix.js';
import { assertActionAllowed, serviceAction } from '../src/services.js';

const UNITS = ['linketto-cron@backup.service', 'postgresql@16-main.service', 'serial-getty@ttyS0.service', 'x@y.timer', 'a@b.socket'];
const MAIL = 'ivan.petrov@example.com';

test('К1: името на шаблонна услуга не е имейл', () => {
  for (const u of UNITS) {
    const line = u + ' се рестартира';
    assert.equal(maskSecrets(line), line);
    assert.ok(!maskMessage(line).includes('имейл'), maskMessage(line));
  }
});

test('К1: истинският имейл пак се крие, и когато домейнът само ПРИЛИЧА на услуга', () => {
  for (const m of [MAIL, 'a@services.example.com', 'a@x.service.example.com', MAIL + '.', 'a@b.services']) {
    assert.ok(maskSecrets(m).startsWith('«имейл»'), m);
    assert.ok(maskMessage(m).startsWith('«имейл»'), m);
  }
});

const JOURNAL = [
  'Started portfolio-api.service - Carbon Stealth Portfolio.',
  '{"t":"2026-12-26T13:41:00.000Z","level":"error","msg":"config.missing","env":"BREVO"}',
  'portfolio-api.service: Main process exited, code=exited, status=1/FAILURE',
  "portfolio-api.service: Failed with result 'exit-code'.",
  'portfolio-api.service: Scheduled restart job, restart counter is at 2401.',
  '{"t":"2026-12-26T13:41:03.000Z","level":"error","msg":"config.missing","env":"BREVO"}',
  'portfolio-api.service: Consumed 120ms CPU time.',
].join('\n');

test('К2: остава думата на самата услуга, повторенията и шумът на systemd падат', () => {
  const r = pickReason('portfolio-api.service', JOURNAL);
  assert.match(r, /config\.missing/);
  assert.doesNotMatch(r, /Scheduled restart|Started|Main process|Consumed/);
  assert.equal(r.split('\n').length, 1, 'едно и също съобщение с друг час е ЕДИН ред');
});

test('К2: услугата не е казала нищо → остава думата на systemd', () => {
  const r = pickReason('x.service', "Starting x.service...\nx.service: Failed to load environment files: No such file or directory\nx.service: Failed with result 'resources'.");
  assert.match(r, /Failed to load environment files/);
  const exec = pickReason('x.service', 'x.service: Failed at step EXEC spawning /opt/x: Permission denied\nx.service: Main process exited, code=exited, status=203/EXEC');
  assert.match(exec, /step EXEC/);
  assert.match(pickReason('x.service', "x.service: Failed with result 'timeout'."), /timeout/, 'само жизнен цикъл → пак се казва нещо');
});

test('К2: маскирано и с таван', () => {
  const r = pickReason('x.service', ['потребител ' + MAIL + ' от 203.0.113.77', 'password=tainata123', 'ред '.repeat(500)].join('\n'));
  assert.doesNotMatch(r, /ivan|203\.0\.113\.77|tainata123/);
  assert.ok(r.length <= 600, String(r.length));
});

test('К3: medqr и редовете с данни на базата не излизат', () => {
  assert.equal(pickReason('medqr.service', 'алергия: пеницилин'), '');
  assert.equal(pickReason('medqr-backup.service', 'алергия: пеницилин'), '');
  const r = pickReason('rotta-backup.service', 'pg_dump: error: query failed\nDETAIL:  Failing row contains (Иван, 0888123456).\nCONTEXT:  COPY users, line 3: "Иван"');
  assert.match(r, /query failed/);
  assert.doesNotMatch(r, /Иван|0888/);
});

test('К2: unitCause пита journalctl и systemctl; липсва ли инструмент — не гърми', async () => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    return cmd === 'journalctl' ? { ok: true, stdout: JOURNAL } : { ok: true, stdout: 'Result=exit-code\nExecMainStatus=1\n' };
  };
  const r = await unitCause('portfolio-api.service', { run });
  assert.match(r, /exit-code/);
  assert.match(r, /config\.missing/);
  assert.ok(calls.some((c) => c.startsWith('journalctl') && c.includes('-u portfolio-api.service')));
  assert.equal(await unitCause('x.service', { run: async () => ({ ok: false, stdout: '', stderr: 'няма' }) }), null);
  assert.equal(await unitCause('-rf', { run }), null, 'лошо име не стига до командата');
});

const engine = () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-cause-'));
  const a = new AlertEngine({ cfg: { paths: { stateDir }, alerts: { enabled: true, sustainSamples: 1 }, notify: {} } });
  a.ping = async () => null;
  return a;
};

test('К4: причината стои в активната аларма и е жива', async () => {
  const a = engine();
  const cond = (detail) => [{ key: 'service:x.service', severity: 'critical', title: 'Паднала услуга', body: 'б', detail, unit: 'x.service', sustain: false }];
  a.collect = async () => cond('config.missing');
  await a.evaluate();
  const act = a.listActive().find((x) => x.key === 'service:x.service');
  assert.equal(act.detail, 'config.missing');
  assert.equal(act.unit, 'x.service');
  a.collect = async () => cond('друга причина');
  await a.evaluate();
  assert.equal(a.listActive()[0].detail, 'друга причина');
});

const P = (n) => ({ key: 'product:' + n, severity: 'critical', title: 'п', body: 'п' });
const S = (n) => ({ key: 'slo:' + n, severity: 'critical', title: 'с', body: 'с' });
const keys = (list) => list.map((c) => c.key);

test('К5: паднал продукт е една аларма; мигащият сайт пак се чува', () => {
  const seen = new Map();
  const T = 1e12;
  assert.deepEqual(keys(mergeOutages([P('a'), S('a'), S('b')], { seen, active: new Map(), now: T })), ['product:a', 'slo:b']);
  assert.deepEqual(keys(mergeOutages([S('a'), S('b')], { seen, active: new Map(), now: T + 600000 })), ['slo:b'], 'същият инцидент още гори в прозореца');
  assert.deepEqual(keys(mergeOutages([S('a')], { seen, active: new Map(), now: T + 7 * 3600000 })), ['slo:a']);
});

test('К5: вече пламнала SLO аларма не изчезва под паднал продукт (би пратила „Възстановено“)', () => {
  const active = new Map([['slo:a', {}]]);
  assert.deepEqual(keys(mergeOutages([P('a'), S('a')], { seen: new Map(), active, now: 1 })), ['product:a', 'slo:a']);
});

test('К5: една мигнала проба не заглушава SLO-то — брои се само пламнала аларма', () => {
  const seen = new Map();
  const pending = { need: 3, streaks: new Map([['product:a', 0]]) };
  assert.deepEqual(keys(mergeOutages([P('a')], { seen, active: new Map(), now: 1, ...pending })), ['product:a']);
  assert.deepEqual(keys(mergeOutages([S('a')], { seen, active: new Map(), now: 2, ...pending })), ['slo:a']);
});

test('К6: качените продукти се следят, некачените — не; ръчният избор печели', () => {
  const here = new Set(['/opt/few-few/shared/korpora', '/opt/few-few/shared/rotta', '/opt/panev', '/opt/few-few/shared/linketto']);
  const exists = (p) => here.has(p);
  const mine = [{ name: 'rotta', url: 'http://127.0.0.1:4390/health' }, { name: 'piuma.carbonstealth.eu', url: 'https://piuma.carbonstealth.eu/' }];
  const out = deployedProbes(mine, exists);
  assert.deepEqual(out.slice(0, 2), mine);
  assert.deepEqual(out.slice(2).map((h) => h.name).sort(), ['korpora', 'panev']);
  assert.ok(out.slice(2).every((h) => h.auto === true && /^https?:\/\//.test(h.url)));
  assert.deepEqual(deployedProbes([], () => false), []);
  assert.equal(deployedProbes([], () => true).length, 12, 'дванайсетте непокрити продукта');
  assert.equal(deployedProbes(null, () => true), null);
});

test('К7: автоматична проба, която никога не е минавала, е бележка, не авария', () => {
  const rows = [];
  const a = engine();
  a.slo = { record: (name, r) => rows.push({ name, ...r }), read: () => [], seen: (name) => rows.some((r) => r.name === name) };
  const down = { name: 'liftcon', url: 'http://127.0.0.1:4370/health', up: false, error: 'ECONNREFUSED', auto: true };
  assert.equal(a.productChecks([down])[0].severity, 'info');
  assert.equal(rows.length, 0, 'бюджетът не се хаби от проба, която никога не е минавала');
  a.productChecks([{ ...down, up: true, error: null, ms: 5 }]);
  assert.equal(a.productChecks([down])[0].severity, 'critical', 'веднъж проработила, тя е истинска проверка');
  assert.equal(a.productChecks([{ ...down, name: 'друг', auto: undefined }])[0].severity, 'critical');
});

test('К8: „Пусни пак“ не минава покрай предпазителите', async () => {
  for (const u of ['vps-dashboard.service', 'ssh.service', 'docker.service']) assert.throws(() => assertActionAllowed(u, 'retry'), /защитена/);
  const audit = { log() { throw new Error('не бива да стига до одита'); } };
  await assert.rejects(serviceAction('ssh.service', 'retry', audit, 'x'), /защитена/);
  await assert.rejects(serviceAction('-rf', 'retry', audit, 'x'), /Невалидно име/);
  assert.equal(clean('postgresql@16-main.service'), 'postgresql@16-main.service');
});
