// bot/src/utils/sentryScrub.js
// Какво от бота стига до Sentry (САЩ) — същото обещание като в бекенда (backend/src/instrument.js).
//
// ЗАЩО (ревю на Кодаджията 16.12.2026): политиката казва „request bodies, cookies,
// authentication headers and query strings are removed“, а ботът викаше `Sentry.init` без
// никакъв филтър. @sentry/node 10 пише query частта на всяка изходяща заявка в отделно поле
// на следата (`data["http.query"]`) — включително `?q=<текстът на новия тикет>` към базата
// знания — и тази следа пътува с всяка следваща грешка. Пакетите не делят код, затова
// логиката е огледална на бекенда, с изрично махане на полетата на следите.

const stripQuery = (u) => (typeof u === "string" ? u.split("?")[0].split("#")[0] : u);

function scrubData(d) {
  if (!d || typeof d !== "object") return;
  for (const k of Object.keys(d)) {
    if (/client_ip|client\.address|net\.peer\.ip|user_agent\.original/i.test(k)) delete d[k];
    else if (/^http\.(query|fragment)$|^url\.(query|fragment)$/i.test(k)) delete d[k];
    else if (/(^|\.)(url|target|route)$|http\.url|url\.full/i.test(k) && typeof d[k] === "string") d[k] = stripQuery(d[k]);
  }
}

/** Следа (breadcrumb): без query и fragment; методът, пътят и статусът остават. */
export function scrubBreadcrumb(b) {
  if (b?.data) scrubData(b.data);
  return b;
}

/** Събитие или транзакция: без тяло, бисквитки, заглавки с идентификация, query, IP. */
export function scrubEvent(event) {
  if (!event) return event;
  if (event.request) {
    event.request.url = stripQuery(event.request.url);
    delete event.request.query_string;
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.env) delete event.request.env.REMOTE_ADDR;
    const h = event.request.headers || {};
    for (const k of Object.keys(h)) if (/^(authorization|cookie|x-bot-secret|x-api-key|x-signature.*)$/i.test(k)) delete h[k];
  }
  if (event.transaction) event.transaction = stripQuery(event.transaction);
  scrubData(event.contexts?.trace?.data);
  for (const s of event.spans || []) { scrubData(s.data); if (s.description) s.description = stripQuery(s.description); }
  for (const b of event.breadcrumbs || []) scrubBreadcrumb(b);
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  return event;
}
