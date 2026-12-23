import { hasKey, translator, type Locale } from '../i18n.js';

/**
 * „?“ до всяко нещо (собственикът, 22.12.2026: „до всяко нещо искам on hover ? с обяснение какво е и за какво
 * служи“). Обяснението живее под ключа на самия текст: етикетът `app.doc.price` се обяснява от
 * `tips-app.doc.price` (файловете `locales/<език>/tips-*.json`) — така едно и също поле навсякъде се обяснява
 * еднакво, а `tests/tips.test.ts` намира всеки етикет, колона, раздел или секция без обяснение.
 *
 * В изгледа: `<%- tip('app.doc.price') %>`. Бутонът работи и без скрипт (`title`); с `public/js/tip.js` —
 * при посочване, докосване, фокус и F1 в полето, а Escape го затваря (WCAG 1.4.13).
 */
export function tipKey(key: string): string {
  const dot = key.indexOf('.');
  return dot === -1 ? `tips-${key}` : `tips-${key.slice(0, dot)}${key.slice(dot)}`;
}

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export type TipOptions = {
  /** Името на обяснявания елемент, когато не е самият текст под `key` (напр. поле от настройките). */
  name?: string;
  params?: Record<string, string | number>;
};

/** Бутонът „?“ с готов текст — за описания, които вече живеят в кода (настройките на мастър панела). */
export function tipText(locale: Locale, name: string, explanation: string): string {
  const t = translator(locale);
  const text = escapeAttribute(explanation);
  const label = escapeAttribute(name ? t('tips.aria', { name }) : t('tips.ariaPlain'));
  return `<button type="button" class="tip" data-tip="${text}" title="${text}" aria-label="${label}">?</button>`;
}

/** Бутонът „?“ за етикет с ключ, или празно, когато няма обяснение (тестът за покритие го хваща). */
export function tipButton(locale: Locale, key: string, options: TipOptions = {}): string {
  const target = tipKey(key);
  if (!hasKey(locale, target)) return '';
  const t = translator(locale);
  const name = options.name ?? (hasKey(locale, key) ? t(key, options.params) : '');
  return tipText(locale, name, t(target, options.params));
}

/**
 * Името на колона от регистъра на мастър панела (src/admin/resources.ts) — `fields.<колона>`, а където една
 * колона значи различно нещо в отделна таблица: `fields.byTable.<таблица>.<колона>`.
 */
export function fieldKey(slug: string, column: string): string {
  const own = `fields.byTable.${slug}.${column}`;
  return hasKey('bg', own) ? own : `fields.${column}`;
}

/** Помощникът за изгледа на даден език — `res.locals.tip`. */
export const tipFor =
  (locale: Locale) =>
  (key: string, options?: TipOptions): string =>
    tipButton(locale, key, options);
