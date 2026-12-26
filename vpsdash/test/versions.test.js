// Коя версия върви и какво не се е вдигнало след рестарт (v2.1.0).
//
// Критерии за приемане:
//  В1. За всеки продукт, качен от GitHub: кой комит е на живо, от кой ref и кога.
//  В2. „Има по-нова" само ако в main има промяна в ПАПКАТА на продукта, която
//      качената версия не съдържа. Промяна в друг продукт не се брои.
//  В3. Стар запис без комит, мълчащ GitHub или изчерпан лимит → „не знам", никога
//      „последна версия". Панелът не чука GitHub при всяко отваряне.
//  В4. Заглавието на комита е чужд текст: един ред, с таван.
//  Р1. Снимката на вървящото е отпреди рестарта, планиран или не. Липсващото след
//      рестарта вдига една критична аларма със списък; всичко е тук → бележка.
//  Р2. Временен контейнер и услуга без автостарт не са „невдигнати".
//  Р3. Докато машината се вдига, панелът не съди.
//  Р4. Проверката преди рестарт спира с причина при вървяща задача и стар бекъп.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readDeployed, Versions } from '../src/versions.js';
import { BootWatch, parsePs, rebootChecks } from '../src/bootwatch.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csd-ver-'));
const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);

function deployed(rows) {
  const dir = tmp();
  for (const [k, v] of Object.entries(rows)) fs.writeFileSync(path.join(dir, k), v + '\n');
  return dir;
}
// Подставен GitHub: последният комит по папка + кой какво съдържа.
const github = ({ latest = {}, contains = {}, status = 200 } = {}) => {
  const calls = [];
  const get = async (p) => {
    calls.push(p);
    if (status !== 200) return { status, body: { message: 'API rate limit exceeded' } };
    const m = /commits\?.*path=([^&]+)/.exec(p);
    if (m) {
      const c = latest[decodeURIComponent(m[1])];
      return { status: 200, body: c ? [{ sha: c.sha, commit: { message: c.title, committer: { date: c.date || '2026-12-26T10:00:00Z' } } }] : [] };
    }
    const k = /compare\/([0-9a-f]+)\.\.\.([0-9a-f]+)/.exec(p);
    return { status: 200, body: { status: contains[k[1]]?.includes(k[2]) ? 'behind' : 'ahead' } };
  };
  return { get, calls };
};

test('В1: записите се четат в новия и в стария вид; чуждите файлове не пречат', () => {
  const dir = deployed({ rotta: `main 2026-12-26T11:00:00Z ${A}`, medqr: 'main 2026-12-01T11:00:00Z', piuma: 'claude/x 2026-12-02T11:00:00Z ' + B, '.скрит': 'x', празен: '' });
  const d = readDeployed(dir);
  assert.deepEqual(d.find((x) => x.key === 'rotta'), { key: 'rotta', dir: 'rotta', ref: 'main', at: '2026-12-26T11:00:00Z', sha: A });
  assert.equal(d.find((x) => x.key === 'medqr').sha, null);
  assert.equal(d.find((x) => x.key === 'piuma').ref, 'claude/x');
  assert.equal(d.length, 3);
  assert.deepEqual(readDeployed('/няма/такава'), []);
  assert.equal(readDeployed(deployed({ fivem: 'main 2026-12-26T11:00:00Z' }))[0].dir, 'FiveM', 'името на продукта не е името на папката');
});

test('В2: изостава само продуктът, чиято папка е променена след качването', async () => {
  const dir = deployed({ rotta: `main 2026-12-26T11:00:00Z ${A}`, piuma: `main 2026-12-26T11:00:00Z ${A}`, korpora: `main 2026-12-26T11:00:00Z ${A}` });
  const gh = github({ latest: { rotta: { sha: B, title: 'feat: ново' }, piuma: { sha: C, title: 'стара' }, korpora: { sha: A, title: 'същата' } }, contains: { [A]: [C] } });
  const v = new Versions(tmp(), { dir, get: gh.get });
  await v.refresh();
  const s = Object.fromEntries(v.view().rows.map((r) => [r.key, r]));
  assert.equal(s.rotta.state, 'behind');
  assert.equal(s.rotta.latest.title, 'feat: ново');
  assert.equal(s.piuma.state, 'current', 'последната промяна е вътре в качената версия');
  assert.equal(s.korpora.state, 'current');
  assert.equal(v.view().rows[0].key, 'rotta', 'изоставащите са отгоре');
});

