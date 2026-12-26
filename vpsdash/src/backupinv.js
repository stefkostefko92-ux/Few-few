// Кой продукт има бекъп — и кой само изглежда, че има.
//
// Алармата за възраст гледаше най-новия файл в папката: една прясна база криеше
// двайсет стари. Затова нощната снимка пише и СПИСЪК на намереното (кой стек, коя
// база, мина ли), а панелът го помни. Така се вижда и най-тихият случай: базата
// на спрян контейнер просто я няма в списъка, задачата е зелена, а копието старее.
//
// Тук се помни и кога за последно е минал собственият бекъп на всеки продукт и
// копието извън сървъра (`offsite-backup`): след рестарт systemd забравя.
import fs from 'node:fs';
import path from 'node:path';
import { run as realRun } from './exec.js';
import { DUMP_DIR } from './databases.js';
import { listDumps, baseOf } from './backups.js';
import { isSealed, KEEP_DAYS } from './seal.js';
import { plural } from './text.js';

const DAY = 86400000;
const RUN_FILE = '.last-run.tsv';
const FORGET_DAYS = 14; // махнат продукт не бива да вика вечно
const OFFSITE_MAX_DAYS = 2;
const OWN_MAX_DAYS = 3;
export const OFFSITE_UNIT = 'offsite-backup.service';
export const VERIFY_UNIT = 'offsite-verify.service';
const OFFSITE_ENV = '/etc/offsite-backup.env';

// Собствените бекъпи на продуктите (таймери в техните папки deploy/).
const OWN = {
  rotta: 'rotta-backup.service',
  linketto: 'linketto-cron@backup.service',
  nexus: 'nexus-backup.service',
  chatchat: 'chatchat-backup.service',
  rilievi: 'rilievi-backup.service',
  korpora: 'korpora-backup.service',
  fakturist: 'fakturist-backup.service',
  liftcon: 'liftcon-backup.service',
  supreme: 'supreme-backup.service',
  minecraft: 'pelican-backup.service',
};
// Името на стека невинаги е името на продукта.
const ALIAS = { supremediscordbot: 'supreme', bot: 'supreme', infra: 'gaming', aso: 'gaming', ivan: 'sklad' };
export const productOf = (project) => {
  const p = String(project || '').toLowerCase();
  return ALIAS[p] || p;
};

export function parseRun(file = path.join(DUMP_DIR, RUN_FILE)) {
  try {
    const at = fs.statSync(file).mtimeMs;
    const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
      const [status, kind, product, source, base] = l.split('\t');
      return { ok: status === 'ok', kind, product: productOf(product), source, base: base || '' };
    });
    return { at, rows };
  } catch {
    return null;
  }
}

// `systemctl show a b c` дава блок на unit, разделени с празен ред.
export function parseShowBlocks(stdout) {
  const out = new Map();
  for (const block of String(stdout || '').split(/\n\s*\n/)) {
    const kv = {};
    for (const l of block.split('\n')) {
      const i = l.indexOf('=');
      if (i > 0) kv[l.slice(0, i)] = l.slice(i + 1).trim();
    }
    if (!kv.Id) continue;
    const m = /^@(\d+)/.exec(kv.ExecMainExitTimestamp || '');
    out.set(kv.Id, {
      loaded: kv.LoadState === 'loaded',
      state: kv.ActiveState || null,
      failed: kv.ActiveState === 'failed' || Boolean(kv.Result && kv.Result !== 'success'),
      endedAt: m ? Number(m[1]) * 1000 : null,
    });
  }
  return out;
}

const lastOkOf = (unit, u, remembered) => (u && !u.failed && u.endedAt) || remembered[unit] || null;

