// Discord уебхуците като канал за логовете на машината (v1.21).
//
// Защо така, а не „още един generic webhook":
//  · Discord приема само `content`/`embeds` — общият JSON на панела връща 400.
//  · Адресът на уебхука Е ТАЙНАТА (който го има, пише в канала ти): приема се
//    само истински адрес на Discord, а навън излиза само маскиран (`webhookLabel`).
//  · Всичко изпратено напуска ЕС. IP адресите са лични данни → стават мрежи
//    (/24, /48); продукт с лични данни (medqr) праща само състояние.
//  · Логът е ЧУЖД текст: в името на SSH потребител атакуващият пише каквото
//    иска. `allowed_mentions.parse = []` ВИНАГИ — от съдържанието не пинга никой;
//    роля се пинга само при критично и само зададената в конфига.
//  · Лимитите идват от ОТГОВОРА (429 + заглавките), не от паметта ни — Discord
//    ги мени. Заявките към един уебхук вървят една след друга.
//  · Неприето съобщение не е изпратено (същото правило като за другите канали).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';

export const TOPICS = ['alerts', 'security', 'deploy', 'logs', 'audit', 'board', 'products'];
const FALLBACK_TO_ALERTS = new Set(['security', 'deploy', 'logs']);

// ── К1: адресът ──────────────────────────────────────────────────────────────
const HOOK_RX = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d{1,2})?\/webhooks\/(\d{17,21})\/([A-Za-z0-9_-]{40,100})$/;
// Само за одита на известията (`npm run notify`): локален приемник вместо
// discord.com. Задава го само root в средата на процеса — до него не стига
// нищо през мрежата.
const testBase = () => process.env.CSD_DISCORD_TEST_BASE || '';

export function isDiscordWebhook(url) {
  if (typeof url !== 'string') return false;
  const tb = testBase();
  if (tb && url.startsWith(`${tb}/api/webhooks/`) && /\/webhooks\/\d{17,21}\/[A-Za-z0-9_-]{40,100}$/.test(url)) return true;
  return HOOK_RX.test(url);
}
// По-широко от горното: ВСЕКИ адрес на Discord уебхук, включително /slack, /github
// и с query. За общия webhook и те са грешни — форматът му Discord връща с 400.
export function isDiscordUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return /^(?:[\w-]+\.)?discord(?:app)?\.com$/.test(u.hostname) && /^\/api\/(?:v\d+\/)?webhooks\//.test(u.pathname);
  } catch {
    return false;
  }
}
const hookId = (url) => (/\/webhooks\/(\d{17,21})\//.exec(url) || [])[1] || null;
export function webhookLabel(url) {
  const id = hookId(String(url || ''));
  return id ? `discord.com/api/webhooks/${id.slice(0, 4)}…${id.slice(-3)}/••••` : '(не е Discord уебхук)';
}

// ── К2: съдържанието ─────────────────────────────────────────────────────────
// IPv4 → /24. Октетите се проверяват (≤255), за да не стане „версия 1.2.3.4" мрежа
// само защото прилича — а и тогава мрежата не е лични данни.
// Идемпотентно: вече маскирано („…0/24") не се маскира втори път. Запис с
// префикс („1.2.3.4/32" от ufw, списъка с адреси) е адрес като всеки друг —
// оставя се само мрежа, ПО-ГРУБА или равна на нашата (/24, /16, /8).
const V4 = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/\d{1,2})?(?!\d|\.\d)/g;
// IPv6: само кандидат с „::" или с точно 7 двоеточия — иначе „06:37:12" (час) и
// MAC адресите стават мрежи. Префиксът — същото правило (≤ /48 остава).
const V6 = /(?<![\w:.])([0-9a-fA-F]{0,4}(?::[0-9a-fA-F]{0,4}){2,7})(\/\d{1,3})?(?![\w:/])/g;
const coarse = (suffix, max) => Boolean(suffix) && Number(suffix.slice(1)) <= max;
export function maskIps(text) {
  return String(text ?? '')
    .replace(V4, (m, a, b, c, d, suf) => {
      if (![a, b, c, d].every((x) => Number(x) <= 255)) return m;
      return coarse(suf, 24) ? m : `${a}.${b}.${c}.0/24`;
    })
    .replace(V6, (m, addr, suf) => {
      const colons = (addr.match(/:/g) || []).length;
      if (!addr.includes('::') && colons !== 7) return m;
      if (coarse(suf, 48)) return m;
      const head = addr.includes('::') ? addr.split('::')[0] : addr;
      const groups = head ? head.split(':').filter(Boolean).slice(0, 3) : [];
      return `${groups.join(':')}::/48`;
    });
}

