/** Дати, часове и пари за офиса. Парите са цели евроцентове навсякъде; делението е само за показване. */

const pad = (n: number): string => String(n).padStart(2, '0');

/** Днешната дата в часовата зона на браузъра, `YYYY-MM-DD`. */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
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
  return new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function money(cents: number, tag: string): string {
  return new Intl.NumberFormat(tag, { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

/**
 * „1.250,00“, „1250,5“, „1 250.00 €“ → 125000 центове. Последният разделител с 1–2 цифри след него е
 * десетичният; другите са хиляди. Невалидно или над 50 000 € (SPEC инв. 25) → null.
 */
export function parseEuroToCents(input: string): number | null {
  const s = input.replace(/[\s€ ]/g, '');
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const m = /^(.*?)[.,](\d{1,2})$/.exec(s);
  const whole = (m ? m[1]! : s).replace(/[.,]/g, '');
  const frac = m ? m[2]!.padEnd(2, '0') : '00';
  if (!/^\d+$/.test(whole)) return null;
  const cents = Number(whole) * 100 + Number(frac);
  return Number.isSafeInteger(cents) && cents <= 5_000_000 ? cents : null;
}

export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return `${Math.floor(cents / 100)},${pad(cents % 100)}`;
}

/** Локален час `HH:mm` за деня `iso` → ISO момент (часовата зона на браузъра). */
export function localInstant(iso: string, hhmm: string): string | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const [h, min] = hhmm.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min).toISOString();
}

export function hhmmOf(instant: string | null): string {
  if (!instant) return '';
  const dt = new Date(instant);
  return `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}
