/**
 * Дати, часове и пари за офиса. Парите са цели евроцентове навсякъде; делението е само за показване. Часовете са в
 * часовата зона на фирмата, не на браузъра — диспечер в София пише часа на клиента в Болоня (SPEC инв. 55).
 */

export const COMPANY_TZ = 'Europe/Rome';

const pad = (n: number): string => String(n).padStart(2, '0');

function partsIn(utcMs: number, tz: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const out: Record<string, number> = {};
  for (const p of parts) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

/** С колко зоната е напред от UTC в този момент (мс). */
function zoneOffsetMs(utcMs: number, tz: string): number {
  const p = partsIn(utcMs, tz);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - utcMs;
}

/** Днешната дата в зоната на фирмата, `YYYY-MM-DD`. */
export function todayIso(now: Date = new Date()): string {
  const p = partsIn(now.getTime(), COMPANY_TZ);
  return `${p.year}-${pad(p.month!)}-${pad(p.day!)}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Месецът в зоната на фирмата, `YYYY-MM` — като на сървъра (`romeMonth`). */
export const currentMonth = (now: Date = new Date()): string => todayIso(now).slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** Понеделникът на седмицата на датата. */
export function weekStart(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(iso, -((dow + 6) % 7));
}

export const isIsoDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** „mercoledì 2 dicembre“. */
export function dayLabel(iso: string, tag: string, opts: Intl.DateTimeFormatOptions = {}): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(tag, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    ...opts,
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function timeOf(iso: string | null, tag: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(tag, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: COMPANY_TZ,
  }).format(new Date(iso));
}

export function money(cents: number, tag: string): string {
  return new Intl.NumberFormat(tag, { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

/**
 * „1.250,00“, „1250,5“, „1 250.00 €“ → 125000 центове. Последният разделител с 1–2 цифри след него е
 * десетичният; хилядите са групи от точно 3 цифри („1,2,3“ не е сума). Невалидно или над `max` → null;
 * по подразбиране 50 000 € (SPEC инв. 25), плановете на абонамента стигат до 100 000 € (CHECK в базата).
 */
export function parseEuroToCents(input: string, max = 5_000_000): number | null {
  const s = input
    .replace(/[€\u00a0]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!s) return null;
  const m = /^(.*?)[.,](\d{1,2})$/.exec(s);
  const whole = m ? m[1]! : s;
  if (!/^(\d{1,3}([., ]\d{3})*|\d+)$/.test(whole)) return null;
  const frac = m ? m[2]!.padEnd(2, '0') : '00';
  const cents = Number(whole.replace(/[., ]/g, '')) * 100 + Number(frac);
  return Number.isSafeInteger(cents) && cents <= max ? cents : null;
}

/** Поле от формата: празното (и само интервали) отива към сървъра като null. */
export const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/** Цяло число в [min, max], написано само с цифри — границите на сървъра, проверени преди изпращане. */
export const wholeWithin = (v: string, min: number, max: number): boolean =>
  /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;

export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return `${Math.floor(cents / 100)},${pad(cents % 100)}`;
}

/** Час `HH:mm` на деня `iso` в зоната на фирмата → ISO момент. При смяната на часа — най-близкият валиден. */
export function localInstant(iso: string, hhmm: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const [h, min] = hhmm.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = zoneOffsetMs(guess, COMPANY_TZ);
  let t = guess - first;
  const second = zoneOffsetMs(t, COMPANY_TZ);
  if (second !== first) t = guess - second;
  return new Date(t).toISOString();
}

export function hhmmOf(instant: string | null): string {
  if (!instant) return '';
  const p = partsIn(Date.parse(instant), COMPANY_TZ);
  return `${pad(p.hour!)}:${pad(p.minute!)}`;
}

/** The server's bound for gross weight (`trip-schema.ts`): 100 000 kg. */
export const MAX_GRAMS = 100_000_000;

/** Килограми „8450,5“ → цели грамове (до 3 знака, без float); невалидно или над 100 000 кг → null. */
export function parseKgToGrams(input: string): number | null {
  const m = /^(\d{1,6})(?:[.,](\d{1,3}))?$/.exec(input.trim());
  if (!m) return null;
  const grams = Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0'));
  return grams <= MAX_GRAMS ? grams : null;
}

export function gramsToKgInput(grams: number | null): string {
  if (grams === null) return '';
  const frac = String(grams % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return frac ? `${Math.floor(grams / 1000)},${frac}` : String(Math.floor(grams / 1000));
}

/** Минутата от деня като часовник `HH:MM` (1440 е краят на деня — `24:00`). */
export const clockOf = (minute: number): string =>
  `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

/** `HH:MM` → минутата от деня (0–1439); друго → null (SPEC инв. 85). */
export function minuteOf(clock: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Сегашната минута от деня в зоната на фирмата. */
export function nowMinute(now: Date = new Date()): number {
  const p = partsIn(now.getTime(), COMPANY_TZ);
  return p.hour! * 60 + p.minute!;
}

/** Най-много метри от пода на един камион — 13,6 м (SPEC инв. 86). */
export const MAX_LOADING_DM = 136;

/** Метри от пода „6,5“ → десети от метъра (65), както на сървъра; невалидно или извън 0,1–13,6 → null. */
export function parseMetersToDm(input: string): number | null {
  const m = /^(\d{1,2})(?:[.,](\d))?$/.exec(input.trim());
  if (!m) return null;
  const dm = Number(m[1]) * 10 + Number(m[2] ?? '0');
  return dm >= 1 && dm <= MAX_LOADING_DM ? dm : null;
}

/** 65 → „6,5“; 60 → „6“. */
export function dmToMetersInput(dm: number | null): string {
  if (dm === null) return '';
  return dm % 10 ? `${Math.floor(dm / 10)},${dm % 10}` : String(dm / 10);
}