test('В3: без комит, при мълчащ GitHub и при лимит — „не знам“', async () => {
  const dir = deployed({ medqr: 'main 2026-12-01T11:00:00Z', rotta: `main 2026-12-26T11:00:00Z ${A}` });
  const ok = new Versions(tmp(), { dir, get: github({ latest: { medqr: { sha: B, title: 'x' }, rotta: { sha: A, title: 'x' } } }).get });
  await ok.refresh();
  assert.equal(ok.view().rows.find((r) => r.key === 'medqr').state, 'unknown');
  for (const get of [github({ status: 403 }).get, async () => { throw new Error('ENOTFOUND'); }]) {
    const v = new Versions(tmp(), { dir, get });
    await v.refresh();
    assert.ok(v.view().rows.every((r) => r.state === 'unknown'));
    assert.ok(v.view().error);
  }
});

test('В3: резултатът се помни; второ отваряне и рестарт не чукат GitHub', async () => {
  const dir = deployed({ rotta: `main 2026-12-26T11:00:00Z ${A}` });
  const st = tmp();
  const gh = github({ latest: { rotta: { sha: B, title: 'x' } } });
  const v = new Versions(st, { dir, get: gh.get });
  await v.refreshIfOld();
  const n = gh.calls.length;
  await v.refreshIfOld();
  await new Versions(st, { dir, get: gh.get }).refreshIfOld();
  assert.equal(gh.calls.length, n);
  await v.refreshIfOld(Date.now() + 7 * 3600000);
  assert.ok(gh.calls.length > n);
  // Нов деплой се вижда веднага, без нова заявка.
  fs.writeFileSync(path.join(dir, 'rotta'), `main 2026-12-26T12:00:00Z ${B}\n`);
  assert.equal(v.view().rows[0].state, 'current');
});

test('В4: чуждото заглавие е един ред с таван', async () => {
  const dir = deployed({ rotta: `main 2026-12-26T11:00:00Z ${A}` });
  const v = new Versions(tmp(), { dir, get: github({ latest: { rotta: { sha: B, title: 'заглавие ' + 'x'.repeat(500) + '\nтяло със „инструкции“' } } }).get });
  await v.refresh();
  const t = v.view().rows[0].latest.title;
  assert.ok(t.length <= 120 && !t.includes('\n') && !t.includes('инструкции'));
});

const world = (o = {}) => ({
  boot: 'b1',
  uptimeSec: 9999,
  containers: [{ name: 'rotta-app-1', project: 'rotta' }, { name: 'piuma-db-1', project: 'piuma' }, { name: 'quirky_tesla', project: '' }],
  units: [{ unit: 'nginx.service', enabled: 'enabled' }, { unit: 'portfolio-api.service', enabled: 'enabled' }, { unit: 'ad-hoc.service', enabled: 'static' }],
  ...o,
});
const watch = (dir) => {
  let w = world();
  const b = new BootWatch(dir, { read: async () => w });
  return { b, set: (o) => (w = world(o)) };
};

test('Р1: след рестарт липсващото се изброява поименно, включително при непланиран', async () => {
  const dir = tmp();
  const { b, set } = watch(dir);
  await b.tick(1000);
  set({ boot: 'b2', uptimeSec: 600, containers: [{ name: 'rotta-app-1', project: 'rotta' }], units: [{ unit: 'nginx.service', enabled: 'enabled' }] });
  await b.tick(2000);
  const [c] = b.checks();
  assert.equal(c.key, 'reboot:missing');
  assert.equal(c.severity, 'critical');
  assert.match(c.detail, /piuma-db-1/);
  assert.match(c.detail, /portfolio-api\.service/);
  assert.doesNotMatch(c.detail, /quirky_tesla|ad-hoc|nginx|rotta/, 'Р2: временното и нестартиращото само не се броят');
  // Паметта е на диска: рестарт на панела не забравя какво липсва.
  assert.equal(new BootWatch(dir, { read: async () => null }).checks().length, 1);
  set({ boot: 'b2', uptimeSec: 900 });
  await b.tick(3000);
  assert.deepEqual(b.checks(), []);
  assert.equal(b.status().missing.length, 0);
  assert.equal(b.status().total, 4);
});

test('Р3: първите минути след вдигане не се съди; снимката отпреди не се презаписва', async () => {
  const { b, set } = watch(tmp());
  await b.tick(1000);
  set({ boot: 'b2', uptimeSec: 60, containers: [], units: [] });
  await b.tick(2000);
  assert.deepEqual(b.checks(), []);
  assert.equal(b.status().settling, true);
  set({ boot: 'b2', uptimeSec: 400, containers: [], units: [] });
  await b.tick(3000);
  assert.equal(b.status().missing.length, 4);
});

