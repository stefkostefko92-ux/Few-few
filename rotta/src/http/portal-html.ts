import type { PortalView } from '../domain/portal-view.js';
import { PORTAL_LANGS, PORTAL_TEXT, type PortalLang } from './portal-text.js';

/**
 * Страницата на портала за възложителя (SPEC инв. 73), рендирана на сървъра: без JavaScript, стилът е с nonce
 * (CSP), всеки текст е екраниран. Езикът е от portalLang (`?lang=`, иначе it), с превключвател.
 */
export const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const HEX = /^#[0-9A-F]{6}$/;
export const DEFAULT_ACCENT = '#1A5FB4';

const STYLE = `
:root{--ink:#14202b;--ink2:#4a5868;--line:#dde3ea;--bg:#f4f6f8;--panel:#fff;--ok:#1d7a46;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--ink:#e8edf2;--ink2:#a9b4c0;--line:#2c3742;--bg:#10161c;--panel:#18212a;--ok:#5cc98a;--bad:#ff8a80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{border-top:6px solid var(--a);background:var(--panel);padding:20px 16px}
header p{margin:4px 0 0;color:var(--ink2)}
.langs{float:right;display:flex;gap:4px}.langs a{font-size:13px;padding:4px 8px;border-radius:999px;border:1px solid var(--line);text-decoration:none}.langs a[aria-current]{border-color:var(--a);color:var(--ink)}h1{margin:0;font-size:24px}
main{max-width:760px;margin:0 auto;padding:16px}
.trip{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px;margin:0 0 16px}
.trip h2{margin:0 0 8px;font-size:17px;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.trip small{color:var(--ink2);font-weight:400}
.badge{margin-left:auto;font-size:13px;border:1px solid var(--line);border-radius:999px;padding:2px 10px}
ol{list-style:none;margin:0;padding:0}.stop{padding:8px 0;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.kind{font-size:12px;color:var(--ink2);min-width:84px}.st{width:100%;color:var(--ink2);font-size:14px}
.done .st{color:var(--ok)}.failed .st{color:var(--bad)}a{color:var(--a);font-weight:600}
footer{max-width:760px;margin:0 auto;padding:8px 16px 32px;color:var(--ink2);font-size:13px}
`;

/** `extra` — още редове в <head> (напр. самоопресняването на линка за клиента). */
export function head(
  lang: PortalLang,
  nonce: string,
  title: string,
  accent: string,
  extra = '',
): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">${extra}
<title>${esc(title)}</title>
<style nonce="${esc(nonce)}">
:root{--a:${accent}}${STYLE}
</style>
</head>`;
}

/** Невалиден, изтекъл или отменен линк и твърде много заявки — без подробности защо, на езика на клиента. */
export function renderPortalError(
  lang: PortalLang,
  kind: 'notFound' | 'tooMany',
  nonce: string,
): string {
  const t = PORTAL_TEXT[lang][kind];
  return `${head(lang, nonce, t.title, DEFAULT_ACCENT)}
<body>
<header><h1>${esc(t.title)}</h1></header>
<main><p>${esc(t.text)}</p></main>
</body>
</html>`;
}

export function renderPortalHtml(
  view: PortalView,
  o: {
    lang: PortalLang;
    nonce: string;
    token: string;
    company: string;
    customer: string;
    color: string | null;
  },
): string {
  const t = PORTAL_TEXT[o.lang];
  const tag = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' }[o.lang];
  const time = new Intl.DateTimeFormat(tag, {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const date = new Intl.DateTimeFormat(tag, {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });
  const fmt = (v: string | null) => (v ? time.format(new Date(v)) : '');
  const accent = o.color && HEX.test(o.color) ? o.color : DEFAULT_ACCENT;
  const trips = view.trips
    .map((tr) => {
      const stops = tr.stops
        .map((s) => {
          const when = s.completedAt
            ? `${t.done} ${fmt(s.completedAt)}`
            : s.etaAt
              ? `${t.eta} ${fmt(s.etaAt)}`
              : s.plannedAt
                ? `${t.planned} ${fmt(s.plannedAt)}`
                : '';
          return (
            `<li class="stop ${esc(s.status.toLowerCase())}"><span class="kind">${s.kind === 'PICKUP' ? t.pickup : t.delivery}</span>` +
            `<strong>${esc(s.name)}</strong>${s.city ? ` · ${esc(s.city)}` : ''}` +
            `<span class="st">${t.stop[s.status as keyof typeof t.stop] ?? esc(s.status)}${when ? ` · ${esc(when)}` : ''}</span>` +
            (s.pod
              ? `<a href="/c/${esc(o.token)}/pod/${esc(s.id)}?lang=${o.lang}" rel="noopener">${t.pod}</a>`
              : '') +
            '</li>'
          );
        })
        .join('');
      return (
        `<section class="trip"><h2>${esc(date.format(new Date(`${tr.date}T00:00:00Z`)))}` +
        `${tr.reference ? ` <small>${t.ref} ${esc(tr.reference)}</small>` : ''}` +
        `<span class="badge">${t.trip[tr.status as keyof typeof t.trip] ?? esc(tr.status)}</span></h2>` +
        `<ol>${stops}</ol></section>`
      );
    })
    .join('');
  const langs = PORTAL_LANGS.map((l) =>
    l === o.lang
      ? `<a aria-current="true" lang="${l}">${l.toUpperCase()}</a>`
      : `<a href="/c/${esc(o.token)}?lang=${l}" hreflang="${l}" lang="${l}">${l.toUpperCase()}</a>`,
  ).join('');
  return `${head(o.lang, o.nonce, `${t.title} · ${o.company}`, accent)}
<body>
<header><nav class="langs" aria-label="${t.languages}">${langs}</nav><h1>${esc(t.title)}</h1><p>${esc(o.customer)} · ${esc(o.company)}</p></header>
<main>
<p>${t.lead}</p>
${trips || `<p>${t.none}</p>`}
</main>
<footer>${t.updated} ${esc(fmt(view.generatedAt))} · Rotta</footer>
</body>
</html>`;
}