export function offsiteState({ units, envFile = fs.existsSync(OFFSITE_ENV), remembered = {}, now = Date.now() }) {
  const u = units?.get(OFFSITE_UNIT);
  const configured = Boolean(envFile && u?.loaded);
  const lastOkAt = lastOkOf(OFFSITE_UNIT, u, remembered);
  return {
    configured,
    halfWay: Boolean(envFile) !== Boolean(u?.loaded), // настройка без таймер или обратно
    unknown: !units,
    unit: OFFSITE_UNIT,
    failed: Boolean(u?.failed),
    lastOkAt,
    verifiedAt: lastOkOf(VERIFY_UNIT, units?.get(VERIFY_UNIT), remembered),
    verifyFailed: Boolean(units?.get(VERIFY_UNIT)?.failed),
    stale: configured && (!lastOkAt || now - lastOkAt > OFFSITE_MAX_DAYS * DAY),
  };
}

export class BackupInventory {
  constructor(stateDir, { run = realRun } = {}) {
    this.file = path.join(stateDir, 'backup-inventory.json');
    this.run = run;
    this.units = null;
    this.state = { at: 0, known: {}, unitOk: {}, unitSeen: {} };
    try {
      this.state = { ...this.state, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      /* първо пускане */
    }
  }

  save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      /* паметта не бива да спира бекъпа */
    }
  }

  absorb(run = parseRun()) {
    if (!run || run.at <= this.state.at) return;
    for (const r of run.rows) {
      if (!r.base) continue;
      const k = (this.state.known[r.base] ||= { firstSeen: run.at });
      Object.assign(k, { product: r.product, kind: r.kind, source: r.source, lastSeen: run.at, ok: r.ok });
      if (r.ok) k.lastOkAt = run.at;
    }
    this.state.at = run.at;
    this.save();
  }

  // Базите, които ги е имало, а последната снимка не ги е НАМЕРИЛА. Провалените не
  // са тук: за тях говори алармата на графика, с причината.
  missing(now = Date.now(), maxDays = 2) {
    return Object.entries(this.state.known)
      .filter(([, k]) => k.lastSeen < this.state.at && now - k.lastSeen < FORGET_DAYS * DAY)
      .filter(([, k]) => now - (k.lastOkAt || k.firstSeen) > maxDays * DAY)
      .map(([base, k]) => ({ base, ...k, days: Math.floor((now - (k.lastOkAt || k.firstSeen)) / DAY) }));
  }

  // Едно извикване за всички услуги; резултатът се помни, защото след рестарт
  // systemd не знае кога за последно е минал бекъпът.
  async poll(now = Date.now(), { maxAgeMs = 600000 } = {}) {
    if (this.units && now - this.polledAt < maxAgeMs) return this.units;
    const names = [...Object.values(OWN), OFFSITE_UNIT, VERIFY_UNIT];
    const props = 'Id,LoadState,ActiveState,Result,ExecMainExitTimestamp';
    const r = await this.run('systemctl', ['show', ...names, '-p', props, '--timestamp=unix'], { timeout: 10000 });
    this.units = r.ok ? parseShowBlocks(r.stdout) : null;
    this.polledAt = now;
    if (!this.units) return null;
    let dirty = false;
    for (const [unit, u] of this.units) {
      if (!u.loaded) continue;
      if (!this.state.unitSeen[unit]) (this.state.unitSeen[unit] = now), (dirty = true);
      if (!u.failed && u.endedAt && this.state.unitOk[unit] !== u.endedAt) (this.state.unitOk[unit] = u.endedAt), (dirty = true);
    }
    if (dirty) this.save();
    return this.units;
  }

  offsite(now = Date.now()) {
    return offsiteState({ units: this.units, remembered: this.state.unitOk, now });
  }

  own(now = Date.now()) {
    const out = [];
    for (const [product, unit] of Object.entries(OWN)) {
      const u = this.units?.get(unit);
      if (!u?.loaded) continue;
      const lastOkAt = lastOkOf(unit, u, this.state.unitOk);
      const since = lastOkAt || this.state.unitSeen[unit] || now;
      out.push({ product, unit, failed: u.failed, running: u.state === 'activating', lastOkAt, stale: now - since > OWN_MAX_DAYS * DAY });
    }
    return out;
  }

  // Ред на продукт — отговорът на „ако дискът умре сега, какво имам?".
  view(drill, { now = Date.now(), maxDays = 2 } = {}) {
    const files = listDumps(Infinity);
    const newest = new Map();
    for (const f of files) if (f.base && !newest.has(f.base)) newest.set(f.base, f);
    const rows = new Map();
    const row = (product) => {
      if (!rows.has(product)) rows.set(product, { product, dbs: [], own: null });
      return rows.get(product);
    };
    for (const [base, k] of Object.entries(this.state.known)) {
      if (now - k.lastSeen > FORGET_DAYS * DAY) continue;
      const f = newest.get(base);
      const at = f ? Date.parse(f.mtime) : null;
      const d = drill?.state?.bases?.[base];
      row(k.product).dbs.push({
        base,
        at,
        sizeBytes: f?.sizeBytes ?? null,
        sealed: f ? f.sealed : null,
        found: k.lastSeen === this.state.at,
        ok: k.ok,
        stale: !at || now - at > maxDays * DAY,
        provenAt: d?.lastOkAt ? Date.parse(d.lastOkAt) : null,
        provenOk: d ? d.ok : null,
      });
    }
    for (const o of this.own(now)) row(o.product).own = o;
    const list = [...rows.values()].map((r) => {
      const bad = r.dbs.some((d) => !d.at || (d.stale && !d.found) || !d.ok || d.provenOk === false) || r.own?.failed;
      const warn = r.dbs.some((d) => d.stale || !d.provenAt) || r.own?.stale;
      return { ...r, level: bad ? 'bad' : warn ? 'warn' : 'ok' };
    });
    const rank = { bad: 0, warn: 1, ok: 2 };
    list.sort((a, b) => rank[a.level] - rank[b.level] || a.product.localeCompare(b.product));
    return {
      at: this.state.at || null,
      rows: list,
      offsite: this.offsite(now),
      keepDays: KEEP_DAYS,
      plain: files.filter((f) => !isSealed(f.name)).length,
      unknownUnits: !this.units,
    };
  }

  // Алармите. Паднала услуга си има своя („Паднала услуга", с причината), затова
  // тук са само тихите: не е тръгвала, не е минавала, липсва.
  checks(cfg, now = Date.now()) {
    const out = [];
    const every = { sustain: false, repeatEvery: DAY };
    const missing = this.missing(now, Number(cfg?.backups?.maxAgeDays ?? 2));
    if (missing.length) {
      out.push({
        key: 'backup:db',
        severity: 'critical',
        title: 'Има бази без пресен бекъп',
        body: 'Нощната снимка вече не ги намира. Най-често контейнерът им е спрян. Ако продуктът е махнат, алармата спира сама след 14 дни.',
        detail: missing.map((m) => `${m.product} · ${m.base} · ${m.source} · ${plural(m.days, 'ден', 'дни')}`).join('\n'),
        ...every,
      });
    }
    const silent = this.own(now).filter((o) => o.stale && !o.failed && !o.running);
    if (silent.length) {
      out.push({
        key: 'backup:own',
        severity: 'warning',
        title: 'Собствен бекъп на продукт не е минавал отдавна',
        body: 'Услугата е наред, но таймерът ѝ не я пуска. Провери го в „Планирани задачи“.',
        detail: silent.map((o) => o.unit).join('\n'),
        ...every,
      });
    }
    const off = this.offsite(now);
    if (off.stale && !off.failed) {
      out.push({
        key: 'backup:offsite',
        severity: 'critical',
        title: 'Копието извън сървъра е старо',
        body: 'Настроено е, но не е минавало успешно от над два дни. Ако дискът умре сега, последните дни се губят.',
        unit: OFFSITE_UNIT,
        ...every,
      });
    }
    if (cfg?.backups?.panelKey && !cfg.backups.keySeenAt) {
      out.push({
        key: 'backup:key',
        severity: 'warning',
        title: 'Ключът за бекъпите е само на сървъра',
        body: 'Снимките са шифровани. Ако сървърът изчезне, без ключа не се отварят. „Бекъпи“ → „Покажи ключа“ и го запиши на друго място.',
        sustain: false,
        repeatEvery: 7 * DAY,
      });
    }
    return out;
  }
}

export { baseOf };
