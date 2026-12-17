// backend/src/services/webhooks.js
// Deliver events to configured webhooks. Non-blocking: fires in background,
// logs failures to DB, tracks failCount.

import axios from "axios";
import crypto from "crypto";
import https from "https";
import { lookup as dnsLookup } from "dns/promises";
import { lookup as dnsLookupCb } from "dns";
import { isIP, BlockList } from "net";
import { prisma } from "../lib/prisma.js";
import { getServerTier, planHasFeature } from "../lib/premium.js";
import { decryptSafe } from "../lib/crypto.js";

const VALID_EVENTS = [
  "TICKET_OPEN", "TICKET_CLOSE", "TICKET_REOPEN", "TICKET_DELETE",
  "APPLICATION_SUBMITTED", "APPLICATION_APPROVED", "APPLICATION_DENIED",
  "GIVEAWAY_ENDED", "POLL_CLOSED",
  "VERIFICATION_SUCCESS", "VERIFICATION_FAILURE",
];

export { VALID_EVENTS };

// ─── SSRF protection ──────────────────────────────────────────────────────────
// Webhook URLs are user-supplied and delivery originates inside the Docker
// network, so internal/loopback/link-local/metadata targets must be rejected.

// Списъците се сравняват ДВОИЧНО (`net.BlockList`), не по низ.
//
// ДЕФЕКТЪТ (одит сигурност, 12.08.2026): проверката беше низова —
// `v6 === "::1"`, `v6.startsWith("::ffff:")`. Един и същ адрес обаче има много
// правописа и `net.isIP` приема всичките. Измерено на живо:
//     ::1                       → разпознат
//     0:0:0:0:0:0:0:1           → *** НЕ *** (същият адрес)
//     0:0:0:0:0:ffff:7f00:1     → *** НЕ *** (същото като ::ffff:127.0.0.1)
//
// И ВТОРИЯТ слой не спасяваше: `ssrfSafeLookup` виси на `dns.lookup`, а Node
// НЕ вика lookup за литерален IP — свързва директно. Проверено на живо:
// заявка към `https://[0:0:0:0:0:0:0:1]/` изобщо не мина през гарда. Тоест
// webhook с разгънат IPv6 loopback стигаше до самия контейнер.
//
// `BlockList` смята адреса, не текста, значи новите правописа не отварят
// дупка. Добавени са и три диапазона, които липсваха и водят навътре:
// NAT64 (64:ff9b::/96 обвива IPv4 → `64:ff9b::7f00:1` Е 127.0.0.1),
// 6to4/Teredo и IPv4 multicast/broadcast.
const V4_BLOCKED = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["127.0.0.0", 8],
  ["100.64.0.0", 10],                              // CGNAT
  ["169.254.0.0", 16],                             // link-local + облачни метаданни
  ["172.16.0.0", 12], ["192.168.0.0", 16],
  ["192.0.0.0", 24],                               // IETF protocol assignments
  ["198.18.0.0", 15],                              // бенчмарк
  ["224.0.0.0", 4],                                // multicast
  ["240.0.0.0", 4],                                // резервирани + 255.255.255.255
];
const V6_BLOCKED = [
  ["::", 128], ["::1", 128],
  ["fc00::", 7],                                   // ULA
  ["fe80::", 10],                                  // link-local
  // БЕЗ `::ffff:0:0/96` тук. Node сверява IPv4 адрес и срещу IPv4-mapped
  // правила, значи този запис блокира ВСЕКИ публичен IPv4 (проверено: 1.1.1.1
  // и 8.8.8.8 падаха). Вложеният IPv4 се проверява отделно, по-долу, срещу
  // IPv4 списъка — там `::ffff:127.0.0.1` пада, а `::ffff:1.1.1.1` минава.
  ["::", 96],                                      // IPv4-compatible (наследен)
  ["64:ff9b::", 96],                               // NAT64 — обвива ЦЯЛОТО IPv4
  ["2002::", 16],                                  // 6to4
  ["2001::", 32],                                  // Teredo
];

const blocklist = new BlockList();
for (const [addr, prefix] of V4_BLOCKED) blocklist.addSubnet(addr, prefix, "ipv4");
for (const [addr, prefix] of V6_BLOCKED) blocklist.addSubnet(addr, prefix, "ipv6");

function ipIsPrivate(ip) {
  const family = isIP(ip);
  if (!family) return true;            // не е адрес → не пускаме (fail closed)
  try {
    if (blocklist.check(ip, family === 4 ? "ipv4" : "ipv6")) return true;
    // IPv4-mapped/compatible вече е блокиран горе, но ако някога отпадне,
    // вложеният IPv4 трябва да мине и през IPv4 правилата, а не да се промъкне.
    const mapped = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return blocklist.check(mapped[1], "ipv4");
    return false;
  } catch {
    return true;                       // непознат формат → fail closed
  }
}

/**
 * Validate a user-supplied webhook URL. Returns an error string, or null if OK.
 * Used at create/update time (routes) and again at delivery time (DNS can change).
 */
