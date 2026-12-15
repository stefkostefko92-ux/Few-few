import type { PublicTripView } from '../domain/public-view.js';
import { esc } from '../domain/html.js';
import { DEFAULT_ACCENT, HEX, head } from './portal-html.js';
import { PORTAL_LANGS, PORTAL_TEXT, type PortalLang } from './portal-text.js';

/**
 * Линкът за клиента в браузъра (SPEC инв. 28): страница, рендирана на сървъра, без JavaScript (стилът е с nonce),
 * всеки текст е екраниран. Само статус и ETA, закръглен до 15 мин — без координати, шофьор и номер. Опреснява се
 * сама на всяка минута.
 */

export const TRACK_REFRESH_SECONDS = 60;

export const TRACK_TEXT = {
  it: {
    title: 'Stato della spedizione',
    stops: 'Le tappe',
    lead: 'Vedi solo lo stato e l’orario previsto, arrotondato al quarto d’ora. La pagina si aggiorna da sola ogni minuto.',
    eta: 'Arrivo previsto',
    delayed: 'in ritardo',
    done: 'Completato alle',
    noCity: 'Località non indicata',
    updated: 'Aggiornato alle',
  },
  en: {
    title: 'Shipment status',
    stops: 'The stops',
    lead: 'You see only the status and the expected time, rounded to the quarter hour. The page refreshes itself every minute.',
    eta: 'Expected arrival',
    delayed: 'delayed',
    done: 'Completed at',
    noCity: 'Place not given',
    updated: 'Updated at',
  },
  bg: {
    title: 'Състояние на пратката',
    stops: 'Спирките',
    lead: 'Виждате само състоянието и очаквания час, закръглен до четвърт час. Страницата се опреснява сама всяка минута.',
    eta: 'Очаквано пристигане',
    delayed: 'със закъснение',
    done: 'Приключено в',
    noCity: 'Мястото не е посочено',
    updated: 'Обновено в',
  },
} as const satisfies Record<PortalLang, Record<string, string>>;

export function renderTrackHtml(
  view: PublicTripView,
  o: {
    lang: PortalLang;
    nonce: string;
    token: string;
    company: string;
    color: string | null;
    now: Date;
  },
): string {
  const t = TRACK_TEXT[o.lang];
  const p = PORTAL_TEXT[o.lang];
  const tag = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' }[o.lang];
  const when = new Intl.DateTimeFormat(tag, {
    timeZone: 'Europe/Rome',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const clock = new Intl.DateTimeFormat(tag, {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    minute: '2-digit',
  });
  const accent = o.color && HEX.test(o.color) ? o.color : DEFAULT_ACCENT;
  const stops = view.stops
    .map((s) => {
      const detail = s.completedAt
        ? `${t.done} ${when.format(new Date(s.completedAt))}`
        : s.eta
          ? `${t.eta} ${when.format(new Date(s.eta))}${s.delayed ? ` · ${t.delayed}` : ''}`
          : '';
      return (
        `<li class="stop ${esc(s.status.toLowerCase())}"><span class="kind">${s.kind === 'PICKUP' ? p.pickup : p.delivery}</span>` +
        `<strong>${s.city ? esc(s.city) : t.noCity}</strong>` +
        `<span class="st">${p.stop[s.status]}${detail ? ` · ${esc(detail)}` : ''}</span></li>`
      );
    })
    .join('');
  const langs = PORTAL_LANGS.map((l) =>
    l === o.lang
      ? `<a aria-current="true" lang="${l}">${l.toUpperCase()}</a>`
      : `<a href="/t/${esc(o.token)}?lang=${l}" hreflang="${l}" lang="${l}">${l.toUpperCase()}</a>`,
  ).join('');
  const refresh = `\n<meta http-equiv="refresh" content="${TRACK_REFRESH_SECONDS}">`;
  return `${head(o.lang, o.nonce, `${t.title} · ${o.company}`, accent, refresh)}
<body>
<header><nav class="langs" aria-label="${p.languages}">${langs}</nav><h1>${t.title}</h1><p>${esc(o.company)}</p></header>
<main>
<section class="trip"><h2>${t.stops}<span class="badge">${p.trip[view.status]}</span></h2>
<ol>${stops}</ol></section>
<p>${t.lead}</p>
</main>
<footer>${t.updated} ${esc(clock.format(o.now))} · Rotta</footer>
</body>
</html>`;
}
