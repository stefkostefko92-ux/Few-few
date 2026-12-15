// Discord уебхуците като канал за логовете на машината (v1.21).
//
// Спецификация — критерии за приемане. Ядро: адресът на уебхука е ТАЙНА, а
// всичко изпратено напуска ЕС (Discord е американска услуга) — IP адресите са
// лични данни. Затова първо тестовете, после кодът.
//  К1. Адрес: само https://(ptb.|canary.)discord(app).com/api[/vN]/webhooks/<id>/<жетон>.
//      http, чужд домейн, query, нов ред → отказ. Навън (интерфейс, грешки,
//      одит) — само маскиран, жетонът никога.
//  К2. Съдържание: IPv4 → /24, IPv6 → /48; @everyone/@here и <@…> не пингват
//      (allowed_mentions.parse = [] ВИНАГИ; роля — само при критично и само
//      зададената); markdown в заглавията е екраниран; контролните знаци ги
//      няма; лимитите на Discord се спазват (заглавие 256, описание 4096,
//      ≤10 карти и ≤6000 знака в съобщение).
//  К3. Маршрут по тема: security/deploy/logs без собствен адрес → alerts;
//      audit/board/products — САМО собствен адрес, никога в alerts (шум).
//  К4. Лимити: 429 → чака retry_after и опитва пак (до 3 пъти, чакане ≤ 15 s);
//      Remaining=0 → чака reset-after преди следващата; заявките към един
//      уебхук вървят една след друга.
//  К5. Честна доставка: отказът е ok:false; жетонът не излиза в грешката.
//  К6. Табло: POST ?wait=true → id; после PATCH същото; 404 → ново; id-то е на диска.
//  К7. Задачи: системна (exclusive) → съобщение при старт, редакция при край;
//      провал → прикачен .txt с маскираната опашка; без exclusive (терминал,
//      еднократна команда) → нищо.
//  К8. Одит: на пакети; ред без стойности, IP маскиран; „и още N" при препълване.
//  К9. Форум: първото събитие на продукт създава нишка, следващите отиват в нея.
//  К10. Продукт с лични данни (по подразбиране medqr) → в нишката само
//      заглавие и състояние, без тяло.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isDiscordWebhook, webhookLabel, maskIps, clean, escapeMd, embedFor, topicOf, productOf, routeUrl,
  packBatches, waitMs, payloadFor, boardEmbed, jobEmbed, auditLine, auditEmbed, logDigestEmbed, Discord,
} from '../src/discord.js';
import { attachDiscord, notify as notifyAll, configuredChannels } from '../src/notify.js';

const ID = '112233445566778899';
const TOK = 'aB3_dE-fGh1jKlMnOpQrStUvWxYz0123456789AbCdEfGhIjKlMnOpQrStUvWxYz01';
const URL1 = `https://discord.com/api/webhooks/${ID}/${TOK}`;

test('К1: приема се само истински адрес на Discord уебхук', () => {
  for (const ok of [URL1, `https://discordapp.com/api/webhooks/${ID}/${TOK}`, `https://ptb.discord.com/api/v10/webhooks/${ID}/${TOK}`, `https://canary.discord.com/api/webhooks/${ID}/${TOK}`]) {
    assert.equal(isDiscordWebhook(ok), true, ok);
  }
  for (const bad of [
    `http://discord.com/api/webhooks/${ID}/${TOK}`,
    `https://discord.com.evil.example/api/webhooks/${ID}/${TOK}`,
    `https://evil.example/api/webhooks/${ID}/${TOK}`,
    `https://discord.com/api/webhooks/${ID}/${TOK}?thread_id=1`,
    `https://discord.com/api/webhooks/${ID}/${TOK}/slack`,
    `https://discord.com/api/webhooks/${ID}/${TOK}\n`,
    `https://discord.com/api/webhooks/abc/${TOK}`,
    `https://user:pw@discord.com/api/webhooks/${ID}/${TOK}`,
    '', null, 42,
  ]) {
    assert.equal(isDiscordWebhook(bad), false, String(bad));
  }
  const label = webhookLabel(URL1);
  assert.ok(!label.includes(TOK) && !label.includes(TOK.slice(0, 12)), 'жетонът се вижда в етикета');
  assert.match(label, /webhooks\/1122…899/);
});