export async function validateWebhookUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return "Invalid URL";
  }
  if (url.protocol !== "https:") return "Webhook URLs must use https://";
  if (url.username || url.password) return "Credentials in webhook URLs are not allowed";
  // `url.hostname` пази СКОБИТЕ при IPv6 (`"[::1]"`), а `isIP` не ги приема.
  //
  // ДОСЕГА (одит сигурност, 12.08.2026): затова всеки IPv6 литерал падаше в
  // DNS клона, `dnsLookup("[::1]")` се проваляше и отговорът беше „hostname
  // could not be resolved". Затворено — но затворено СЛУЧАЙНО и с лъжлива
  // причина: вътрешният адрес се отказваше уж защото не се резолвира, а
  // ПУБЛИЧЕН IPv6 webhook беше невъзможен да се запази изобщо. Махането на
  // скобите праща и двата случая при истинската проверка.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && ipIsPrivate(host)) return "Webhook URLs must not target private or internal addresses";
  if (!isIP(host)) {
    try {
      const addrs = await dnsLookup(host, { all: true });
      if (addrs.some(({ address }) => ipIsPrivate(address))) {
        return "Webhook URLs must not resolve to private or internal addresses";
      }
    } catch {
      return "Webhook hostname could not be resolved";
    }
  }
  return null;
}

// SSRF-safe HTTPS agent. validateWebhookUrl() проверява DNS, но axios прави
// втори, независим resolve при свързване — между двата атакуващ с контрол над
// DNS може да върне публичен IP на проверката и частен на заявката (DNS
// rebinding / TOCTOU). Този custom lookup проверява РЕАЛНО свързвания IP в
// момента на connect, затваряйки прозореца. TLS SNI/cert валидацията си остава
// по hostname.
function ssrfSafeLookup(hostname, options, callback) {
  const cb = typeof options === "function" ? options : callback;
  // Форсираме all:false: при all:true `address` е МАСИВ и ipIsPrivate(масив)
  // не хваща частния адрес (пада в IPv6 клона върху "[object Object]") →
  // байпас. Днешните Node defaults връщат единичен адрес, но нормализацията
  // прави гарда устойчив, ако бъдещ axios/agent поиска всички адреси.
  const opts = { ...(typeof options === "function" ? {} : options), all: false };
  dnsLookupCb(hostname, opts, (err, address, family) => {
    if (err) return cb(err);
    if (ipIsPrivate(address)) {
      return cb(new Error("SSRF blocked: hostname resolved to a private address"));
    }
    cb(null, address, family);
  });
}
// Изнесен: същият гард пази и свалянето на аватара за white-label бота
// (потребителски URL, свален от НАШИЯ сървър — точно SSRF повърхността).
export const ssrfSafeAgent = new https.Agent({ lookup: ssrfSafeLookup });

/**
 * Fire a webhook event to all enabled, subscribed webhooks for a server.
 * Non-blocking — returns immediately, delivery happens in background.
 */
export async function fireWebhooks(serverId, event, payload) {
  if (!VALID_EVENTS.includes(event)) return;
  try {
    // Webhook интеграциите са premium (BASE_LIMITS.webhooks = 0). Гейтваме на
    // ИЗПЪЛНЕНИЕ, не само при създаване: сървър, паднал на free (seat detach,
    // отмяна, дунинг), пазеше конфигурираните webhook-и в базата и продължаваше
    // да пуска POST-ове към чужд endpoint — и приход, и данни за тикети навън.
    // (Одит 07.08.2026)
    const tier = await getServerTier(serverId);
    if (!planHasFeature(tier.plan, "integrations.webhooks")) return;

    const hooks = await prisma.webhook.findMany({
      where: { serverId, enabled: true, events: { has: event } },
    });
    if (!hooks.length) return;

    const body = {
      event,
      serverId,
      timestamp: new Date().toISOString(),
      data: payload,
    };
    const bodyStr = JSON.stringify(body);

    // Fire in parallel, don't await — write results back to DB as they finish
    for (const hook of hooks) {
      deliverWebhook(hook, bodyStr).catch(() => {});
    }
  } catch (err) {
    console.error("[webhooks] fire failed:", err.message);
  }
}

// А2: повторен опит с нарастваща пауза (2 s → 10 s → 60 s). Един мрежов провал
// или 5xx на приемника вече не губи събитието. Опитите са В ПАМЕТТА на процеса —
// рестарт ги губи (трайна опашка/outbox е отделно решение, виж одита).
export const WEBHOOK_RETRY_DELAYS_MS = [2_000, 10_000, 60_000];
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Преходни: мрежа/таймаут (статус 0), 408, 429, 5xx. Останалото (404, 401, 410…)
// е траен отказ на приемника — повторението само го товари.
const isTransient = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

