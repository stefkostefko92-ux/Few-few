/**
 * Адресът на гестионала на фирмата — връзката с ERP Ascensori, етап 0 (договорът:
 * `erp-ascensori/docs/spec/rilievi.md`). Rilievi само СОЧИ: картата отваря импианта в гестионала по матрикулата.
 * Сървърът не говори с гестионала — връзката я отваря човекът. Чисто, без база.
 */

export const MASSIMO_URL_GESTIONALE = 200;

/**
 * Адресът от формата: `https://`, без потребител и парола, без `?`, `#` и `@`, до 200 знака; хостът — с малки букви,
 * наклонените черти накрая отпадат. Празно — `url: null` (адресът се маха).
 */
export function urlGestionaleDa(raw: unknown): { ok: true; url: string | null } | { ok: false } {
  if (raw === undefined) return { ok: true, url: null };
  if (typeof raw !== 'string') return { ok: false };
  const v = raw.trim();
  if (v === '') return { ok: true, url: null };
  // `@` — и в пътя: CHECK-ът в базата го спира навсякъде, формата казва същото.
  if (/\s|[?#@]/.test(v) || !/^https:\/\//i.test(v)) return { ok: false };
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { ok: false };
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) return { ok: false };
  const url = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  return url.length <= MASSIMO_URL_GESTIONALE ? { ok: true, url } : { ok: false };
}

/**
 * Импиантът в гестионала по матрикулата — адрес в запазената му зона; без адрес или матрикула — нищо. `.` и `..`
 * също нищо: `encodeURIComponent` не ги кодира и браузърът би нормализирал пътя до друга страница.
 */
export function linkGestionale(
  base: string | null | undefined,
  matricola: string | null | undefined,
): string | null {
  const m = matricola?.trim();
  return base && m && m !== '.' && m !== '..'
    ? `${base}/impianti/matricola/${encodeURIComponent(m)}`
    : null;
}