test('К2: IP адресите стават мрежи; часовете, версиите и портовете остават', () => {
  assert.equal(maskIps('вход от 203.0.113.45 порт 22'), 'вход от 203.0.113.0/24 порт 22');
  assert.equal(maskIps('2001:db8:85a3:8d3:1319:8a2e:370:7348 и 2001:db8::1'), '2001:db8:85a3::/48 и 2001:db8::/48');
  assert.equal(maskIps('в 06:37:12, nginx 1.24.0, :443'), 'в 06:37:12, nginx 1.24.0, :443', 'час, версия и порт не са адреси');
  assert.equal(maskIps('10.0.0.1:8080'), '10.0.0.0/24:8080');
  assert.equal(maskIps(maskIps('203.0.113.45 и 2001:db8::1')), '203.0.113.0/24 и 2001:db8::/48', 'двойното маскиране не бива да трупа „/24/24"');
});

test('К2: съдържанието не пинга, не носи контролни знаци и спазва лимитите', () => {
  const c = clean('@everyone @here <@123> <@&456> <#789> \u0007бип\u001b[31m', 500);
  assert.ok(!/@everyone|@here/.test(c.replace(/\u200b/g, 'X')), 'пинг остана');
  assert.ok(!/<@&?\d|<#\d/.test(c), 'споменаване остана');
  // eslint-disable-next-line no-control-regex
  assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(c), 'контролен знак остана');
  assert.equal(clean('а'.repeat(5000), 100).length, 100);
  assert.equal(escapeMd('**удебелено** _наклонено_ `код` ~~зачерт~~ ||спойлер|| > цитат # заглавие [връзка](x)'),
    '\\*\\*удебелено\\*\\* \\_наклонено\\_ \\`код\\` \\~\\~зачерт\\~\\~ \\|\\|спойлер\\|\\| \\> цитат \\# заглавие \\[връзка\\](x)');
  const e = embedFor({ severity: 'critical', title: 'т'.repeat(400), body: 'о'.repeat(9000) + ' 198.51.100.7', key: 'disk:/' }, { nodeName: 'vps', panelUrl: 'https://vps.example', section: 'disk' });
  assert.ok(e.title.length <= 256 && e.description.length <= 4096);
  assert.ok(!e.description.includes('198.51.100.7'));
  assert.equal(e.color, 0xff5c6e);
  assert.equal(e.url, 'https://vps.example/#disk');
  const p = payloadFor([e], { username: 'VPS · vps' });
  assert.deepEqual(p.allowed_mentions, { parse: [] }, 'без роля — никакви споменавания');
  assert.equal(p.content, undefined);
  const crit = payloadFor([e], { username: 'x', pingRole: '998877665544332211' });
  assert.deepEqual(crit.allowed_mentions, { parse: [], roles: ['998877665544332211'] });
  assert.equal(crit.content, '<@&998877665544332211>');
  assert.equal(payloadFor([e], { username: 'x', pingRole: '<@&1> @everyone' }).content, undefined, 'ролята е само цифри');
});

test('К2: пакетите — ≤10 карти и ≤6000 знака в съобщение', () => {
  const big = Array.from({ length: 23 }, (_, i) => ({ title: `#${i}`, description: 'x'.repeat(1500) }));
  const batches = packBatches(big);
  assert.equal(batches.flat().length, 23, 'нищо не се губи');
  for (const b of batches) {
    assert.ok(b.length <= 10);
    const size = b.reduce((s, e) => s + (e.title || '').length + (e.description || '').length + (e.footer?.text || '').length, 0);
    assert.ok(size <= 6000, `пакет от ${size} знака`);
  }
});

test('К3: темата е по ключа; шумните теми не падат в алармите', () => {
  assert.equal(topicOf({ key: 'ssh:login:ab:1' }), 'security');
  assert.equal(topicOf({ key: 'ports:new:443/tcp' }), 'security');
  assert.equal(topicOf({ key: 'brute-force' }), 'security');
  assert.equal(topicOf({ key: 'etc:baseline' }), 'security');
  assert.equal(topicOf({ key: 'job:abc' }), 'deploy');
  assert.equal(topicOf({ key: 'github:push' }), 'deploy');
  assert.equal(topicOf({ key: 'logmine:new' }), 'logs');
  assert.equal(topicOf({ key: 'anomaly:cpu' }), 'logs');
  assert.equal(topicOf({ key: 'disk:/' }), 'alerts');
  assert.equal(topicOf({ key: 'product:linketto' }), 'alerts');
  assert.equal(productOf({ key: 'product:linketto' }), 'linketto');
  assert.equal(productOf({ key: 'slo-slow:piuma' }), 'piuma');
  assert.equal(productOf({ key: 'disk:/' }), null);
  const hooks = { alerts: URL1 };
  assert.equal(routeUrl(hooks, 'security'), URL1, 'сигурността пада в алармите');
  assert.equal(routeUrl(hooks, 'logs'), URL1);
  assert.equal(routeUrl(hooks, 'audit'), null, 'одитът никога не залива алармите');
  assert.equal(routeUrl(hooks, 'board'), null);
  assert.equal(routeUrl(hooks, 'products'), null);
  assert.equal(routeUrl({ alerts: 'https://evil.example/x' }, 'alerts'), null, 'невалиден адрес не се ползва');
});

