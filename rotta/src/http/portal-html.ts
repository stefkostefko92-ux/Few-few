import type { PortalView } from '../domain/portal-view.js';

/**
 * Страницата на портала за възложителя (SPEC инв. 73), рендирана на сървъра: без JavaScript, стилът е с nonce
 * (CSP), всеки текст е екраниран. Езикът е по Accept-Language: it (по подразбиране), en, bg.
 */
export type PortalLang = 'it' | 'en' | 'bg';

const T = {
  it: {
    title: 'Le tue spedizioni',
    lead: 'Stato dei viaggi degli ultimi 30 giorni e dei prossimi 14.',
    none: 'Nessun viaggio in questo periodo.',
    ref: 'Rif.',
    pickup: 'Ritiro',
    delivery: 'Consegna',
    planned: 'Previsto',
    eta: 'Arrivo stimato',
    done: 'Completato',
    pod: 'Prova di consegna (PDF)',
    trip: {
      PLANNED: 'Pianificato',
      IN_PROGRESS: 'In viaggio',
      COMPLETED: 'Completato',
      CANCELLED: 'Annullato',
    },
    stop: { PENDING: 'In attesa', DONE: 'Fatto', FAILED: 'Non riuscito' },
    updated: 'Aggiornato',
  },
  en: {
    title: 'Your shipments',
    lead: 'Status of trips from the last 30 days and the next 14.',
    none: 'No trips in this period.',
    ref: 'Ref.',
    pickup: 'Pickup',
    delivery: 'Delivery',
    planned: 'Planned',
    eta: 'Estimated arrival',
    done: 'Completed',
    pod: 'Proof of delivery (PDF)',
    trip: {
      PLANNED: 'Planned',
      IN_PROGRESS: 'On the road',
      COMPLETED: 'Completed',
      CANCELLED: 'Cancelled',
    },
    stop: { PENDING: 'Waiting', DONE: 'Done', FAILED: 'Not completed' },
    updated: 'Updated',
  },
  bg: {
    title: 'Вашите пратки',
    lead: 'Състоянието на курсовете от последните 30 дни и следващите 14.',
    none: 'Няма курсове за този период.',
    ref: 'Реф.',
    pickup: 'Натоварване',
    delivery: 'Доставка',
    planned: 'Планирано',
    eta: 'Очаквано пристигане',
    done: 'Приключено',
    pod: 'Доказателство за доставка (PDF)',
    trip: {
      PLANNED: 'Планиран',
      IN_PROGRESS: 'На път',
      COMPLETED: 'Приключен',
      CANCELLED: 'Отменен',
    },
    stop: { PENDING: 'Чака', DONE: 'Готово', FAILED: 'Неуспешно' },
    updated: 'Обновено',
  },
} as const;

export function pickLang(header: string | undefined): PortalLang {
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const code = part.trim().slice(0, 2);
    if (code === 'it' || code === 'en' || code === 'bg') return code;
  }
  return 'it';
}

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const HEX = /^#[0-9A-F]{6}$/;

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
  const t = T[o.lang];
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
  const accent = o.color && HEX.test(o.color) ? o.color : '#1A5FB4';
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
              ? `<a href="/c/${esc(o.token)}/pod/${esc(s.id)}" rel="noopener">${t.pod}</a>`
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
  return `<!doctype html>
<html lang="${o.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(t.title)} · ${esc(o.company)}</title>
<style nonce="${esc(o.nonce)}">
:root{--a:${accent};--ink:#14202b;--ink2:#4a5868;--line:#dde3ea;--bg:#f4f6f8;--panel:#fff;--ok:#1d7a46;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--ink:#e8edf2;--ink2:#a9b4c0;--line:#2c3742;--bg:#10161c;--panel:#18212a;--ok:#5cc98a;--bad:#ff8a80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{border-top:6px solid var(--a);background:var(--panel);padding:20px 16px}
header p{margin:4px 0 0;color:var(--ink2)}h1{margin:0;font-size:24px}
main{max-width:760px;margin:0 auto;padding:16px}
.trip{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px;margin:0 0 16px}
.trip h2{margin:0 0 8px;font-size:17px;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.trip small{color:var(--ink2);font-weight:400}
.badge{margin-left:auto;font-size:13px;border:1px solid var(--line);border-radius:999px;padding:2px 10px}
ol{list-style:none;margin:0;padding:0}.stop{padding:8px 0;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.kind{font-size:12px;color:var(--ink2);min-width:84px}.st{width:100%;color:var(--ink2);font-size:14px}
.done .st{color:var(--ok)}.failed .st{color:var(--bad)}a{color:var(--a);font-weight:600}
footer{max-width:760px;margin:0 auto;padding:8px 16px 32px;color:var(--ink2);font-size:13px}
</style>
</head>
<body>
<header><h1>${esc(t.title)}</h1><p>${esc(o.customer)} · ${esc(o.company)}</p></header>
<main>
<p>${t.lead}</p>
${trips || `<p>${t.none}</p>`}
</main>
<footer>${t.updated} ${esc(fmt(view.generatedAt))} · Rotta</footer>
</body>
</html>`;
}
