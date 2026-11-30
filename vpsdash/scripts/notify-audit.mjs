#!/usr/bin/env node
// Одит на известията ОТ КРАЙ ДО КРАЙ — срещу истински приемник, не срещу мок.
//
// Защо: аларма, която не стига, е равна на липсваща — но изглежда точно като
// работеща. Панелът показва „активна аларма", дневникът показва запис, и никъде
// не пише, че телефонът не е звъннал. Затова тук се вдига локален сървър, който
// се прави на Telegram/ntfy/webhook, и се проверява какво РЕАЛНО е пристигнало:
// формат, праг, поведение при отказ, и дали тайна е излязла навън.
//
// Всеки случай е избран, защото се случва: канал, който връща 500 (изтекъл
// токен), канал, който не отговаря (мрежа), твърде дълго тяло, и текст на
// алармата, който съдържа знаци със значение за канала.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notify, notifyDiscordFeed, attachDiscord, passesSeverity, failUrl } from '../src/notify.js';
import { Discord } from '../src/discord.js';

process.env.CSD_MAIL_TIMEOUT_MS ||= '2000'; // одитът не чака 20 s пред закован процес

const bad = [];
const ok = (cond, what, detail = '') => {
  console.log(`${cond ? '✔' : '✘'} ${what}${detail ? ' — ' + detail : ''}`);
  if (!cond) bad.push(`${what}${detail ? ': ' + detail : ''}`);
};