test('К4: чакането идва от отговора на Discord', () => {
  assert.equal(waitMs(429, {}, { retry_after: 1.25 }), 1250);
  assert.equal(waitMs(429, { 'retry-after': '2' }, {}), 2000);
  assert.equal(waitMs(200, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '0.4' }, {}), 400);
  assert.equal(waitMs(200, { 'x-ratelimit-remaining': '3', 'x-ratelimit-reset-after': '0.4' }, {}), 0);
  assert.equal(waitMs(429, {}, { retry_after: 9999 }), 15000, 'таван на чакането');
});

test('К5: одит, табло, задача, лог — без жетони, без цели IP-та', () => {
  const line = auditLine({ ts: '2026-11-28T10:12:03.000Z', action: 'service.restart', user: 'admin', unit: 'nginx.service', ip: '203.0.113.9', prev: 'abc' });
  assert.match(line, /admin/);
  assert.match(line, /service\.restart/);
  assert.match(line, /nginx\.service/);
  assert.ok(!line.includes('203.0.113.9') && !line.includes('abc'), 'цял IP или хеш на веригата');
  assert.ok(!line.includes('/24/24'), 'маскирано два пъти');
  const many = Array.from({ length: 80 }, (_, i) => ({ ts: '2026-11-28T10:00:00Z', action: `a.${i}`, user: 'admin' }));
  const ae = auditEmbed(many, { nodeName: 'vps' });
  assert.ok(ae.description.length <= 4096);
  assert.match(ae.description, /и още \d+/);
  const be = boardEmbed({ cpuPct: 37, mem: { used: 4 * 2 ** 30, total: 16 * 2 ** 30 }, disks: [{ mount: '/', usePercent: 63 }], net: { rxBps: 2048 } }, { alerts: [{ severity: 'critical', title: 'X' }], products: [{ name: 'a', up: true }, { name: 'b', up: false }], nodeName: 'vps', ts: 0 });
  assert.equal(be.color, 0xff5c6e);
  assert.ok(be.fields.some((f) => /4\.0 GB/.test(f.value)), 'паметта в байтове');
  assert.ok(be.fields.some((f) => /1\/2/.test(f.value)), 'продуктите');
  const nul = boardEmbed({ cpuPct: null, mem: {}, disks: [], net: {} }, { alerts: null, products: [], nodeName: 'vps', ts: 0 });
  assert.ok(nul.fields.every((f) => !/^0%$/.test(f.value)), '„не знам" стана 0%');
  const je = jobEmbed({ title: 'Деплой (linketto)', startedAt: '2026-11-28T10:00:00Z', endedAt: '2026-11-28T10:00:41Z', code: 0 });
  assert.match(je.title, /✔/);
  assert.match(je.fields.find((f) => /Продължителност/.test(f.name)).value, /41 s/);
  assert.match(jobEmbed({ title: 'Деплой', startedAt: '2026-11-28T10:00:00Z', endedAt: null, code: null }).title, /▶/);
  const le = logDigestEmbed([{ unit: 'nginx.service', pattern: 'connect() failed <ip>', count: 12, priority: 3 }, { unit: 'x', pattern: '@everyone 203.0.113.1', count: 1, priority: 3 }], { nodeName: 'vps' });
  assert.match(le.description, /nginx\.service/);
  assert.ok(!le.description.includes('203.0.113.1') && !/@everyone/.test(le.description), 'пинг или цял IP в журнала');
});

// ── Изпращачът: фалшив транспорт, истинска логика ─────────────────────────────
function fakeTransport(script = []) {
  const calls = [];
  const fn = async (method, url, { json, file } = {}) => {
    calls.push({ method, url, json, file, at: Date.now() });
    const next = script.shift() || { status: 200, headers: {}, body: { id: String(1000 + calls.length), channel_id: String(5000 + calls.length) } };
    return typeof next === 'function' ? next(method, url, json) : next;
  };
  fn.calls = calls;
  return fn;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csd-discord-'));
const cfgWith = (hooks, extra = {}) => ({ nodeName: 'vps', panelUrl: 'https://vps.example', notify: { discord: { ...hooks, ...extra } } });

test('К4/К5: 429 → чака и опитва пак; провалът е ok:false без жетона', async () => {
  const tr = fakeTransport([{ status: 429, headers: {}, body: { retry_after: 0.05 } }, { status: 204, headers: {}, body: null }]);
  const d = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  const r = await d.notify({ key: 'disk:/', severity: 'warning', title: 'Диск', body: 'x' });
  assert.equal(r.ok, true);
  assert.equal(tr.calls.length, 2, 'опита пак след 429');
  const tr2 = fakeTransport([{ status: 401, headers: {}, body: { message: 'Invalid Webhook Token' } }]);
  const d2 = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr2, sleep: async () => {} });
  const r2 = await d2.notify({ key: 'disk:/', severity: 'warning', title: 'Диск', body: 'x' });
  assert.equal(r2.ok, false);
  assert.ok(!JSON.stringify(r2).includes(TOK), 'жетонът излезе в грешката');
  assert.equal(r2.channel, 'discord');
});