export async function deliverWebhook(hook, bodyStr, { sleep = defaultSleep, delaysMs = WEBHOOK_RETRY_DELAYS_MS } = {}) {
  // Един идентификатор за всички опити — приемникът може да дедуплицира.
  const deliveryId = crypto.randomUUID();
  // Тайната за подпис вече се пази ШИФРОВАНА при покой (одит по сигурност,
  // 08.09.2026) — същото AES-256-GCM като OAuth токените. `decryptSafe` пуска
  // непроменени заварените plaintext редове (миграция при следващ запис, не
  // с еднократен скрипт), а при сгрешен ENCRYPTION_KEY връща null, тоест
  // доставката тръгва БЕЗ подпис вместо с боклук като ключ — клиентът вижда
  // липсващ подпис и отхвърля, което е правилният провал.
  const secret = decryptSafe(hook.secret);
  // К9.1: адресът също е шифрован при покой (той Е правото за писане в канала).
  // Заварен открит ред минава непроменен. Ключова грешка → `null` → постоянен
  // провал по-долу: шифротекстът НИКОГА не се ползва като адрес (нито за DNS).
  const url = decryptSafe(hook.url);

  let lastErr = null;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await attemptDelivery(url, bodyStr, secret, deliveryId);
      // Доставено. Записът на резултата е ОТДЕЛНО: ако той падне (webhook-ът е
      // изтрит междувременно, базата мигне), това не е причина да изпратим
      // същото събитие още три пъти (червен екип, 13.11.2026).
      await prisma.webhook.update({
        where: { id: hook.id },
        data: { lastDeliveryAt: new Date(), lastStatus: res.status, failCount: 0 },
      }).catch((err) => console.warn(`[webhooks] резултатът от доставката не се записа: ${err?.code || err?.message}`));
      return;
    } catch (err) {
      lastErr = err;
      const status = err?.response?.status || 0;
      if (err?.permanent || !isTransient(status) || attempt >= delaysMs.length) break;
      await sleep(delaysMs[attempt]);
    }
  }

  // Провал СЛЕД всички опити — броячът расте веднъж на доставка.
  const status = lastErr?.response?.status || 0;
  await prisma.webhook.update({
    where: { id: hook.id },
    data: { lastDeliveryAt: new Date(), lastStatus: status, failCount: { increment: 1 } },
  }).catch(() => {});

  // Auto-disable after 10 consecutive failures
  const refreshed = await prisma.webhook.findUnique({ where: { id: hook.id }, select: { failCount: true } }).catch(() => null);
  if (refreshed?.failCount >= 10) {
    await prisma.webhook.update({ where: { id: hook.id }, data: { enabled: false } }).catch(() => {});
  }
}

async function attemptDelivery(url, bodyStr, secret, deliveryId) {
  if (!url) {
    const unreadable = new Error("blocked: webhook URL could not be decrypted");
    unreadable.permanent = true;
    throw unreadable;
  }
  const headers = {
    "Content-Type": "application/json",
    "User-Agent": "SupremeBot-Webhooks/1.0",
    "X-SupremeBot-Event": "true",
    "X-SupremeBot-Delivery": deliveryId,
  };
  if (secret) {
    // Старият подпис (само тялото) остава за вече интегрираните приемници.
    const sig = crypto.createHmac("sha256", secret).update(bodyStr).digest("hex");
    headers["X-SupremeBot-Signature"] = `sha256=${sig}`;
    // А2: новият подпис покрива и времето — приемникът отхвърля стари
    // (повторно пуснати) заявки. Подписва се `${timestamp}.${тяло}`.
    const ts = String(Math.floor(Date.now() / 1000));
    headers["X-SupremeBot-Timestamp"] = ts;
    headers["X-SupremeBot-Signature-V2"] = `sha256=${crypto.createHmac("sha256", secret).update(`${ts}.${bodyStr}`).digest("hex")}`;
  }

  // Re-validate at delivery time — DNS may have been re-pointed at an
  // internal target since the webhook was created (DNS rebinding).
  const urlError = await validateWebhookUrl(url);
  if (urlError) {
    const blocked = new Error(`blocked: ${urlError}`);
    blocked.permanent = true;
    throw blocked;
  }

  const res = await axios.post(url, bodyStr, {
    headers,
    timeout: 10000,
    maxRedirects: 0, // redirects could bounce the request to internal targets
    httpsAgent: ssrfSafeAgent, // re-checks the resolved IP at connect time (anti-rebinding)
    // Отговорът е ЧУЖД и НЕ ни трябва — ползваме само статуса. Без таван
    // враждебен (или просто счупен) приемник може да върне гигабайти и да
    // напълни паметта ни; таймаутът не помага, докато байтовете си текат.
    // 64 KiB стигат за всяко смислено потвърждение.
    maxContentLength: 64 * 1024,
    maxBodyLength: 1024 * 1024,
    // Не парсваме чуждото тяло — суров текст, който после изхвърляме.
    responseType: "text",
    // Всеки HTTP статус е „доставено“ за нашата сметка; 4xx/5xx се четат
    // по-долу. Без това axios хвърля и губим реалния статус в лога.
    validateStatus: () => true,
  });
  if (res.status >= 400) {
    const err = new Error(`webhook отговори ${res.status}`);
    err.response = { status: res.status };
    throw err;
  }
  return res;
}