// ── Приемникът: прави се на трите канала наведнъж ────────────────────────────
const received = [];
let mode = 'ok'; // ok · fail · hang
const srv = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    received.push({ url: req.url, headers: { ...req.headers }, body: Buffer.concat(chunks).toString('utf8') });
    if (mode === 'hang') return; // нарочно: никога не отговаря
    if (mode === 'fail') { res.writeHead(500); res.end('изтекъл токен'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const PORT = srv.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

// Тайните, които НЕ бива да излизат никъде освен в самата заявка.
const BOT_TOKEN = '111222333:taina-bot-jeton-ne-trqbva-da-izticha';
const NTFY_TOKEN = 'tk_taina_ntfy_ne_trqbva_da_izticha';

// Telegram се вика по абсолютен адрес в `sendTelegram`, затова тук се проверява
// през webhook+ntfy (те са конфигурируеми), а форматът на Telegram — отделно.
const cfg = (over = {}) => ({
  nodeId: 'vps-одит',
  nodeName: 'ТЕСТОВ ВЪЗЕЛ',
  notify: {
    ntfy: { server: BASE, topic: 'тема', token: NTFY_TOKEN, ...over.ntfy },
    webhook: { url: `${BASE}/hook`, ...over.webhook },
    telegram: over.telegram,
    email: over.email,
  },
});

const reset = () => { received.length = 0; };
const A = (o = {}) => ({ severity: 'critical', key: 'проба:1', title: 'Заглавие', body: 'Тяло', ...o });

// ── 1. Форматът на всеки канал ───────────────────────────────────────────────
reset();
{
  const res = await notify(cfg(), A({ title: 'Дискът е пълен', body: 'остават 190 MB', rule: 'disk' }));
  const hook = received.find((r) => r.url === '/hook');
  const ntfy = received.find((r) => r.url !== '/hook');
  ok(res.every((r) => r.ok), 'всички канали докладват успех', JSON.stringify(res.map((r) => `${r.channel}:${r.ok}`)));
  ok(Boolean(hook), 'webhook получи заявка');
  if (hook) {
    const j = JSON.parse(hook.body);
    ok(j.severity === 'critical' && j.title === 'Дискът е пълен' && j.body === 'остават 190 MB',
      'webhook носи тежест, заглавие и тяло');
    ok(j.node === 'vps-одит' && j.nodeName === 'ТЕСТОВ ВЪЗЕЛ', 'webhook казва КОЙ възел е — иначе при два VPS не се знае');
    ok(!Number.isNaN(Date.parse(j.ts)), 'webhook носи валидна дата', j.ts);
  }
  if (ntfy) {
    ok(ntfy.headers.priority === 'high', 'ntfy маркира критичното с висок приоритет', ntfy.headers.priority);
    ok(/=\?UTF-8\?B\?/.test(ntfy.headers.title), 'кирилското заглавие е кодирано по RFC 2047 (хедърите са latin-1)', ntfy.headers.title);
    ok(ntfy.body === 'остават 190 MB', 'ntfy носи тялото както е');
  }
}

// ── 2. Прагът по канал ───────────────────────────────────────────────────────
{
  ok(passesSeverity({ severity: 'info' }, 'critical') === false, 'info не минава праг „critical"');
  ok(passesSeverity({ severity: 'critical' }, 'critical') === true, 'critical минава праг „critical"');
  // Най-лошата комбинация: получаваш алармата, но НЕ и вдигането ѝ.
  ok(passesSeverity({ severity: 'ok', wasSeverity: 'critical' }, 'critical') === true,
    '„възстановено" на критична аларма ПРЕМИНАВА прага');
  ok(passesSeverity({ severity: 'info', force: true }, 'critical') === true, 'дайджестът е изрично поискан и минава');
  reset();
  const res = await notify(cfg({ ntfy: { minSeverity: 'critical' } }), A({ severity: 'info' }));
  const n = res.find((r) => r.channel === 'ntfy');
  ok(n?.skipped === 'под прага', 'отсеченото се КАЗВА „под прага", а не се брои за изпратено', JSON.stringify(n));
  ok(!received.some((r) => r.url !== '/hook'), 'и наистина не тръгва заявка');
}

// ── 3. Съдържание със знаци, които значат нещо за канала ─────────────────────
reset();
{
  const nasty = 'a<b>&"\n\r\u0000' + 'я'.repeat(50);
  const res = await notify(cfg(), A({ title: nasty, body: nasty }));
  const hook = received.find((r) => r.url === '/hook');
  ok(res.every((r) => r.ok), 'опасните знаци не чупят нито един канал');
  ok(hook && JSON.parse(hook.body).title === nasty, 'JSON-ът на webhook-а оцелява дословно');
  const ntfy = received.find((r) => r.url !== '/hook');
  ok(ntfy && !/[\r\n]/.test(ntfy.headers.title || ''), 'нов ред в заглавието НЕ влиза суров в хедър (инжекция)',
    JSON.stringify(ntfy?.headers.title || ''));
}

// ── 4. Отказ на един канал не заглушава останалите ───────────────────────────
{
  reset();
  mode = 'fail';
  const res = await notify(cfg(), A());
  mode = 'ok';
  const failed = res.filter((r) => !r.ok);
  ok(failed.length === 2, 'и двата канала докладват ПРОВАЛ, а не тих успех', JSON.stringify(res));
  ok(res.every((r) => r.status === 500 || r.error), 'провалът носи причина (код или съобщение)');
}

// ── 5. Тайните не излизат никъде освен в самата заявка ───────────────────────
{
  reset();
  mode = 'fail';
  const res = await notify(cfg({ telegram: { botToken: BOT_TOKEN, chatId: '42' } }), A());
  mode = 'ok';
  const dump = JSON.stringify(res);
  ok(!dump.includes(BOT_TOKEN), 'жетонът на бота го няма в резултата', dump.slice(0, 160));
  ok(!dump.includes(NTFY_TOKEN), 'жетонът на ntfy го няма в резултата');
  ok(!dump.includes('api.telegram.org/bot'), 'адресът с вграден жетон не се повтаря в грешката');
  // И в самата заявка към ntfy жетонът е в Authorization, не в тялото/адреса.
  const ntfy = received.find((r) => r.url !== '/hook');
  ok(ntfy?.headers.authorization === `Bearer ${NTFY_TOKEN}`, 'ntfy жетонът пътува в Authorization');
  ok(!ntfy?.url.includes(NTFY_TOKEN) && !ntfy?.body.includes(NTFY_TOKEN), 'и НЕ в адреса или тялото (те влизат в логове)');
}

// ── 6. Канал, който не отговаря, не бива да заковава оценката ────────────────
{
  reset();
  mode = 'hang';
  const t0 = Date.now();
  const res = await Promise.race([
    notify(cfg(), A()),
    new Promise((r) => setTimeout(() => r('ЗАКОВА'), 20000)),
  ]);
  mode = 'ok';
  const dt = Date.now() - t0;
  ok(res !== 'ЗАКОВА', 'мълчащ канал НЕ заковава известяването', `${(dt / 1000).toFixed(1)} s`);
  ok(dt < 15000, 'и приключва в разумен срок', `${(dt / 1000).toFixed(1)} s`);
}

// ── 7. Имейлът също има таван на времето ─────────────────────────────────────
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-mail-'));
  const fake = path.join(dir, 'sendmail-който-виси');
  fs.writeFileSync(fake, '#!/bin/sh\nsleep 120\n', { mode: 0o755 });
  const t0 = Date.now();
  const res = await Promise.race([
    notify({ nodeName: 'x', notify: { email: { to: 'a@b.c', sendmail: fake } } }, A()),
    new Promise((r) => setTimeout(() => r('ЗАКОВА'), 20000)),
  ]);
  const dt = Date.now() - t0;
  ok(res !== 'ЗАКОВА', 'заклещен sendmail НЕ заковава известяването', `${(dt / 1000).toFixed(1)} s`);
  if (res !== 'ЗАКОВА') {
    const e = res.find((r) => r.channel === 'email');
    ok(e && !e.ok, 'и се докладва като ПРОВАЛ, не като изпратено', JSON.stringify(e));
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

// ── 8. Мъртвецът-ключ: „/fail" не бива да чупи адрес с параметри ─────────────
{
  ok(failUrl('https://hc-ping.com/abc') === 'https://hc-ping.com/abc/fail', 'healthchecks.io стил');
  const kuma = failUrl('https://kuma.example/api/push/TOKEN?status=up&msg=OK');
  ok(kuma.includes('/fail?') || kuma.includes('/fail'), 'Uptime Kuma: „/fail" влиза в ПЪТЯ, не след параметрите', kuma);
  ok(!kuma.endsWith('OK/fail'), 'иначе „жив, но сляп" се записва като УСПЕХ — точно обратното на целта');
}

// ── 9. Discord: истински HTTP приемник, който се прави на discord.com ────────
// Формат (карти, без пинг от съдържанието), 429, табло (създай → редактирай →
// изтрито → ново), задача с прикачен .txt, одит на пакет, нишка във форума.
{
  const dc = [];
  let dmode = 'ok';
  let n = 0;
  const known = new Set();
  const dsrv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const ct = req.headers['content-type'] || '';
      let json = null;
      if (ct.startsWith('application/json')) { try { json = JSON.parse(raw); } catch { /* */ } }
      else if (ct.startsWith('multipart/')) { const mm = raw.match(/name="payload_json"[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/); try { json = JSON.parse(mm[1]); } catch { /* */ } }
      dc.push({ method: req.method, url: req.url, json, raw, multipart: ct.startsWith('multipart/') });
      if (dmode === '429once') { dmode = 'ok'; res.writeHead(429, { 'content-type': 'application/json' }); res.end('{"retry_after":0.3,"global":false}'); return; }
      if (dmode === '401') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"message":"Invalid Webhook Token","code":50027}'); return; }
      const msg = /\/messages\/(\d+)/.exec(req.url);
      if (req.method === 'PATCH' && msg && !known.has(msg[1])) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"message":"Unknown Message"}'); return; }
      if (/wait=true/.test(req.url) || req.method === 'PATCH') {
        n++;
        const id = msg ? msg[1] : `9000000000000000${String(n).padStart(2, '0')}`;
        known.add(id);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id, channel_id: `8000000000000000${String(n).padStart(2, '0')}` }));
        return;
      }
      res.writeHead(204); res.end();
    });
  });
  await new Promise((r) => dsrv.listen(0, '127.0.0.1', r));
  const DB = `http://127.0.0.1:${dsrv.address().port}`;
  process.env.CSD_DISCORD_TEST_BASE = DB;
  const HOOK_SECRET = 'TainaNaUebhuka_ne_trqbva_da_izticha_0123456789abcdefghijklmnopqrstu';
  const hook = (id) => [DB, 'api', 'webhooks', id, HOOK_SECRET].join('/');
  const ROLE = '112233445566778899';
  const dcfg = { nodeName: 'ТЕСТОВ ВЪЗЕЛ', panelUrl: 'https://vps.example', notify: { discord: {
    alerts: hook('100000000000000001'), deploy: hook('100000000000000002'), audit: hook('100000000000000003'),
    board: hook('100000000000000004'), products: hook('100000000000000005'), security: hook('100000000000000006'), pingRole: ROLE,
  } } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-discord-'));
  const disc = new Discord(() => dcfg, dir);
  attachDiscord(disc);
  const dn = (alert) => notify({ nodeName: 'x', notify: dcfg.notify }, alert);

  // а) Формат: карта, роля само при критично, съдържанието не пинга, IP → мрежа.
  dc.length = 0;
  const res = await dn(A({ key: 'disk:/', title: '**Дискът** @everyone', body: 'от 203.0.113.77 <@123456789012345678> `код`' }));
  const d = res.find((r) => r.channel === 'discord');
  const m = dc.find((r) => r.url.includes('100000000000000001'));
  ok(d?.ok, 'Discord: известието стигна', JSON.stringify(d));
  ok(Array.isArray(m?.json?.embeds) && m.json.embeds.length === 1, 'Discord: тялото е карта (embeds), не общ JSON');
  ok(JSON.stringify(m?.json?.allowed_mentions) === JSON.stringify({ parse: [], roles: [ROLE] }) && m.json.content === `<@&${ROLE}>`, 'Discord: при критично пинга САМО зададената роля');
  const txt = JSON.stringify(m?.json || {});
  ok(!txt.includes('203.0.113.77') && txt.includes('203.0.113.0/24'), 'Discord: IP адресът е мрежа (/24)');
  ok(!/@everyone/.test(txt) && !/<@123456789012345678>/.test(txt), 'Discord: @everyone и <@…> от съдържанието са обезвредени');
  ok(m?.json?.embeds?.[0]?.url === 'https://vps.example/#disk', 'Discord: картата води към секцията в панела');

  // б) Предупреждение: без роля, без content.
  dc.length = 0;
  await dn(A({ key: 'disk:/', severity: 'warning' }));
  const w = dc.find((r) => r.url.includes('100000000000000001'));
  ok(w && JSON.stringify(w.json.allowed_mentions) === '{"parse":[]}' && w.json.content === undefined, 'Discord: под критично никой не се пинга');

  // в) 429 → чака и праща пак.
  dc.length = 0; dmode = '429once';
  const r429 = (await dn(A({ key: 'disk:/' }))).find((r) => r.channel === 'discord');
  ok(r429?.ok && dc.filter((r) => r.url.includes('100000000000000001')).length === 2, 'Discord: 429 → изчаква retry_after и праща отново');

  // г) Отказ: ok:false и жетонът НЕ е в грешката.
  dmode = '401';
  const r401 = (await dn(A({ key: 'disk:/' }))).find((r) => r.channel === 'discord');
  dmode = 'ok';
  ok(r401 && !r401.ok, 'Discord: отказаното се отчита като ПРОВАЛ');
  ok(!JSON.stringify(r401).includes(HOOK_SECRET), 'Discord: жетонът на уебхука не е в грешката');

  // д) Табло: създай → редактирай → изтрито → ново.
  dc.length = 0;
  const snap = { cpuPct: 12, mem: { used: 2 ** 30, total: 4 * 2 ** 30 }, disks: [{ usePercent: 40 }], net: { rxBps: 100 } };
  await disc.board(snap, { alerts: [], products: [{ name: 'a', up: true }] });
  await disc.board(snap, { alerts: [], products: [{ name: 'a', up: true }] });
  known.clear();
  await disc.board(snap, { alerts: [], products: [] });
  ok(dc.map((r) => r.method).join(',') === 'POST,PATCH,PATCH,POST', 'Discord: таблото се редактира, изтритото се създава наново', dc.map((r) => r.method).join(','));
  ok(!fs.readFileSync(path.join(dir, 'discord.json'), 'utf8').includes(HOOK_SECRET), 'Discord: жетонът не е записан на диска');

  // е) Задача: старт → край с провал → същото съобщение + .txt, маскиран.
  dc.length = 0;
  const job = { id: 'j1', title: 'Деплой (linketto)', exclusive: 'system', startedAt: new Date().toISOString(), endedAt: null, code: null, output: '' };
  await disc.jobStarted(job);
  await disc.jobEnded({ ...job, endedAt: new Date().toISOString(), code: 1, output: 'curl: (7) Failed to connect to 198.51.100.4 port 443\n' });
  const patch = dc.find((r) => r.method === 'PATCH');
  ok(dc[0]?.method === 'POST' && patch?.multipart, 'Discord: задачата редактира СЪЩОТО съобщение и прикача изхода');
  ok(patch && !patch.raw.includes('198.51.100.4') && patch.raw.includes('198.51.100.0/24'), 'Discord: прикаченият изход е маскиран');

  // ж) Одит: 25 реда → едно съобщение, командите не излизат.
  dc.length = 0;
  for (let i = 0; i < 25; i++) disc.auditEntry({ ts: new Date().toISOString(), action: 'service.restart', user: 'admin', unit: `u${i}.service`, cmd: 'cat /etc/shadow' });
  await disc.flushAudit();
  ok(dc.length === 1 && !dc[0].raw.includes('/etc/shadow'), 'Discord: одитът е на пакет и командите НЕ излизат', `${dc.length} заявки`);

  // з) Форум: нишка веднъж, после в нея; medqr без тяло.
  dc.length = 0;
  await dn(A({ key: 'product:linketto', title: 'Продукт не отговаря: linketto' }));
  await dn(A({ key: 'product:linketto', severity: 'ok', title: 'Възстановено: linketto' }));
  await dn(A({ key: 'product:medqr', title: 'Продукт не отговаря: medqr', body: 'пациент 42' }));
  const forum = dc.filter((r) => r.url.includes('100000000000000005'));
  ok(forum[0]?.json?.thread_name === 'linketto' && /thread_id=\d+/.test(forum[1]?.url || ''), 'Discord: форумът — нишка на продукт, следващото в нея');
  ok(!forum.some((r) => r.raw.includes('пациент')), 'Discord: medqr във форума — само състояние, без тяло');

  // и) info събитие: само в СОБСТВЕН канал (сигурност), никога в алармите.
  dc.length = 0;
  await notifyDiscordFeed({ key: 'ssh:login:ab:1', severity: 'info', title: 'SSH вход', body: 'познат адрес 203.0.113.5' });
  await notifyDiscordFeed({ key: 'anomaly:cpu', severity: 'info', title: 'Нетипично', body: 'x' });
  ok(dc.length === 1 && dc[0].url.includes('100000000000000006'), 'Discord: info отива само в собствен канал на темата (без журнал → нищо)', String(dc.length));

  attachDiscord(null);
  delete process.env.CSD_DISCORD_TEST_BASE;
  dsrv.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

srv.close();
console.log(bad.length ? `\n✘ ${bad.length} находки:\n  · ${bad.join('\n  · ')}` : '\n✔ Известията стигат, форматът е верен, тайните остават вътре, нищо не заковава.');
process.exit(bad.length ? 1 : 0);