test('К4: заявките към един уебхук вървят една след друга', async () => {
  let inflight = 0, maxInflight = 0;
  const tr = async () => {
    inflight++; maxInflight = Math.max(maxInflight, inflight);
    await new Promise((r) => setTimeout(r, 15));
    inflight--;
    return { status: 204, headers: {}, body: null };
  };
  const d = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  await Promise.all(Array.from({ length: 5 }, (_, i) => d.notify({ key: `disk:/${i}`, severity: 'warning', title: 't', body: 'b' })));
  assert.equal(maxInflight, 1);
});

test('К3: без адрес за темата → нищо (null), не грешка', async () => {
  const d = new Discord(() => cfgWith({}), tmp(), { transport: fakeTransport(), sleep: async () => {} });
  assert.equal(await d.notify({ key: 'disk:/', severity: 'warning', title: 't', body: 'b' }), null);
});

test('К6: таблото се създава веднъж, после се редактира; изтрито → ново; id-то е на диска', async () => {
  const dir = tmp();
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ board: URL1 }), dir, { transport: tr, sleep: async () => {} });
  const snap = { cpuPct: 10, mem: { used: 1, total: 2 }, disks: [], net: {} };
  await d.board(snap, { alerts: [], products: [] });
  await d.board(snap, { alerts: [], products: [] });
  assert.equal(tr.calls[0].method, 'POST');
  assert.match(tr.calls[0].url, /\?wait=true/);
  assert.equal(tr.calls[1].method, 'PATCH');
  assert.match(tr.calls[1].url, /\/messages\/1001$/);
  const again = new Discord(() => cfgWith({ board: URL1 }), dir, { transport: tr, sleep: async () => {} });
  await again.board(snap, { alerts: [], products: [] });
  assert.equal(tr.calls[2].method, 'PATCH', 'след рестарт продължава същото съобщение');
  const tr2 = fakeTransport([{ status: 404, headers: {}, body: { message: 'Unknown Message' } }]);
  const d2 = new Discord(() => cfgWith({ board: URL1 }), dir, { transport: tr2, sleep: async () => {} });
  await d2.board(snap, { alerts: [], products: [] });
  assert.deepEqual(tr2.calls.map((c) => c.method), ['PATCH', 'POST'], 'изтрито табло → ново');
  assert.ok(!fs.readFileSync(path.join(dir, 'discord.json'), 'utf8').includes(TOK), 'жетонът е на диска');
});

test('К7: системна задача — съобщение при старт, редакция при край, .txt при провал; терминалът — нищо', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ deploy: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  const job = { id: 'j1', title: 'Деплой (linketto)', exclusive: 'system', startedAt: '2026-11-28T10:00:00Z', endedAt: null, code: null, output: '' };
  await d.jobStarted(job);
  Object.assign(job, { endedAt: '2026-11-28T10:00:41Z', code: 2, output: 'грешка при 203.0.113.5\n'.repeat(5) });
  await d.jobEnded(job);
  assert.deepEqual(tr.calls.map((c) => c.method), ['POST', 'PATCH']);
  assert.ok(tr.calls[1].file, 'няма прикачен файл при провал');
  assert.ok(!tr.calls[1].file.content.includes('203.0.113.5'), 'опашката не е маскирана');
  const tr2 = fakeTransport();
  const d2 = new Discord(() => cfgWith({ deploy: URL1 }), tmp(), { transport: tr2, sleep: async () => {} });
  const term = { id: 'j2', title: 'Еднократна команда', exclusive: null, startedAt: '2026-11-28T10:00:00Z', output: 'cat /etc/shadow' };
  await d2.jobStarted(term);
  await d2.jobEnded({ ...term, endedAt: '2026-11-28T10:00:01Z', code: 0 });
  assert.equal(tr2.calls.length, 0, 'терминалът стигна до Discord');
});

