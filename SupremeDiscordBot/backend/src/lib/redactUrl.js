// backend/src/lib/redactUrl.js
// Адресът на заявката, какъвто влиза в access лога (morgan), без тайните в
// query частта. Callback-ът на Discord носи `code` (обменя се за токени) и
// `state`, а архивните транскрипти — `t` (единственият ключ към лични данни
// в транскрипта). `q` е текст за търсене — при новия тикет ботът праща в него
// причината от /new, отговорите от формата или цитираното съобщение (3.16.0).
// `search` и `query` са търсенията на персонала по име (тикети, кандидатури, админ
// конзола) — потребителски имена, същият клас (ревю 16.12.2026).
// Дневникът не бива да е място, откъдето те се четат.

const SECRET_PARAMS = /([?&](?:code|state|t|q|search|query)=)[^&#]*/gi;

export function redactSecretParams(url) {
  return typeof url === "string" ? url.replace(SECRET_PARAMS, "$1[redacted]") : url;
}

// Редът в access лога (morgan) и в реда за грешка пази САМО пътя: без query частта и без фрагмента.
// Политиката, ROPA и формулярът за Discord казват „IP, време, метод, път и статус“ (17.12.2026);
// списък на „опасните“ параметри винаги изостава от новия параметър, затова query частта отпада цяла.
export function logPath(url) {
  return typeof url === "string" ? url.split("#")[0].split("?")[0] : url;
}

/**
 * Само кадрите на стека (`    at …`), без съобщението. 3.18.1, трето ревю (K3/R1): първият ред на
 * стека е `${name}: ${message}`, а Prisma рендира в съобщението аргументите на заявката — стойности от
 * query частта и тялото. Махат се САМО заглавието и съобщението в началото на стека (може да е на
 * няколко реда, и такива, които приличат на кадри) — четвърти кръг (K1): глобално триене на кратко
 * съобщение („at“, „src“) изтриваше и кадрите. После остават само редовете-кадри.
 */
export function stackFrames(err) {
  if (typeof err?.stack !== "string") return undefined;
  let s = err.stack;
  const msg = typeof err.message === "string" ? err.message : "";
  const name = typeof err.name === "string" ? err.name : "";
  // Ретест (K1b): заглавието се маха цяло по точния префикс „<име>: <съобщение>“ — иначе име, което
  // съдържа съобщението, поема първото срещане и копието в заглавието остава. Резервът (името е сменено
  // след първия достъп до стека, затова заглавието е със старото) е първото срещане на съобщението.
  const head = name && msg ? `${name}: ${msg}` : name || msg;
  if (head && s.startsWith(head)) s = s.slice(head.length);
  else if (msg) {
    const at = s.indexOf(msg);
    if (at >= 0) s = s.slice(0, at) + s.slice(at + msg.length);
  }
  const frames = s.split("\n").filter((l) => /^\s+at /.test(l));
  return frames.length ? frames.join("\n") : undefined;
}

/**
 * Аргументите за `console.error` в обработчика на грешки (index.js) — 3.18.1, второ ревю (K4/R6).
 * Целият обект на грешката не влиза: body-parser слага суровото тяло на счупен JSON в `err.body`,
 * Prisma — стойности в `err.meta`, а Node печата собствените полета. Остават методът, пътят (без
 * query), статусът, името, кодът и типът; при 5xx — и кадрите на стека (нужни за отстраняване), но
 * БЕЗ съобщението (трето ревю, K3/R1). При 4xx съобщението отпада изцяло: клиентът го получава в отговора.
 *
 * `status` е статусът, който обработчикът ВРЪЩА (трето ревю, K1): грешка само със `statusCode: 400`
 * (Stripe SDK) връща 500, а в лога беше „400“ и без стек. Без подаден статус — същото правило като
 * обработчика: `err.status`, иначе 500.
 */
// Име, код и тип влизат само ако приличат на идентификатор („PrismaClientKnownRequestError“, „P2002“,
// „ECONNREFUSED“, „entity.parse.failed“) — ретест K1b: свободен текст там (име = съобщението) е канал
// за същото изтичане, което стекът вече не пропуска.
const IDENT = /^[\w$.:-]{1,64}$/;
const ident = (v) =>
  (typeof v === "string" || typeof v === "number") && IDENT.test(String(v)) ? v : undefined;

export function errorLogArgs(err, req, id, status = Number(err?.status) || 500) {
  const line = `[err ${id}] ${req?.method || "?"} ${logPath(req?.originalUrl || req?.url)} ${status}`;
  const info = { name: ident(err?.name), code: ident(err?.code), type: ident(err?.type) };
  if (status >= 500) info.stack = stackFrames(err);
  return [line, Object.fromEntries(Object.entries(info).filter(([, v]) => v != null))];
}