export function escapeMd(s) {
  return String(s ?? '').replace(/([\\*_~|`>#[\]])/g, '\\$1');
}

// Тайните в чужд текст (изход на задача, журнал) — същите правила като
// маскирането в logmine.js, без да пипат числата и пътищата: изходът на деплоя
// трябва да остане четим. Плюс адресът на Discord уебхук и вградено име:парола.
//
// Имейлът: `postgresql@16-main.service` е ИМЕ НА УСЛУГА, не адрес. Скрито, то
// оставяше аларма „«имейл» се рестартира в цикъл" — без да се знае кое.
export const EMAIL =
  /(?<![\w.+-])(?![\w.+-]+@[\w.-]+\.(?:service|timer|socket|target|mount|path|slice|scope)(?![\w-]|\.\w))[\w.+-]+@[\w-]+\.[\w.]{2,}\b/g;
const SECRETS = [
  [/https?:\/\/[^\s/]+\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+/gi, '«уебхук»'],
  [/\b([a-z][\w+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1«скрито»@'],
  [/\bBearer\s+[\w.\-+/=]+/gi, 'Bearer «скрито»'],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key)(["']?\s*[=:]\s*)\S+/gi, '$1$2«скрито»'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/g, '«jwt»'],
  [EMAIL, '«имейл»'],
  [/\b[0-9a-f]{32,}\b/gi, '«хеш»'],
];
export function maskSecrets(text) {
  let out = String(text ?? '');
  for (const [rx, to] of SECRETS) out = out.replace(rx, to);
  return out;
}

// Чисти чужд текст за Discord: ANSI, контролни знаци (и C1), знаците за посока
// (U+202E обръща текста — „user\u202Egnp.exe") вън; тайни и IP маскирани;
// споменаванията обезвредени (нулева ширина); дължина по лимита — рязането е
// по кодови точки, иначе емоджи се цепи на самотна половина.
export function clean(s, max = 1024) {
  let v = String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  v = maskIps(maskSecrets(v))
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .replace(/<(@[!&]?|#)(\d+)>/g, '<\u200b$1$2>');
  if (v.length <= max) return v;
  let cut = Array.from(v).slice(0, Math.max(0, max - 1)).join('');
  // Емоджи са по 2 знака в UTF-16, а Discord брои в UTF-16 → режем, докато влезе.
  while (cut.length > max - 1) cut = Array.from(cut).slice(0, -1).join('');
  return cut + '…';
}

const COLOR = { critical: 0xff5c6e, warning: 0xffbf40, ok: 0x4fe3a6, info: 0x95b9a8 };
const EMO = { critical: '🔴', warning: '🟠', ok: '🟢', info: '🔵' };

// Към коя секция на панела води картата — човекът от телефона отива направо там.
const SECTION = {
  disk: 'disk', 'disk-eta': 'disk', inode: 'disk', ro: 'disk', product: 'products', slo: 'slo', 'slo-slow': 'slo',
  service: 'services', flap: 'services', oom: 'processes', psi: 'overview', backup: 'backups', ssh: 'security',
  etc: 'integrity', ports: 'ports', 'brute-force': 'fail2ban', posture: 'security', cert: 'domains', domain: 'domains',
  'domain-hold': 'domains', job: 'jobs', github: 'deploy', apt: 'updates', logmine: 'logs', redis: 'redis',
  http5xx: 'traffic', traffic: 'traffic', anomaly: 'investigate', peer: 'settings', proposal: 'approvals',
};
const prefixOf = (key) => String(key || '').split(':')[0];
export const sectionOf = (alert) => SECTION[prefixOf(alert?.key)] || 'alerts';

export function embedFor(alert, { nodeName = '', panelUrl = '', section = sectionOf(alert) } = {}) {
  const sev = alert.severity in COLOR ? alert.severity : 'info';
  const e = {
    title: clean(`${EMO[sev]} ${escapeMd(alert.title)}`, 256),
    color: COLOR[sev],
    timestamp: new Date().toISOString(),
    footer: { text: clean(`${nodeName}${alert.key ? ` · ${alert.key}` : ''}`, 200) },
  };
  const body = clean(escapeMd(alert.body || ''), 4096);
  if (body) e.description = body;
  const base = String(panelUrl || '').replace(/\/$/, '');
  if (/^https:\/\//.test(base)) e.url = `${base}/#${section}`;
  return e;
}

// ── К3: маршрутът ────────────────────────────────────────────────────────────
const SECURITY = new Set(['ssh', 'ports', 'brute-force', 'etc', 'posture', 'revoke-not-persisted', 'login', 'sudo', 'fail2ban']);
const DEPLOY = new Set(['job', 'github', 'deploy', 'apt']);
const LOGS = new Set(['logmine', 'anomaly']);
export function topicOf(alert) {
  const p = prefixOf(alert?.key);
  if (SECURITY.has(p)) return 'security';
  if (DEPLOY.has(p)) return 'deploy';
  if (LOGS.has(p)) return 'logs';
  return 'alerts';
}
const PRODUCT_KEYS = new Set(['product', 'slo', 'slo-slow']);
export function productOf(alert) {
  const [p, name] = String(alert?.key || '').split(':');
  return PRODUCT_KEYS.has(p) && name && /^[\w.-]{1,64}$/.test(name) ? name : null;
}
export function routeUrl(hooks, topic) {
  const own = hooks?.[topic];
  if (isDiscordWebhook(own)) return own;
  if (FALLBACK_TO_ALERTS.has(topic) && isDiscordWebhook(hooks?.alerts)) return hooks.alerts;
  if (topic === 'alerts' && isDiscordWebhook(hooks?.alerts)) return hooks.alerts;
  return null;
}

// ── Лимитите на едно съобщение: ≤10 карти и ≤6000 знака текст общо ───────────
const embedSize = (e) =>
  (e.title || '').length + (e.description || '').length + (e.footer?.text || '').length +
  (e.fields || []).reduce((s, f) => s + (f.name || '').length + (f.value || '').length, 0);
export function packBatches(embeds) {
  const out = [];
  let cur = [], size = 0;
  for (const e of embeds) {
    const s = embedSize(e);
    if (cur.length && (cur.length >= 10 || size + s > 6000)) { out.push(cur); cur = []; size = 0; }
    cur.push(e);
    size += s;
  }
  if (cur.length) out.push(cur);
  return out;
}

// ── К4: колко да чакаме — по думите на Discord ───────────────────────────────
const MAX_WAIT = 15000;
export function waitMs(status, headers = {}, body = {}) {
  const h = (k) => headers[k] ?? headers[k.toLowerCase()];
  if (status === 429) {
    const s = Number(body?.retry_after ?? h('retry-after'));
    return Math.min(MAX_WAIT, Number.isFinite(s) && s > 0 ? Math.ceil(s * 1000) : 1000);
  }
  if (String(h('x-ratelimit-remaining')) === '0') {
    const s = Number(h('x-ratelimit-reset-after'));
    return Math.min(MAX_WAIT, Number.isFinite(s) && s > 0 ? Math.ceil(s * 1000) : 0);
  }
  return 0;
}

export function payloadFor(embeds, { username = 'VPS', pingRole = null } = {}) {
  // Discord отказва имена с „discord"/„clyde" — изрязват се, иначе каналът мълчи.
  const name = clean(String(username).replace(/discord|clyde/gi, ''), 80) || 'VPS';
  const role = /^\d{17,21}$/.test(String(pingRole || '')) ? String(pingRole) : null;
  const p = { username: name, embeds, allowed_mentions: role ? { parse: [], roles: [role] } : { parse: [] } };
  if (role) p.content = `<@&${role}>`;
  return p;
}

// ── Готовите карти: табло, задача, одит, журнал ──────────────────────────────
function bytes(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}
export function boardEmbed(snap, { alerts, products = [], nodeName = '', ts = Date.now() } = {}) {
  const crit = (alerts || []).filter((a) => a.severity === 'critical').length;
  const warn = (alerts || []).filter((a) => a.severity === 'warning').length;
  const color = alerts == null ? COLOR.info : crit ? COLOR.critical : warn ? COLOR.warning : COLOR.ok;
  const m = snap?.mem || {};
  const memPct = typeof m.used === 'number' && m.total ? Math.round((m.used / m.total) * 100) : null;
  const ds = (snap?.disks || []).map((d) => d.usePercent).filter((x) => typeof x === 'number');
  const up = products.filter((p) => p.up).length;
  const down = products.filter((p) => !p.up).map((p) => p.name);
  return {
    title: clean(`📊 ${escapeMd(nodeName)} — сега`, 256),
    color,
    fields: [
      { name: 'CPU', value: typeof snap?.cpuPct === 'number' ? `${Math.round(snap.cpuPct)}%` : '—', inline: true },
      { name: 'Памет', value: memPct == null ? '—' : `${memPct}% · ${bytes(m.used)} / ${bytes(m.total)}`, inline: true },
      { name: 'Диск', value: ds.length ? `${Math.max(...ds)}%` : '—', inline: true },
      { name: 'Мрежа ↓', value: typeof snap?.net?.rxBps === 'number' ? `${bytes(snap.net.rxBps)}/s` : '—', inline: true },
      { name: 'Продукти', value: products.length ? clean(`${up}/${products.length} отговарят${down.length ? ` · долу: ${down.join(', ')}` : ''}`, 1024) : '—', inline: true },
      { name: 'Аларми', value: alerts == null ? 'алармите не отговориха' : crit || warn ? `${crit} критични · ${warn} внимание` : 'няма активни', inline: true },
    ],
    footer: { text: 'Обновява се всяка минута' },
    timestamp: new Date(ts || Date.now()).toISOString(),
  };
}

const secs = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000));
const dur = (s) => (s >= 60 ? `${Math.floor(s / 60)} мин ${s % 60} s` : `${s} s`);
export function jobEmbed(job) {
  const running = !job.endedAt;
  const okd = !running && job.code === 0;
  return {
    title: clean(`${running ? '▶' : okd ? '✔' : '✘'} ${escapeMd(job.title)}`, 256),
    color: running ? COLOR.info : okd ? COLOR.ok : COLOR.critical,
    fields: [
      { name: 'Продължителност', value: running ? 'тече…' : dur(secs(job.startedAt, job.endedAt)), inline: true },
      { name: 'Изход', value: running ? '—' : String(job.code), inline: true },
    ],
    timestamp: new Date(job.startedAt || Date.now()).toISOString(),
  };
}

// Одитът: САМО полета от затворен списък. `cmd` (командата на еднократната
// задача) и `prev` (хешът на веригата) не излизат никога.
const AUDIT_FIELDS = ['unit', 'name', 'product', 'projects', 'container', 'stack', 'path', 'domain', 'port', 'title', 'code', 'ref', 'origin', 'ip'];
export function auditLine(e) {
  const t = String(e.ts || '').slice(11, 19) || '--:--:--';
  const bits = AUDIT_FIELDS.filter((k) => e[k] !== undefined && e[k] !== null && e[k] !== '').map((k) => escapeMd(clean(String(e[k]), 80)));
  return clean(`\`${t}\` **${escapeMd(e.user || 'система')}** · ${escapeMd(e.action || '?')}${bits.length ? ` · ${bits.join(' · ')}` : ''}`, 300);
}
// По БЮДЖЕТ, не по брой: 40 реда × 300 знака не влизат в 4096, а рязането
// накрая гълташе опашката „и още N" — и дописаният ред за пълния пакет правеше
// описанието >4096 → 400 → губеше се целият пакет, точно при наводнение.
const AUDIT_LINES = 40;
const AUDIT_BUDGET = 4096;
const auditTail = (rest, dropped) =>
  [rest > 0 ? `… и още ${rest}` : '', dropped > 0 ? `… и още ${dropped} (пакетът беше пълен)` : ''].filter(Boolean).join('\n');
export function auditEmbed(entries, { nodeName = '', dropped = 0 } = {}) {
  const lines = [];
  let size = 0;
  for (const e of entries.slice(0, AUDIT_LINES)) {
    const l = auditLine(e);
    const tail = auditTail(entries.length - lines.length - 1, dropped);
    if (size + (lines.length ? 1 : 0) + l.length + (tail ? tail.length + 1 : 0) > AUDIT_BUDGET) break;
    lines.push(l);
    size += (lines.length > 1 ? 1 : 0) + l.length;
  }
  const tail = auditTail(entries.length - lines.length, dropped);
  const description = [lines.join('\n'), tail].filter(Boolean).join('\n');
  return { title: clean(`🧾 Одит · ${escapeMd(nodeName)}`, 256), color: COLOR.info, description, timestamp: new Date().toISOString() };
}
// Разделя записите на пакети, всеки от които влиза ЦЯЛ в една карта (място за
// опашката е запазено) — така при нормален поток нищо не се реже.
export function auditChunks(entries) {
  const out = [];
  let cur = [], size = 0;
  for (const e of entries) {
    const n = auditLine(e).length + 1;
    if (cur.length && (cur.length >= AUDIT_LINES || size + n > AUDIT_BUDGET - 80)) { out.push(cur); cur = []; size = 0; }
    cur.push(e);
    size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function logDigestEmbed(groups, { nodeName = '' } = {}) {
  const top = [...groups].sort((a, b) => b.count - a.count).slice(0, 10);
  const lines = top.map((g) => `**${escapeMd(clean(g.unit, 80))}** ×${g.count}\n\`${clean(g.pattern, 300).replace(/`/g, "'")}\``);
  const rest = groups.length - top.length;
  return {
    title: clean(`🧾 Журналът за последния час · ${escapeMd(nodeName)}`, 256),
    color: top.some((g) => g.priority <= 3) ? COLOR.warning : COLOR.info,
    description: clean(lines.join('\n') + (rest > 0 ? `\n… и още ${rest} групи` : ''), 4096) || 'Нищо за отбелязване.',
    timestamp: new Date().toISOString(),
  };
}

// fail2ban за часа: прираст на баните по затвор + блокирани в момента. Адресите
// не излизат — броят казва достатъчно, а IP-то е лични данни.
export function f2bEmbed(status, prev = {}, { nodeName = '' } = {}) {
  if (!status?.available) return null;
  const rows = status.jails.map((j) => ({ name: j.name, delta: Math.max(0, (j.totalBanned || 0) - (prev[j.name] ?? j.totalBanned ?? 0)), now: j.currentlyBanned || 0 }));
  const moved = rows.filter((r) => r.delta > 0);
  if (!moved.length) return null;
  return {
    title: clean(`🛡 fail2ban за последния час · ${escapeMd(nodeName)}`, 256),
    color: COLOR.info,
    description: clean(moved.map((r) => `**${escapeMd(r.name)}** +${r.delta} бана · блокирани сега: ${r.now}`).join('\n'), 4096),
    timestamp: new Date().toISOString(),
  };
}

// ── Транспорт: node:https, без зависимости. Адресът НИКОГА не влиза в грешка ──
function httpTransport(method, url, { json, file } = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { resolve({ status: 0, headers: {}, body: null, error: 'невалиден адрес' }); return; }
    let body, type;
    if (file) {
      const b = `----csd${crypto.randomBytes(8).toString('hex')}`;
      body = Buffer.concat([
        Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="payload_json"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(json)}\r\n`),
        Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="files[0]"; filename="${file.name.replace(/[^\w.-]/g, '_')}"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n`),
        Buffer.from(file.content, 'utf8'),
        Buffer.from(`\r\n--${b}--\r\n`),
      ]);
      type = `multipart/form-data; boundary=${b}`;
    } else {
      body = Buffer.from(JSON.stringify(json ?? {}), 'utf8');
      type = 'application/json';
    }
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(u, {
      method, timeout: 10000, headers: { 'content-type': type, 'content-length': body.length, 'user-agent': 'vps-dashboard' },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { /* не е JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Discord не отговори за 10 s')));
    req.on('error', (err) => resolve({ status: 0, headers: {}, body: null, error: String(err.message).replace(/https?:\/\/\S+/g, '(адрес)') }));
    req.end(body);
  });
}

const SEV_RANK = { ok: 1, info: 1, warning: 2, critical: 3 };
function passes(alert, min) {
  if (alert.force) return true;
  const m = SEV_RANK[String(min || '').toLowerCase()];
  if (!m) return true;
  return Math.max(SEV_RANK[alert.severity] || 1, SEV_RANK[alert.wasSeverity] || 1) >= m;
}

const withQuery = (url, q) => `${url}${url.includes('?') ? '&' : '?'}${q}`;
// Edit Webhook Message не приема username/avatar_url/thread_name.
const forEdit = ({ username: _u, avatar_url: _a, thread_name: _t, ...rest }) => rest;
// Продуктите с лични данни (К10) — по подразбиране medqr.
const privateOf = (d) => (Array.isArray(d?.privateProducts) ? d.privateProducts : ['medqr']).map((x) => String(x).toLowerCase());
const mentions = (text, names) => names.some((n) => new RegExp(`(^|[^a-z0-9])${n.replace(/[^a-z0-9-]/g, '')}([^a-z0-9]|$)`, 'i').test(text));
// Опашка на уебхук: таван на чакащите. Ниските (табло, одит, обобщения) се
// отказват първи — иначе траен 429 трупа заявки в паметта, а алармите чакат зад тях.
const QUEUE_MAX = 20;
const QUEUE_MAX_LOW = 4;
// Колко съобщения праща един флъш на одита: 2 на 10 s = 12/мин — под ~30/мин на канал.
const AUDIT_MSGS_PER_FLUSH = 2;

export class Discord {
  constructor(getCfg, stateDir, { transport = httpTransport, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.getCfg = getCfg;
    this.file = path.join(stateDir, 'discord.json');
    this.transport = transport;
    this.sleep = sleep;
    this.chains = new Map();
    this.jobMsgs = new Map();
    this.auditBuf = [];
    this.auditDropped = 0;
    this.auditTimer = null;
    this.state = this.load();
    this.health = {}; // по id на уебхук — мъртвият канал не се крие зад живия
    this.creating = new Map(); // ключ → промис: едно създаване на нишка/табло наведнъж
    this.pending = new Map(); // уебхук → чакащи заявки
    this.blocked = new Map(); // уебхук → до кога Discord е казал „спри" (над тавана ни)
    this.boardBusy = false;
    this.auditBusy = false;
  }

  // Здравето по тема: всяка показва СВОЯ уебхук.
  healthByTopic() {
    const d = this.hooks() || {};
    const out = {};
    for (const t of TOPICS) {
      if (!isDiscordWebhook(d[t])) continue;
      out[t] = this.health[hookId(d[t])] || { ok: null, ts: 0, error: null };
    }
    return out;
  }
  // Едно създаване на ключ: две едновременни събития за нов продукт иначе правеха
  // две нишки (опашката подрежда заявките, не решенията).
  once(key, fn) {
    const cur = this.creating.get(key);
    if (cur) return cur;
    const p = Promise.resolve().then(fn).finally(() => this.creating.delete(key));
    this.creating.set(key, p);
    return p;
  }

  load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { board: s.board || {}, threads: s.threads || {} };
    } catch {
      return { board: {}, threads: {} };
    }
  }
  save() {
    const tmp = `${this.file}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch { /* best-effort: при загуба таблото просто започва ново съобщение */ }
  }
  hooks() {
    return this.getCfg()?.notify?.discord || null;
  }
  username() {
    return `VPS · ${this.getCfg()?.nodeName || 'възел'}`;
  }

  // Една опашка на уебхук: следващата заявка тръгва, когато предишната е готова
  // (и е изчакала, ако Discord е казал Remaining=0).
  req(method, url, { low = false, ...opts } = {}) {
    const base = url.split('?')[0].split('/messages/')[0];
    const n = this.pending.get(base) || 0;
    if (n >= (low ? QUEUE_MAX_LOW : QUEUE_MAX)) {
      return Promise.resolve({ ok: false, status: 0, body: null, error: 'опашката към Discord е пълна — съобщението е пропуснато' });
    }
    this.pending.set(base, n + 1);
    const prev = this.chains.get(base) || Promise.resolve();
    const run = prev.then(() => this.attempt(method, url, opts, base)).finally(() => {
      const left = (this.pending.get(base) || 1) - 1;
      if (left > 0) this.pending.set(base, left); else this.pending.delete(base);
    });
    this.chains.set(base, run.catch(() => {}));
    return run;
  }
  async attempt(method, url, opts, base = url) {
    let r;
    const until = Math.max(this.blocked.get(base) || 0, this.blocked.get('*') || 0);
    if (until > Date.now()) {
      // Discord е казал „спри" за по-дълго, отколкото чакаме: всеки ранен опит е
      // поредният 429, а те се броят към лимита на невалидните заявки (бан на IP).
      r = { status: 429, headers: {}, body: null, error: `Discord поиска пауза още ${Math.ceil((until - Date.now()) / 1000)} s` };
    } else {
      for (let i = 0; i < 3; i++) {
        try {
          r = await this.transport(method, url, opts);
        } catch (e) {
          r = { status: 0, headers: {}, body: null, error: String(e.message).replace(/https?:\/\/\S+/g, '(адрес)') };
        }
        const w = waitMs(r.status, r.headers || {}, r.body || {});
        if (r.status === 429) {
          const asked = Number(r.body?.retry_after ?? (r.headers || {})['retry-after']);
          const askedMs = Number.isFinite(asked) && asked > 0 ? Math.ceil(asked * 1000) : 1000;
          if (askedMs > MAX_WAIT || i === 2) {
            this.blocked.set(r.body?.global ? '*' : base, Date.now() + askedMs);
            break;
          }
          await this.sleep(w);
          continue;
        }
        if (w > 0) await this.sleep(w); // Remaining=0: следващата заявка ще чака
        break;
      }
    }
    const ok = r.status >= 200 && r.status < 300;
    const out = { ok, status: r.status, body: r.body };
    if (!ok) out.error = r.error || `HTTP ${r.status}${r.body?.message ? ` · ${String(r.body.message).slice(0, 120)}` : ''}`;
    const id = hookId(url);
    if (id) this.health[id] = { ok, ts: Date.now(), error: ok ? null : out.error };
    return out;
  }

  // К3/К5/К9: известие → тема (+ нишката на продукта във форума).
  // `ownOnly`: само собствен канал на темата (събития с тежест info — в
  // алармите биха били шум; там пинг няма и без това).
  async notify(alert, { ownOnly = false } = {}) {
    const d = this.hooks();
    if (!d) return null;
    const cfg = this.getCfg();
    const topic = topicOf(alert);
    const url = ownOnly ? (isDiscordWebhook(d[topic]) ? d[topic] : null) : routeUrl(d, topic);
    const product = productOf(alert);
    const forum = product ? routeUrl(d, 'products') : null;
    if (!url && !forum) return null;
    if (!passes(alert, d.minSeverity)) return { channel: 'discord', ok: true, skipped: 'под прага' };
    const ctx = { nodeName: cfg.nodeName, panelUrl: cfg.publicUrl || cfg.panelUrl };
    // К10 за ВСИЧКИ теми: събитие за продукт с лични данни (аларма, ред от
    // журнала на medqr) носи само заглавие и състояние — тялото е чужд текст.
    const safe = mentions(`${alert.key || ''} ${alert.title || ''}`, privateOf(d)) ? { ...alert, body: '' } : alert;
    let res = null;
    if (url) {
      const ping = alert.severity === 'critical' ? d.pingRole : null;
      res = await this.req('POST', url, { json: payloadFor([embedFor(safe, ctx)], { username: this.username(), pingRole: ping }) });
    }
    let fr = null;
    if (forum) fr = await this.forum(forum, product, safe, ctx).catch((e) => ({ ok: false, error: e.message }));
    const r = res || fr;
    return { channel: 'discord', ok: Boolean(r?.ok), ...(r?.ok ? {} : { error: r?.error || 'неизвестна грешка' }) };
  }

  async forum(url, product, alert, ctx) {
    const d = this.hooks() || {};
    const id = hookId(url);
    const threads = (this.state.threads[id] ||= {});
    const priv = privateOf(d).includes(product.toLowerCase());
    const embed = embedFor(priv ? { ...alert, body: '' } : alert, { ...ctx, section: 'products' });
    const payload = payloadFor([embed], { username: this.username() });
    const key = `thread:${id}:${product}`;
    // Събитие, дошло докато нишката се ражда, чака раждането и отива в нея.
    await this.creating.get(key)?.catch(() => {});
    if (threads[product]) {
      const r = await this.req('POST', withQuery(url, `thread_id=${threads[product]}`), { json: payload });
      // Само изтрита нишка („Unknown Channel") прави нова. 400 от тялото НЕ е повод
      // да изоставим нишката с цялата ѝ история (архивирана се разархивира сама).
      if (r.ok || !(r.status === 404 || r.body?.code === 10003)) return r;
      delete threads[product];
      this.save();
    }
    return this.once(key, async () => {
      if (threads[product]) return this.req('POST', withQuery(url, `thread_id=${threads[product]}`), { json: payload });
      const body = { ...payload, thread_name: clean(product, 100) };
      // Форум със задължителен таг (REQUIRE_TAG) иначе отказва всяка нова нишка.
      if (/^\d{17,21}$/.test(String(d.productsTag || ''))) body.applied_tags = [String(d.productsTag)];
      const r = await this.req('POST', withQuery(url, 'wait=true'), { json: body });
      if (r.ok && r.body?.channel_id) { threads[product] = String(r.body.channel_id); this.save(); }
      return r;
    });
  }

  // К6: таблото — едно съобщение, което се редактира.
  // Бавен първи POST иначе пускаше втори POST на следващия тик → сираче-съобщение,
  // което никой не обновява. Затова: тикът не тръгва, докато предишният е жив.
  async board(snap, { alerts, products }) {
    const d = this.hooks();
    const url = routeUrl(d, 'board');
    if (!url) return null;
    if (this.boardBusy) return { ok: true, skipped: 'предишното обновяване още тече' };
    this.boardBusy = true;
    try {
      const id = hookId(url);
      const payload = payloadFor([boardEmbed(snap, { alerts, products, nodeName: this.getCfg()?.nodeName })], { username: this.username() });
      const msg = this.state.board[id];
      if (msg) {
        const r = await this.req('PATCH', `${url}/messages/${msg}`, { json: forEdit(payload), low: true });
        if (r.ok || r.status !== 404) return r;
        delete this.state.board[id];
      }
      const r = await this.req('POST', withQuery(url, 'wait=true'), { json: payload, low: true });
      if (r.ok && r.body?.id) { this.state.board[id] = String(r.body.id); this.save(); }
      return r;
    } finally {
      this.boardBusy = false;
    }
  }

  // К7: системните задачи — старт, после редакция на същото съобщение.
  // Пази се ПРОМИСЪТ на старта, не id-то: бърза задача свършва, преди POST-ът да
  // е отговорил, и краят иначе пращаше второ съобщение, а първото оставаше
  // „▶ тече…" завинаги (и id-то — в паметта завинаги).
  jobStarted(job) {
    if (!job?.exclusive) return Promise.resolve(null);
    const url = routeUrl(this.hooks(), 'deploy');
    if (!url) return Promise.resolve(null);
    const p = this.req('POST', withQuery(url, 'wait=true'), { json: payloadFor([jobEmbed(job)], { username: this.username() }) })
      .then((r) => (r.ok && r.body?.id ? String(r.body.id) : null), () => null);
    this.jobMsgs.set(job.id, p);
    return p;
  }
  async jobEnded(job) {
    if (!job?.exclusive) return null;
    const pending = this.jobMsgs.get(job.id);
    this.jobMsgs.delete(job.id);
    const url = routeUrl(this.hooks(), 'deploy');
    if (!url) return null;
    const embed = jobEmbed(job);
    let file = null;
    if (job.code !== 0) {
      if (job.exclusive === 'backup') {
        // Изходът на бекъп/възстановяване носи редове от базата (psql DETAIL/CONTEXT
        // с цели записи) и имена на качени файлове — той не напуска машината.
        embed.description = 'Изходът е в панела → „Задачи“ (бекъпът не изнася изхода си).';
      } else {
        file = { name: 'output.txt', content: clean(String(job.output || '').slice(-8000), 8000) };
      }
    }
    const json = payloadFor([embed], { username: this.username() });
    if (file) json.attachments = [{ id: 0, filename: file.name }];
    const msg = await pending;
    if (msg) {
      const r = await this.req('PATCH', `${url}/messages/${msg}`, { json: forEdit(json), file });
      if (r.ok || r.status !== 404) return r;
    }
    return this.req('POST', url, { json, file });
  }

  // К8: одитът — буфер и пакет на всеки 10 s.
  auditEntry(entry) {
    if (!routeUrl(this.hooks(), 'audit')) return;
    if (this.auditBuf.length >= 400) { this.auditDropped++; return; }
    this.auditBuf.push(entry);
    if (!this.auditTimer) {
      this.auditTimer = setTimeout(() => { this.auditTimer = null; this.flushAudit().catch(() => {}); }, 10000);
      this.auditTimer.unref?.();
    }
  }
  // Неприето не е изпратено: провалът връща редовете в опашката (с тавана ѝ).
  // Един флъш праща най-много AUDIT_MSGS_PER_FLUSH съобщения, останалото чака
  // следващия — наводнение от записи не става наводнение от заявки (429).
  async flushAudit() {
    if (this.auditTimer) { clearTimeout(this.auditTimer); this.auditTimer = null; }
    const url = routeUrl(this.hooks(), 'audit');
    if (!url) { this.auditBuf.length = 0; this.auditDropped = 0; return null; }
    if (this.auditBusy || !this.auditBuf.length) return null;
    this.auditBusy = true;
    let ok = true, last = null;
    try {
      const node = this.getCfg()?.nodeName;
      const chunks = auditChunks(this.auditBuf);
      const batches = [];
      let ci = 0;
      while (ci < chunks.length && batches.length < AUDIT_MSGS_PER_FLUSH) {
        const embeds = [];
        let size = 0;
        while (ci < chunks.length && embeds.length < 10) {
          const lastChunk = ci === chunks.length - 1;
          const e = auditEmbed(chunks[ci], { nodeName: node, dropped: lastChunk ? this.auditDropped : 0 });
          const s = (e.title || '').length + e.description.length;
          if (embeds.length && size + s > 6000) break;
          embeds.push({ e, n: chunks[ci].length, lastChunk });
          size += s;
          ci++;
        }
        batches.push(embeds);
      }
      for (const b of batches) {
        last = await this.req('POST', url, { json: payloadFor(b.map((x) => x.e), { username: this.username() }), low: true });
        if (!last.ok) { ok = false; break; }
        this.auditBuf.splice(0, b.reduce((s, x) => s + x.n, 0));
        if (b.some((x) => x.lastChunk)) this.auditDropped = 0;
      }
    } finally {
      this.auditBusy = false;
    }
    if (this.auditBuf.length && !this.auditTimer) {
      this.auditTimer = setTimeout(() => { this.auditTimer = null; this.flushAudit().catch(() => {}); }, 10000);
      this.auditTimer.unref?.();
    }
    return { ok, status: last?.status, ...(ok ? {} : { error: last?.error }) };
  }

  // Обобщенията са само за СОБСТВЕН канал — в алармите биха били шум.
  async f2bHourly(status) {
    const d = this.hooks();
    const url = isDiscordWebhook(d?.security) ? d.security : null;
    const prev = this.f2bPrev;
    this.f2bPrev = Object.fromEntries((status?.jails || []).map((j) => [j.name, j.totalBanned || 0]));
    if (!url || !prev) return null; // първият час само зарежда котвата
    const e = f2bEmbed(status, prev, { nodeName: this.getCfg()?.nodeName });
    return e ? this.req('POST', url, { json: payloadFor([e], { username: this.username() }), low: true }) : null;
  }

  // Журналът на продукт с лични данни не излиза — дори маскиран, шаблонът носи
  // свободен текст от приложението (име в съобщение за грешка).
  async logDigest(groups) {
    const d = this.hooks();
    const url = isDiscordWebhook(d?.logs) ? d.logs : null;
    const priv = privateOf(d);
    const safe = (groups || []).filter((g) => !mentions(String(g.unit || ''), priv));
    if (!url || !safe.length) return null;
    return this.req('POST', url, { json: payloadFor([logDigestEmbed(safe, { nodeName: this.getCfg()?.nodeName })], { username: this.username() }), low: true });
  }

  // Бутонът „Тествай" — по едно съобщение във всяка настроена тема.
  async test() {
    const d = this.hooks() || {};
    const out = {};
    for (const t of TOPICS) {
      if (!isDiscordWebhook(d[t])) continue;
      const r = await this.req('POST', d[t], {
        json: payloadFor([{ title: `🧪 Проба · ${t}`, description: 'Каналът работи.', color: COLOR.ok, timestamp: new Date().toISOString() }], { username: this.username() }),
      });
      out[t] = r.ok ? 'ok' : r.error;
    }
    return out;
  }
}