test('К8: одитът тръгва на пакети, не по ред', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ audit: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  for (let i = 0; i < 30; i++) d.auditEntry({ ts: '2026-11-28T10:00:00Z', action: `x.${i}`, user: 'admin' });
  await d.flushAudit();
  assert.equal(tr.calls.length, 1, '30 реда → едно съобщение');
  assert.match(tr.calls[0].json.embeds[0].description, /x\.29/);
});

test('К9/К10: форум — нишка на продукт веднъж; продукт с лични данни без тяло', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ alerts: URL1, products: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'product:linketto', severity: 'critical', title: 'Продукт не отговаря: linketto', body: 'ECONNREFUSED 127.0.0.1:4350' });
  await d.notify({ key: 'product:linketto', severity: 'ok', title: 'Възстановено: linketto', body: 'отговаря' });
  const forum = tr.calls.filter((c) => c.json?.thread_name || /thread_id=/.test(c.url));
  assert.equal(forum.length, 2);
  assert.equal(forum[0].json.thread_name, 'linketto');
  assert.match(forum[1].url, /thread_id=\d+/, 'второто събитие не отиде в нишката');
  await d.notify({ key: 'product:medqr', severity: 'critical', title: 'Продукт не отговаря: medqr', body: 'пациент 42 …' });
  const med = tr.calls.filter((c) => c.json?.thread_name === 'medqr')[0];
  assert.ok(med, 'няма нишка за medqr');
  assert.ok(!JSON.stringify(med.json).includes('пациент'), 'тялото на продукт с лични данни отиде във форума');
});

test('fail2ban за часа: само бройки по затвор — нито един адрес', async () => {
  const { f2bEmbed } = await import('../src/discord.js');
  const prev = { sshd: 100, nginx: 5 };
  const e = f2bEmbed({ available: true, jails: [
    { name: 'sshd', totalBanned: 112, currentlyBanned: 37, banned: ['203.0.113.9', '198.51.100.2'] },
    { name: 'nginx', totalBanned: 5, currentlyBanned: 0, banned: [] },
  ] }, prev, { nodeName: 'vps' });
  assert.match(e.description, /sshd/);
  assert.match(e.description, /\+12/);
  assert.match(e.description, /37/);
  assert.ok(!/203\.0\.113|198\.51\.100/.test(JSON.stringify(e)), 'адрес излезе');
  assert.equal(f2bEmbed({ available: true, jails: [{ name: 'sshd', totalBanned: 100, currentlyBanned: 0, banned: [] }] }, { sshd: 100 }, {}), null, 'тих час — без съобщение');
  assert.equal(f2bEmbed({ available: false, jails: [] }, {}, {}), null);
});

test('К1: настройките приемат само Discord уебхук и роля от цифри; грешката не повтаря адреса', async () => {
  const { sanitizeNotify } = await import('../src/routes.js');
  const okHook = ['https://discord.com/api/webhooks', '112233445566778899', 'aB3_dE-fGh1jKlMnOpQrStUvWxYz0123456789AbCdEfGhIjKl'].join('/');
  assert.deepEqual(sanitizeNotify({ discord: { alerts: okHook, pingRole: '998877665544332211', minSeverity: 'warning' } }), { discord: { alerts: okHook, pingRole: '998877665544332211', minSeverity: 'warning' } });
  assert.deepEqual(sanitizeNotify({ discord: { audit: '' } }), { discord: { audit: '' } }, 'празно = изключи темата');
  for (const bad of ['https://evil.example/api/webhooks/1/xyz-tainata', `${okHook}?x=1`, 'http://discord.com/api/webhooks/112233445566778899/aB3_dE-fGh1jKlMnOpQrStUvWxYz0123456789AbCdEf']) {
    assert.throws(() => sanitizeNotify({ discord: { alerts: bad } }), (e) => e.status === 400 && !e.message.includes('tainata') && !e.message.includes('evil'), bad);
  }
  assert.throws(() => sanitizeNotify({ discord: { pingRole: '<@&1> @everyone' } }), (e) => e.status === 400);
});

// ── Находките от ревюто на Дискорджията (2026-11-28) — всяка пада на стария код ──
test('ревю 1: дълъг одитен пакет се побира в 4096 и пази опашката „и още"', () => {
  const long = Array.from({ length: 40 }, (_, i) => ({ ts: '2026-11-28T10:00:00Z', action: `a.${i}`, user: 'admin', path: '/opt/' + 'много-дълъг-път/'.repeat(14) + i }));
  const e = auditEmbed(long, { nodeName: 'vps', dropped: 7 });
  assert.ok(e.description.length <= 4096, `${e.description.length} знака`);
  assert.match(e.description, /и още \d+/, 'опашката изчезна при рязането');
  assert.match(e.description, /7 \(пакетът беше пълен\)/);
});

