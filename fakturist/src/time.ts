export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Днешната дата в България („ГГГГ-ММ-ДД“) — датите на документите са местни, не UTC. */
export function sofiaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Дата за показ „ДД.ММ.ГГГГ“ по софийско време: момент (анулиране, покана, ключ) около полунощ по UTC е
 * друг ден в България. Датите без час (издаване, падеж — пазят се като полунощ UTC) остават същите.
 */
export function bgDate(value: Date): string {
  return sofiaToday(value).split('-').reverse().join('.');
}

/** Точна дата „ГГГГ-ММ-ДД“ — V8 приема „2026-02-30“ и я прехвърля в март; тук не. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Момент за показ: „22.12.2026 14:05“, по софийско време (SPEC 81). */
export function bgDateTime(value: Date): string {
  const time = new Intl.DateTimeFormat('bg-BG', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Europe/Sofia',
  }).format(value);
  return `${bgDate(value)} ${time}`;
}

/** Местният час в София: година, месец (1–12), ден, час, минута, секунда, милисекунда. */
export type SofiaParts = [number, number, number, number, number, number, number];

const SOFIA = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Sofia',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

export function sofiaParts(date: Date): SofiaParts {
  const parts = Object.fromEntries(SOFIA.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  const at = (type: string) => parts[type] ?? 0;
  return [
    at('year'),
    at('month'),
    at('day'),
    at('hour'),
    at('minute'),
    at('second'),
    date.getUTCMilliseconds(),
  ];
}

/**
 * Моментът на местен час в София. Час, който не съществува (пролетната смяна на часовника), минава напред
 * с пропуснатия час — денят остава същият.
 */
export function fromSofia([y, m, d, h, min, s, ms]: SofiaParts): Date {
  const local = Date.UTC(y, m - 1, d, h, min, s, ms);
  const offset = (at: number) => {
    const [py, pm, pd, ph, pmin, ps, pms] = sofiaParts(new Date(at));
    return Date.UTC(py, pm - 1, pd, ph, pmin, ps, pms) - at;
  };
  // Отместването преди и след: при несъществуващ час остава зимното (по-малкото).
  const first = local - offset(local);
  const second = local - offset(first);
  return new Date(offset(second) === local - second ? second : Math.max(first, second));
}

/** Първата минута на месеца в София — „този месец“ в броячите, както в обобщението на документите. */
export function sofiaMonthStart(now: Date = new Date()): Date {
  const [year, month] = sofiaParts(now);
  return fromSofia([year, month, 1, 0, 0, 0, 0]);
}
