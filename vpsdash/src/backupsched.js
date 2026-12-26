// Бекъпът да СЕ ПРАВИ, не само да се следи.
//
// Дотук панелът имаше аларма за възрастта на бекъпа, планирана проба за
// възстановяване и бутон „Снимка на всички бази" — но НИЩО не пускаше снимката
// само. Тоест панелът вдигаше критична аларма за проблем, който сам можеше да
// реши, и чакаше човек да щракне. Това е най-безсмисленият вид тих провал: знаем,
// умеем, и пак не го правим.
//
import fs from 'node:fs';
import path from 'node:path';
import { plural } from './text.js';

const STATE = 'backup-sched.json';
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

// ── Графикът ─────────────────────────────────────────────────────────────────
export class BackupSchedule {
  constructor(stateDir) {
    this.stateDir = stateDir;
    this.file = path.join(stateDir, STATE);
    this.state = this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { lastRunAt: null, lastOkAt: null, lastResult: null, history: [], ...raw };
    } catch {
      return { lastRunAt: null, lastOkAt: null, lastResult: null, history: [] };
    }
  }

  save() {
    try {
      this.state.history = (this.state.history || []).slice(-30);
      fs.writeFileSync(this.file, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      /* дискът не бива да чупи графика */
    }
  }

  // Кога следва бекъп. Три решения вътре:
  //
  //  · **Часът е фиксиран** (`atHour`, по подразбиране 3), не „на всеки 24 часа от
  //    последния път" — иначе бекъпът пълзи през деня и някой ден пада точно
  //    върху пиков час или върху деплой.
  //  · **Първият бекъп ЧАКА нощния час.** Инсталацията не бива да пуска
  //    двучасова задача върху сървър, който човекът точно в момента вдига. За
  //    липсата на бекъп вече крещи `backup:missing` — има кой да каже.
  //  · **Изпуснатият час се ДОГОНВА.** Панел, спрян в 03:00 (деплой, рестарт),
  //    иначе чака цял ден; при два пропуска подред бекъп просто няма. Затова над
  //    двоен каданс се пуска независимо от часа.
  due(cfg, now = Date.now()) {
    if (!scheduleEnabled(cfg)) return false;
    const { everyHours, atHour } = scheduleOf(cfg);
    const isHour = new Date(now).getHours() === atHour;
    if (!this.state.lastRunAt) return isHour;
    const elapsedH = (now - new Date(this.state.lastRunAt).getTime()) / HOUR_MS;
    if (elapsedH < everyHours) return false;
    if (elapsedH >= everyHours * 2) return true;
    return isHour;
  }

  // Резултатът се пише при ПРИКЛЮЧВАНЕ на задачата, не при пускането ѝ — „последен
  // успешен бекъп" трябва да е факт, не намерение. (Същата поука като при пробата.)
  record({ ok, output, code, reason }) {
    const entry = {
      ts: new Date().toISOString(),
      ok: Boolean(ok),
      code: code ?? null,
      reason: reason || null,
      output: String(output || '').slice(-1500),
    };
    this.state.lastRunAt = entry.ts;
    this.state.lastResult = entry;
    if (ok) this.state.lastOkAt = entry.ts;
    this.state.history = [...(this.state.history || []), entry];
    this.save();
    return entry;
  }

  status(cfg) {
    const { everyHours, atHour } = scheduleOf(cfg);
    return {
      enabled: scheduleEnabled(cfg),
      everyHours,
      atHour,
      lastRunAt: this.state.lastRunAt,
      lastOkAt: this.state.lastOkAt,
      lastResult: this.state.lastResult,
      history: (this.state.history || []).slice(-10).reverse(),
      due: this.due(cfg),
    };
  }
}

function scheduleEnabled(cfg) {
  return cfg?.backups?.schedule?.enabled !== false;
}

// Без `Number()` върху стойността от конфига. `Number(null)` е 0, тоест
// `"atHour": null` (какъвто ред пише всеки инструмент за „непопълнено") тихо
// местеше бекъпа на ПОЛУНОЩ вместо да падне на подразбирането — валидна, но
// различна стойност, което е по-лошо от очевидна грешка. Тук се иска истинско
// число; браузърът минава през валидацията на маршрута преди запис.
function scheduleOf(cfg) {
  const s = cfg?.backups?.schedule || {};
  const everyHours =
    Number.isFinite(s.everyHours) && s.everyHours >= 1 ? Math.min(24 * 30, Math.floor(s.everyHours)) : 24;
  const atHour = Number.isInteger(s.atHour) && s.atHour >= 0 && s.atHour <= 23 ? s.atHour : 3;
  return { everyHours, atHour };
}

// ── Алармите на самия график ─────────────────────────────────────────────────
// „Кой пази пазача" важи и тук: включен график, който не се е пускал, е точно
// толкова опасен като изключен — само по-успокояващ на вид.
export function scheduleChecks(cfg, store, now = Date.now()) {
  const out = [];
  if (!store) return out;
  const { everyHours } = scheduleOf(cfg);

  if (!scheduleEnabled(cfg)) {
    out.push({
      key: 'backup:sched-off',
      severity: 'info',
      title: 'Бекъпът е само ръчен',
      body: 'Графикът е изключен — снимката става само когато човек щракне. Включи го от секция „Бекъпи": панелът вече умее всичко нужно, липсва само каданс.',
      sustain: false,
      repeatEvery: 7 * DAY_MS,
    });
    return out;
  }

  const last = store.state.lastResult;
  if (last && !last.ok) {
    out.push({
      key: 'backup:sched-failed',
      severity: 'critical',
      title: 'Планираният бекъп се провали',
      body: `Пускането на ${last.ts} излезе с код ${last.code ?? '?'}. Файл може да има, но не е доказано, че е цял.\n${String(last.output || '').slice(-400)}`,
      sustain: false,
      repeatEvery: DAY_MS,
    });
  }

  if (store.state.lastRunAt) {
    const h = (now - new Date(store.state.lastRunAt).getTime()) / HOUR_MS;
    if (h > everyHours * 3) {
      out.push({
        key: 'backup:sched-stale',
        severity: 'warning',
        title: `Графикът е включен, но не е пускан от ${plural(Math.round(h), 'час', 'часа')}`,
        body: `Каданс ${plural(everyHours, 'час', 'часа')}. Или задачата не тръгва (виж „Задачи"), или панелът е бил спрян в часа на бекъпа. Включен график, който не се пуска, е по-опасен от изключен — изглежда като покритие.`,
        sustain: false,
        repeatEvery: DAY_MS,
      });
    }
  }
  return out;
}