test('ревю 2: неприет одитен пакет се връща в опашката', async () => {
  let fail = true;
  const tr = async () => (fail ? { status: 500, headers: {}, body: null } : { status: 204, headers: {}, body: null });
  const d = new Discord(() => cfgWith({ audit: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  for (let i = 0; i < 5; i++) d.auditEntry({ ts: '2026-11-28T10:00:00Z', action: `x.${i}`, user: 'admin' });
  const r1 = await d.flushAudit();
  assert.equal(r1.ok, false);
  assert.equal(d.auditBuf.length, 5, 'редовете се изгубиха');
  fail = false;
  const r2 = await d.flushAudit();
  assert.equal(r2.ok, true);
  assert.equal(d.auditBuf.length, 0);
});

test('ревю 3: бърза задача — краят чака старта и редактира СЪЩОТО съобщение', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const calls = [];
  const tr = async (method, url) => {
    calls.push(method);
    if (method === 'POST') await gate;
    return { status: 200, headers: {}, body: { id: '777000000000000001' } };
  };
  const d = new Discord(() => cfgWith({ deploy: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  const job = { id: 'fast', title: 'Бекъп', exclusive: 'backup', startedAt: '2026-11-28T10:00:00Z', endedAt: null, code: null, output: '' };
  const s = d.jobStarted(job);
  const e = d.jobEnded({ ...job, endedAt: '2026-11-28T10:00:01Z', code: 0 });
  release();
  await Promise.all([s, e]);
  assert.deepEqual(calls, ['POST', 'PATCH'], 'краят изпрати второ съобщение');
  assert.equal(d.jobMsgs.size, 0, 'id-то остана в паметта завинаги');
});

test('ревю 4: 400 при съществуваща нишка НЕ я изоставя; само „Unknown Channel" прави нова', async () => {
  const dir = tmp();
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ products: URL1 }), dir, { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'product:piuma', severity: 'critical', title: 'долу', body: 'x' });
  const tid = d.state.threads['112233445566778899'].piuma;
  const tr2 = fakeTransport([{ status: 400, headers: {}, body: { message: 'Invalid Form Body', code: 50035 } }]);
  const d2 = new Discord(() => cfgWith({ products: URL1 }), dir, { transport: tr2, sleep: async () => {} });
  await d2.notify({ key: 'product:piuma', severity: 'ok', title: 'горе', body: 'x' });
  assert.equal(tr2.calls.length, 1, 'при 400 се създаде нова нишка');
  assert.equal(d2.state.threads['112233445566778899'].piuma, tid);
  const tr3 = fakeTransport([{ status: 404, headers: {}, body: { message: 'Unknown Channel', code: 10003 } }]);
  const d3 = new Discord(() => cfgWith({ products: URL1 }), dir, { transport: tr3, sleep: async () => {} });
  await d3.notify({ key: 'product:piuma', severity: 'ok', title: 'горе', body: 'x' });
  assert.equal(tr3.calls.length, 2, 'изтрита нишка → нова');
  assert.equal(tr3.calls[1].json.thread_name, 'piuma');
});

test('ревю 5: форум със задължителен таг получава applied_tags', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ products: URL1, productsTag: '445566778899001122' }), tmp(), { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'product:semki', severity: 'critical', title: 'долу', body: 'x' });
  assert.deepEqual(tr.calls[0].json.applied_tags, ['445566778899001122']);
});

test('ревю 6: здравето е по тема — мъртвият журнал не се крие зад живите аларми', async () => {
  const URL2 = `https://discord.com/api/webhooks/223344556677889900/${TOK}`;
  const tr = async (method, url) => (url.includes('223344556677889900') ? { status: 404, headers: {}, body: { message: 'Unknown Webhook', code: 10015 } } : { status: 204, headers: {}, body: null });
  const d = new Discord(() => cfgWith({ alerts: URL1, logs: URL2 }), tmp(), { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'logmine:new', severity: 'warning', title: 'нова грешка', body: 'x' });
  await d.notify({ key: 'disk:/', severity: 'warning', title: 'диск', body: 'x' });
  const h = d.healthByTopic();
  assert.equal(h.alerts.ok, true);
  assert.equal(h.logs.ok, false, 'мъртвият канал изглежда жив');
});

