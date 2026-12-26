// frontend/src/lib/sentryScrub.js
// Какво от сайта стига до Sentry — същото обещание като бекенда (backend/src/instrument.js) и бота
// (bot/src/utils/sentryScrub.js): без тела на заявки, бисквитки, заглавки с идентификация и query.
//
// ЗАЩО (ревюто на Разбивача, 17.12.2026): `main.jsx` викаше `Sentry.init` без филтър. Браузърният
// SDK праща адреса на страницата, препращача и следите за навигация и fetch с пълната query част —
// а страницата на транскрипта носи ключа си в `?t=`. Пакетите не делят код, затова логиката е
// огледална на бота, с добавени полета на браузъра (from/to на навигацията, Referer, съобщенията).

const stripQuery = (u) => (typeof u === "string" ? u.split("#")[0].split("?")[0] : u);

// Адрес вътре в текст (съобщение на грешка): пътят остава, query и фрагментът отпадат.
const URL_IN_TEXT = /((?:https?:\/\/[^\s?#"'<>]+)|(?:\/[^\s?#"'<>]*))[?#][^\s"'<>)]*/g;
// Голо „?ключ=…“ или „&ключ=…“ без път пред него (3.18.1, второ ревю K3): също отпада.
const BARE_PARAM = /[?&][A-Za-z0-9_.[\]-]+=[^\s"'<>)]*/g;
const stripQueryInText = (s) => (typeof s === "string" ? s.replace(URL_IN_TEXT, "$1").replace(BARE_PARAM, "") : s);

function scrubData(d) {
  if (!d || typeof d !== "object") return;
  for (const k of Object.keys(d)) {
    if (/client_ip|client\.address|net\.peer\.ip|user_agent\.original/i.test(k)) delete d[k];
    else if (/^http\.(query|fragment)$|^url\.(query|fragment)$/i.test(k)) delete d[k];
    else if (/^(from|to)$|(^|\.)(url|target|route)$|http\.url|url\.full/i.test(k) && typeof d[k] === "string") d[k] = stripQuery(d[k]);
  }
}

/** Следа (breadcrumb): без query и фрагмент; методът, пътят и статусът остават. */
export function scrubBreadcrumb(b) {
  if (b?.data) scrubData(b.data);
  // Следите от конзолата носят суровите аргументи (3.18.1, второ ревю K3/R5).
  if (Array.isArray(b?.data?.arguments)) b.data.arguments = b.data.arguments.map((a) => (typeof a === "string" ? stripQueryInText(a) : a));
  if (b?.message) b.message = stripQueryInText(b.message);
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
    const h = event.request.headers || {};
    for (const k of Object.keys(h)) {
      if (/^(authorization|cookie|x-api-key|x-signature.*)$/i.test(k)) delete h[k];
      else if (/^referer$/i.test(k)) h[k] = stripQuery(h[k]);
    }
  }
  if (event.transaction) event.transaction = stripQuery(event.transaction);
  if (event.message) event.message = stripQueryInText(event.message);
  for (const v of event.exception?.values || []) {
    if (v.value) v.value = stripQueryInText(v.value);
    // Кадрите на стека: при window.onerror без стек SDK слага пълния адрес на страницата (3.18.1, K3).
    for (const fr of v.stacktrace?.frames || []) {
      if (fr.filename) fr.filename = stripQuery(fr.filename);
      if (fr.abs_path) fr.abs_path = stripQuery(fr.abs_path);
    }
  }
  // Свободните extra не излизат: не знаем какво носят (3.18.1, R5).
  delete event.extra;
  scrubData(event.contexts?.trace?.data);
  for (const s of event.spans || []) { scrubData(s.data); if (s.description) s.description = stripQueryInText(s.description); }
  for (const b of event.breadcrumbs || []) scrubBreadcrumb(b);
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  return event;
}

/** Всичко, което `Sentry.init` в `main.jsx` трябва да получи. */
export const SENTRY_PRIVACY = Object.freeze({
  sendDefaultPii: false,
  beforeSend: scrubEvent,
  beforeSendTransaction: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
});