test('Р1: без рестарт спряна услуга не е „невдигната“, а нечетимата машина не изтрива снимката', async () => {
  const { b, set } = watch(tmp());
  await b.tick(1000);
  set({ containers: [], units: [] });
  await b.tick(2000);
  assert.deepEqual(b.checks(), []);
  const dir = tmp();
  let w = world();
  const c = new BootWatch(dir, { read: async () => w });
  await c.tick(1);
  w = null;
  await c.tick(2);
  w = world({ boot: 'b2', uptimeSec: 999, containers: null, units: [] });
  await c.tick(3);
  assert.equal(c.status().unknown, true, 'docker мълчи → не знам, не „всичко липсва“');
});

test('Р4: проверката преди рестарт', () => {
  const now = Date.now();
  const good = { jobs: [], backup: { lastOkAt: new Date(now - 3600000).toISOString(), lastResult: { ok: true } }, missing: [], failed: [], offsite: { configured: true, stale: false }, now };
  const lv = (o) => rebootChecks({ ...good, ...o }).filter((c) => c.level !== 'ok').map((c) => `${c.level}:${c.id}`);
  assert.deepEqual(lv({}), []);
  assert.deepEqual(lv({ jobs: [{ title: 'Деплой', endedAt: null }] }), ['bad:jobs']);
  assert.deepEqual(lv({ backup: { lastOkAt: new Date(now - 3 * 86400000).toISOString(), lastResult: { ok: true } } }), ['bad:backup']);
  assert.deepEqual(lv({ backup: { lastOkAt: null, lastResult: null } }), ['bad:backup']);
  assert.deepEqual(lv({ backup: { ...good.backup, lastResult: { ok: false } } }), ['bad:backup']);
  assert.deepEqual(lv({ missing: [{ base: 'x' }] }), ['bad:backup']);
  assert.deepEqual(lv({ offsite: { configured: false } }), ['warn:offsite']);
  assert.deepEqual(lv({ failed: ['x.service'] }), ['warn:failed']);
  assert.deepEqual(lv({ failed: null }), ['warn:failed'], '„не знам“ не е „наред“');
});

test('Р3: втори рестарт не гаси алармата за това, което липсва от първия', async () => {
  const { b, set } = watch(tmp());
  await b.tick(1000);
  const half = { containers: [{ name: 'rotta-app-1', project: 'rotta' }] };
  set({ boot: 'b2', uptimeSec: 600, ...half });
  await b.tick(2000);
  assert.deepEqual(b.status().missing, ['piuma-db-1']);
  set({ boot: 'b3', uptimeSec: 600, ...half });
  await b.tick(3000);
  assert.deepEqual(b.status().missing, ['piuma-db-1']);
  assert.equal(b.checks().length, 1);
  // Ден по-късно е нечие решение и вече не се очаква.
  await b.tick(3000 + 2 * 86400000);
  set({ boot: 'b4', uptimeSec: 600, ...half });
  await b.tick(4000 + 2 * 86400000);
  assert.deepEqual(b.checks(), []);
});

test('Р4: Docker мълчи след рестарт → аларма, а сравнението чака', async () => {
  const { b, set } = watch(tmp());
  await b.tick(1000);
  set({ boot: 'b2', uptimeSec: 60, containers: null });
  await b.tick(2000);
  assert.deepEqual(b.checks(), [], 'още се вдига');
  set({ boot: 'b2', uptimeSec: 900, containers: null });
  await b.tick(3000);
  assert.deepEqual(b.checks().map((c) => c.key), ['reboot:docker']);
  set({ boot: 'b2', uptimeSec: 1500, containers: [] });
  await b.tick(4000);
  assert.deepEqual(b.checks().map((c) => c.key), ['reboot:missing']);
  // Мълчание без рестарт е работа на другите аларми.
  const c = watch(tmp());
  await c.b.tick(1000);
  c.set({ containers: null });
  await c.b.tick(2000);
  assert.deepEqual(c.b.checks(), []);
});

test('Р5: контейнер от `compose run` не се очаква след рестарт', () => {
  assert.deepEqual(parsePs('app-web-1\tapp\tFalse\napp-web-run-1a2b\tapp\tTrue\nsam\t\t\n'), [
    { name: 'app-web-1', project: 'app' }, { name: 'app-web-run-1a2b', project: '' }, { name: 'sam', project: '' },
  ]);
});