test('ревю 7: изходът на задача и всеки текст — без тайни и без адрес на уебхук', () => {
  // Измислен JWT, сглобен по време на теста: литерал във файла е точно това, което
  // secret-scan на репото (правилно) спира — дори когато е примерът от jwt.io.
  const jwt = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJ' + 'zdWIiOiJ0ZXN0In0', 'ZmFrZS1zaWduYXR1cmUtbm90LWEtc2VjcmV0'].join('.');
  const out = clean([
    'export API_KEY=sk_live_tainata123',
    `Authorization: Bearer ${jwt}`,
    `x-token-header ${jwt}`,
    'password: hunter2-tainata',
    'curl https://deploy:tainata@example.com/x',
    `пращам към ${URL1}`,
  ].join('\n'), 4000);
  assert.ok(!/tainata|hunter2|ZmFrZS1zaWdu|eyJhbGci/.test(out), out);
  assert.ok(!out.includes(TOK), 'адресът на уебхука излезе');
});

test('ревю 8: retry_after над тавана — без сляп повторен опит', async () => {
  const tr = fakeTransport([{ status: 429, headers: {}, body: { retry_after: 120 } }]);
  const slept = [];
  const d = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr, sleep: async (ms) => slept.push(ms) });
  const r = await d.notify({ key: 'disk:/', severity: 'warning', title: 't', body: 'b' });
  assert.equal(r.ok, false);
  assert.equal(tr.calls.length, 1, 'повтори, преди Discord да е позволил');
});

test('ревю 9: две едновременни събития за нов продукт — ЕДНА нишка', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ products: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  await Promise.all([
    d.notify({ key: 'product:korpora', severity: 'critical', title: 'а', body: 'x' }),
    d.notify({ key: 'slo:korpora', severity: 'warning', title: 'б', body: 'x' }),
  ]);
  assert.equal(tr.calls.filter((c) => c.json?.thread_name).length, 1, 'две нишки за един продукт');
});

test('ревю 10/11: рязането не цепи емоджи; състоянието се пише атомарно', () => {
  const s = clean('🔴'.repeat(10), 6);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(s), 'самотна сурогатна половина');
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'discord.js'), 'utf8');
  assert.match(src, /renameSync\(tmp, this\.file\)/, 'записът на състоянието не е атомарен');
});

// ── Находките от ревюто на Кодаджията (2026-11-28) ─────────────────────────────
test('ревю К1: запушен уебхук — опашката има таван, ниските се отказват първи', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const tr = async () => { await gate; return { status: 204, headers: {}, body: null }; };
  const d = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  const low = Array.from({ length: 6 }, () => d.req('POST', URL1, { json: {}, low: true }));
  const lowRes = await Promise.race([Promise.all(low.slice(4)), new Promise((r) => setTimeout(() => r('виси'), 200))]);
  assert.notEqual(lowRes, 'виси', 'над тавана заявките чакат вместо да се откажат');
  assert.ok(lowRes.every((r) => r.ok === false && /пълна/.test(r.error)));
  const high = Array.from({ length: 20 }, () => d.req('POST', URL1, { json: {} }));
  const over = await d.req('POST', URL1, { json: {} });
  assert.equal(over.ok, false, 'над 20 чакащи — без таван');
  release();
  await Promise.all([...low.slice(0, 4), ...high]);
  assert.equal(d.pending.size, 0, 'броячът на чакащите не се изпразни');
});

test('ревю К1: notify() не чака Discord повече от крайния срок', async () => {
  attachDiscord({ deadlineMs: 50, notify: () => new Promise(() => {}) });
  try {
    const t0 = Date.now();
    const res = await notifyAll({ nodeName: 'x', notify: {} }, { key: 'disk:/', severity: 'critical', title: 't', body: 'b' });
    const dc = res.find((r) => r.channel === 'discord');
    assert.ok(Date.now() - t0 < 2000, 'оценката на алармите виси зад Discord');
    assert.equal(dc?.ok, false);
  } finally {
    attachDiscord(null);
  }
});

test('ревю К1: 429 над тавана → следващата заявка към същия уебхук НЕ тръгва', async () => {
  const tr = fakeTransport([{ status: 429, headers: {}, body: { retry_after: 120 } }]);
  const d = new Discord(() => cfgWith({ alerts: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'disk:/', severity: 'warning', title: 't', body: 'b' });
  const r = await d.notify({ key: 'disk:/', severity: 'warning', title: 't', body: 'b' });
  assert.equal(r.ok, false);
  assert.equal(tr.calls.length, 1, 'чука, докато Discord е казал „спри" — трупа невалидни заявки');
});

test('ревю К1: бавно табло — вторият тик не прави второ съобщение', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const calls = [];
  const tr = async (method) => { calls.push(method); await gate; return { status: 200, headers: {}, body: { id: '900000000000000001' } }; };
  const d = new Discord(() => cfgWith({ board: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  const a = d.board({}, { alerts: [], products: [] });
  const b = await d.board({}, { alerts: [], products: [] });
  assert.ok(b.skipped);
  release();
  await a;
  assert.deepEqual(calls, ['POST']);
});

test('ревю К1: одитът праща ≤2 съобщения на флъш, останалото чака', async () => {
  const tr = fakeTransport(Array.from({ length: 10 }, () => ({ status: 204, headers: {}, body: null })));
  const d = new Discord(() => cfgWith({ audit: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  for (let i = 0; i < 300; i++) d.auditEntry({ ts: '2026-11-28T10:00:00Z', action: `a.${i}`, user: 'admin', path: '/opt/' + 'дълъг-път/'.repeat(20) + i });
  const r = await d.flushAudit();
  assert.equal(r.ok, true);
  assert.ok(tr.calls.length <= 2, `${tr.calls.length} заявки на един флъш`);
  assert.ok(d.auditBuf.length > 0, 'изгубиха се редове');
  for (const c of tr.calls) for (const e of c.json.embeds) assert.ok(e.description.length <= 4096);
  clearTimeout(d.auditTimer);
});

test('ревю К2: изходът на провален бекъп НЕ излиза; на деплой — маскиран', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ deploy: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  const b = { id: 'b', title: 'Възстановяване', exclusive: 'backup', startedAt: '2026-11-28T10:00:00Z', endedAt: '2026-11-28T10:01:00Z', code: 1, output: 'DETAIL: Key (email)=(ivan@example.com) already exists.' };
  await d.jobEnded(b);
  assert.equal(tr.calls[0].file, null, 'изходът на бекъпа е прикачен');
  assert.ok(!JSON.stringify(tr.calls[0].json).includes('ivan@'));
  const j = { ...b, id: 'j', exclusive: 'system', title: 'Деплой', output: 'token=abc123 ivan@example.com' };
  await d.jobEnded(j);
  const f = tr.calls[1].file?.content || '';
  assert.ok(f && !f.includes('abc123') && !f.includes('ivan@'), f);
});

test('ревю К2: PATCH не носи username (Edit Webhook Message не го приема)', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ board: URL1 }), tmp(), { transport: tr, sleep: async () => {} });
  await d.board({}, { alerts: [], products: [] });
  await d.board({}, { alerts: [], products: [] });
  assert.equal(tr.calls[1].method, 'PATCH');
  assert.equal(tr.calls[1].json.username, undefined);
  assert.ok(tr.calls[0].json.username, 'POST-ът трябва да носи име');
});

test('ревю К3: само табло/одит не е „канал за известия"', () => {
  assert.equal(configuredChannels({ notify: { discord: { board: URL1, audit: URL1 } } }).discord, false);
  assert.equal(configuredChannels({ notify: { discord: { alerts: URL1 } } }).discord, true);
});

test('ревю К4: адрес с префикс (/32, /128) се маскира; мрежата ни — не', () => {
  const out = maskIps('allow 1.2.3.4/32 и 2001:db8:1:2::77/128; мрежи 10.0.0.0/8, 203.0.113.0/24, 2001:db8:1::/48');
  assert.ok(!out.includes('1.2.3.4') && out.includes('1.2.3.0/24'), out);
  assert.ok(!out.includes('::77') && out.includes('2001:db8:1::/48'), out);
  assert.ok(out.includes('10.0.0.0/8') && !out.includes('/24/24') && !out.includes('/48/48'), out);
  assert.equal(maskIps(out), out, 'не е идемпотентно');
});

test('ревю К5: знаците за посока и C1 не минават', () => {
  const out = clean('user‮gnp.exe ⁦x⁩ ‎y \u0085z');
  assert.ok(!/[‪-‮⁦-⁩‎‏\u0080-\u009f]/.test(out), JSON.stringify(out));
});

test('ревю К6: продукт с лични данни — без тяло и в алармите, и в журнала', async () => {
  const tr = fakeTransport();
  const d = new Discord(() => cfgWith({ alerts: URL1, logs: `https://discord.com/api/webhooks/223344556677889900/${TOK}` }), tmp(), { transport: tr, sleep: async () => {} });
  await d.notify({ key: 'service:medqr.service', severity: 'critical', title: 'Услугата medqr падна', body: 'пациент Иван' });
  assert.ok(!JSON.stringify(tr.calls[0].json).includes('пациент'));
  await d.logDigest([{ unit: 'medqr.service', count: 3, pattern: 'грешка за Иван', priority: 3 }, { unit: 'nginx.service', count: 2, pattern: 'x', priority: 4 }]);
  const dig = JSON.stringify(tr.calls[1].json);
  assert.ok(!dig.includes('Иван') && dig.includes('nginx'), dig);
});
