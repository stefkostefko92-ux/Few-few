#!/usr/bin/env node
// frontend/scripts/mobile-proof.mjs — доказва мобилното с ИСТИНСКИ Chromium.
//
// ЗАЩО СЪЩЕСТВУВА (08.08.2026): мобилните правила бяха гейтнати само статично
// (mobileLayout.test.js чете изходния код). Статичният гейт пази шестте
// ИЗВЕСТНИ класа дефекти, но не вижда НОВ клас — а „не сме оптимизирани за
// телефон" беше открито от собственика на реален екран, не от гейт. Този
// инструмент затваря дупката: сервира билднатия dist (SPA fallback като nginx),
// мокира /api с фикстури и отваря страниците на 390×844 (iPhone 14) и на
// 1280×800 (регресия на десктопа от същите промени).
//
// Проверява две неща, които само браузър вижда:
//   1. ХОРИЗОНТАЛЕН ПРЕЛИВ: scrollWidth > clientWidth на <html> значи страница,
//      която мърда настрани под пръста — първокласен дефект, не козметика.
//   2. СПИСЪКЪТ НА РОЛИТЕ: отваря се списъкът и се мери реалният му
//      правоъгълник — трябва да е ИЗЦЯЛО във viewport-а (точно това се чупеше:
//      списъкът се режеше от overflow контейнера на модала).
//
// Пуска се РЪЧНО или от квалити процедурата: node scripts/mobile-proof.mjs
// Изисква Chromium (PLAYWRIGHT_BROWSERS_PATH или /opt/pw-browsers/chromium).
// БЕЗ браузър умира с код 2 = „неизмерено" — никога не се преструва на зелен.
// Снимките отиват в scripts/mobile-proof-shots/ (в .gitignore).
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DICT = (await import(`../src/i18n/dashboard/${process.env.MP_LANG || "en"}.js`)).default;
const ADD_ROLE = DICT["picker.addRole"];
// „Remove {name}“, но „{name} entfernen“ на немски и нидерландски: търси се и по началото, и по края —
// празно начало в CSS не намира нищо и проверката падаше с „0→0“.
const [REMOVE_PRE, REMOVE_POST] = DICT["picker.removeRole"].split("{name}");
const REMOVE_ROLE = `button${REMOVE_PRE && `[aria-label^="${REMOVE_PRE}"]`}${REMOVE_POST && `[aria-label$="${REMOVE_POST}"]`}`;
// Бутоните и разделите — от речника на езика на акаунта, за да работи проверката на всеки език
// (MP_LANG=bg падаше на разделите на играта, защото имената им бяха зашити на английски).
const BACKUP_VIEW = DICT["backups.view"];
const TICKET_MANAGE = DICT["tickets.manage.open"];
const GAME_TAB = (key) => DICT[`game.tab.${key}`];
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, "scripts", "mobile-proof-shots");

// ─── Chromium ────────────────────────────────────────────────────────────────
async function launch() {
  let chromium;
  try { ({ chromium } = await import("playwright-core")); }
  catch { console.error("✗ няма playwright-core (npm i -D playwright-core)"); process.exit(2); }
  const candidates = [
    process.env.CHROMIUM_BIN,
    "/opt/pw-browsers/chromium",
  ].filter(Boolean);
  for (const exe of candidates) {
    if (!existsSync(exe)) continue;
    try {
      return await chromium.launch({ headless: true, executablePath: exe, args: ["--no-sandbox"] });
    } catch (e) { console.error(`  (${exe}: ${e.message.split("\n")[0]})`); }
  }
  // последен опит: нека playwright сам намери браузър (PLAYWRIGHT_BROWSERS_PATH)
  try { return await chromium.launch({ headless: true, args: ["--no-sandbox"] }); }
  catch (e) {
    console.error("✗ Chromium не тръгва — НЕИЗМЕРЕНО (не зелено):", e.message.split("\n")[0]);
    process.exit(2);
  }
}

// ─── Статичен сървър с SPA fallback (като nginx try_files) ──────────────────
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/json", ".txt": "text/plain", ".xml": "application/xml" };
function serveDist() {
  const srv = createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    let file = join(DIST, p);
    // пре-рендернатите маршрути са dist/<път>/index.html
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) file = join(DIST, "index.html"); // SPA fallback
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

// ─── Фикстури: достатъчно истина, за да рендерира РЕАЛНОТО оформление ───────
const SID = "111111111111111111";
const roles = Array.from({ length: 28 }, (_, i) => ({
  id: String(700000000000000000n + BigInt(i)),
  name: ["Admin","Moderator","Support","Helper","VIP","Member","Verified","Booster","Events","Giveaways",
    "Level 10","Level 20","Level 30","Artist","Streamer","Dev","QA","Design","Music","Movies",
    "Games","News","Polls","Announcements","Guest","Trial Staff","Retired","Bot Zone"][i],
  color: ["#e74c3c","#3498db","#2ecc71","#f1c40f",null][i % 5],
  position: 28 - i,
  assignable: i % 7 !== 3,
  reason: i % 7 === 3 ? "above_bot" : null,
}));
const FIX = {
  // MP_LANG=bg (или друг локал) — същите екрани на езика на акаунта; дългите
  // преводи са първото, което чупи ред. Табовете с английски имена тогава се пропускат.
  "GET /api/auth/me": { id: "u1", username: "stefan", globalRole: "MAIN_OWNER", role: "MAIN_OWNER", language: process.env.MP_LANG || "en", mfa: { enabled: true, required: true, enrollmentRequired: false, verifiedInSession: true } },
  "GET /api/admin/system": { now: new Date().toISOString(), backend: { version: "3.4.0", node: "v22", uptimeSec: 100, env: "test" }, db: { ok: true, latencyMs: 1 }, redis: { ok: true, configured: true, latencyMs: 1 }, bot: { ok: true, gateway: "connected", brandBots: { total: 1, ready: 1, down: 0 } }, migration: { latest: "20260823000000_v49_user_mfa", finishedAt: new Date().toISOString(), pending: 0 }, jobs: { dunning: { lastOk: new Date().toISOString(), lastFail: null } }, billing: { provider: "discord", discordConfigured: true, stripeLegacy: false }, webhooks: { failing: 1, items: [{ id: "w1", serverId: SID, name: "Zapier", failCount: 3, lastStatus: 500, lastDeliveryAt: new Date().toISOString(), enabled: true }] }, config: { mfaEnforced: true, adminIpAllowlist: { enabled: false, entries: 0 }, securityAlertsDm: true, transcriptEncryption: true, sentry: true, redisUrl: true, frontendUrl: "https://x", trustProxy: ["loopback"] } },
  "GET /api/admin/support-invite": { url: "https://discord.gg/supreme", publicPath: "/support" },
  "GET /api/admin/security": { mfaEnforced: true, staff: [{ id: "u1", username: "stefan", globalRole: "MAIN_OWNER", mfaEnabled: true, mfaEnabledAt: new Date().toISOString(), backupCodesLeft: 9, sessions: 1, createdAt: new Date().toISOString() }, { id: "u2", username: "ana", globalRole: "SUPPORT_STAFF", mfaEnabled: false, mfaEnabledAt: null, backupCodesLeft: 0, sessions: 0, createdAt: new Date().toISOString() }], sessions: { total: 3 }, bruteForce: { blocked: [{ scope: "auth", key: "203.0.113.7", label: "203.0.113.x", failures: 9, blockedUntil: new Date(Date.now() + 60000).toISOString(), retryAfterSec: 60 }], trackedEntries: 4, redis: true, windowSec: 900, steps: [{ failures: 5, blockMs: 60000 }] }, apiKeys: { active: 1, revoked: 0, items: [{ id: "k1", serverId: SID, userId: "u1", name: "ci", keyPrefix: "sb_ab", scopes: ["tickets:read"], lastUsedAt: null, expiresAt: null, revokedAt: null, requestCount: 3, createdAt: new Date().toISOString() }] }, blacklisted: 0, events: [{ id: "e1", createdAt: new Date().toISOString(), action: "MFA_ENABLED", actor: { id: "u1", username: "stefan" }, targetId: "u1" }] },
  "GET /api/admin/billing": { config: { provider: "discord", discord: { enabled: true, configured: true, storeUrl: "https://discord.com/application-directory/1/store" }, stripe: { purchasesEnabled: false, legacyManagement: false } }, discord: [{ id: SID, name: "T19C", plan: "premium", discordEntitlementId: "e1", discordSkuId: "s1", discordSubscriptionId: "x", discordSubscriptionStatus: 0, statusLabel: "active", discordCurrentPeriodEnd: new Date().toISOString(), premiumSince: new Date().toISOString() }], stripe: [], agencies: [], graceServers: 0, lastReconcileGrantAt: null },
  "GET /api/admin/fleet": { withToken: [{ id: SID, name: "T19C", plan: "free", planSource: null, customBotName: "T19 Bot", grantPlan: "whitelabel", accessUntil: null }], bot: { gateway: "connected", brandBots: { total: 1, ready: 1, down: 0 }, uptime: 100 } },
  "GET /api/admin/game/season": { current: { id: "S1", code: "S1", name: "Season 1 — First Light", startsAt: "2026-09-21T00:00:00Z", endsAt: "2026-12-14T00:00:00Z", companionIds: ["gold-midas", "cobalt-stellaris"], active: true, ended: false }, seasons: [{ id: "S1", code: "S1", name: "Season 1 — First Light", startsAt: "2026-09-21T00:00:00Z", endsAt: "2026-12-14T00:00:00Z", companionIds: ["gold-midas", "cobalt-stellaris"], active: true, ended: false }], catalog: [{ id: "lime-blip", name: "Blip", rarity: "common", rarityEmoji: "⚪", family: "Lime", imageUrl: "/game/companions/lime-blip-1.jpg", seasonal: false }, { id: "gold-midas", name: "Midas", rarity: "legendary", rarityEmoji: "🟡", family: "Gold", imageUrl: "/game/companions/gold-midas-1.jpg", seasonal: true }, { id: "cobalt-stellaris", name: "Stellaris", rarity: "legendary", rarityEmoji: "🟡", family: "Cobalt", imageUrl: "/game/companions/cobalt-stellaris-1.jpg", seasonal: true }] },
  "GET /api/admin/dsr/requests": { requests: [{ id: "r1", createdAt: new Date().toISOString(), action: "DSR_ERASED", targetId: "123", actor: { id: "u1", username: "stefan" }, metadata: { scope: "identity", via: "bot" } }] },
  [`GET /api/game/${SID}`]: { settings: { serverId: SID, enabled: true, xpPerMessage: 15, messageCooldownSec: 60, xpPerVoiceMinute: 5, announceChannelId: null, levelUpMessage: true, levelRoles: [{ level: 5, roleId: "700000000000000001" }], dailySparks: 50, spawnEnabled: true, spawnChannelIds: [], countingChannelId: null, triviaChannelId: null, triviaSchedule: null, questChannelId: null, questEnabled: true, battlesEnabled: true }, limits: { shopItems: 5, levelRoles: 5, activeQuests: 1, companionSlots: 1 }, isPremium: false, stats: { players: 12, totalXp: 48210, totalMessages: 3200, totalVoiceMinutes: 640, sparksInCirculation: 2100, shopItems: 1, top: [{ userId: "333333333333333333", xp: 9000, level: 12, sparks: 300, streak: 9 }] }, levelTable: [{ level: 1, xp: 100 }, { level: 5, xp: 1000 }, { level: 10, xp: 4675 }] },
  [`GET /api/game/${SID}/shop`]: [{ id: "it1", serverId: SID, name: "VIP colour", description: "30 days of the VIP colour role", priceSparks: 300, type: "ROLE", roleId: "700000000000000002", durationDays: 30, stock: null, enabled: true, sortOrder: 0, sold: 4 }],
  [`GET /api/game/${SID}/purchases`]: [{ id: "p1", userId: "333333333333333333", priceSparks: 300, expiresAt: new Date(Date.now() + 86400000 * 20).toISOString(), revokedAt: null, item: { name: "VIP colour", type: "ROLE" } }],
  [`GET /api/game/${SID}/companions`]: { season: { id: "S1", name: "Season 1 — First Light", startsAt: "2026-09-21T00:00:00Z", endsAt: "2026-12-14T00:00:00Z" }, spawns: 40, caught: 31, catalog: [{ id: "lime-blip", name: "Blip", rarity: "common", rarityLabel: "Common", rarityEmoji: "⚪", imageUrl: "/game/companions/lime-blip-1.jpg", seasonId: null, caught: 12 }, { id: "gold-midas", name: "Midas", rarity: "legendary", rarityLabel: "Legendary", rarityEmoji: "🟡", imageUrl: "/game/companions/gold-midas-1.jpg", seasonId: "S1", caught: 1 }], collectors: [{ userId: "333333333333333333", count: 4 }] },
  [`GET /api/game/${SID}/leaderboard`]: { by: "xp", rows: [{ userId: "333333333333333333", xp: 9000, level: 12, sparks: 300, seasonXp: 9000, streak: 9, messages: 500, voiceMinutes: 60 }] },
  [`GET /api/game/${SID}/quests`]: { types: [{ key: "MESSAGES", emoji: "💬", reward: 100, min: 300, max: 50000 }, { key: "POLL_VOTES", emoji: "🗳️", reward: 120, min: 15, max: 2000 }], active: [{ id: "q1", type: "MESSAGES", emoji: "💬", target: 3000, progress: 1260, rewardSparks: 100, status: "ACTIVE", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 86400000 * 4).toISOString(), channelId: "500000000000000001", messageId: null, bar: "▰▰▰▰▰▰▱▱▱▱▱▱▱▱▱▱ 42 %", contributors: [{ userId: "333333333333333333", amount: 400 }, { userId: "444444444444444444", amount: 260 }] }], history: [{ id: "q0", type: "DAILY_CLAIMS", emoji: "📅", target: 40, progress: 40, rewardSparks: 80, status: "COMPLETED", startsAt: new Date(Date.now() - 86400000 * 14).toISOString(), endsAt: new Date(Date.now() - 86400000 * 7).toISOString(), bar: "▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰▰ 100 %", contributors: 12 }] },
  [`GET /api/game/${SID}/minigames`]: { counting: { channelId: "500000000000000002", current: 87, high: 312 }, trivia: { channelId: "500000000000000003", schedule: "weekly", rounds: 9, recent: [{ id: "r1", source: "BANK", question: "What is the capital of Australia?", winnerId: "333333333333333333", createdAt: new Date().toISOString(), closedAt: new Date().toISOString(), answers: 6 }, { id: "r2", source: "KB", question: "Which knowledge-base article answers this? “Refunds are processed within 14 days…”", winnerId: null, createdAt: new Date(Date.now() - 86400000).toISOString(), closedAt: new Date(Date.now() - 86400000).toISOString(), answers: 3 }], winners: [{ userId: "333333333333333333", wins: 4 }] } },
  "GET /api/auth/mfa/status": { enabled: false, enabledAt: null, required: false, enrollmentRequired: false, verifiedInSession: false, backupCodesLeft: 0, issuer: "Supreme Bot" },
  [`GET /api/servers/${SID}`]: {
    id: SID, name: "T19C", icon: null, plan: "whitelabel", isPremium: true, hasWhiteLabel: true,
    welcomerEnabled: true, welcomerChannelId: "222222222222222222", welcomerMessage: "Здравей {user}!",
    welcomerEmbedColor: "#8fe600", welcomerDmEnabled: false, welcomerDmMessage: "",
    autoroleIds: [roles[5].id], autoroleBotIds: [], language: "en",
    // 3.17.0: списъкът с хора се рисува — дългото име трябва да се побира.
    roundRobinEnabled: true, roundRobinStaffIds: ["333333333333333333", "444444444444444444"], archiveRetentionDays: 30,
    _count: { tickets: 42, panels: 3, forms: 2 },
  },
  "GET /api/servers": [{ id: SID, name: "T19C", icon: null, botAdded: true, isPremium: true }],
  [`GET /api/servers/${SID}/stats`]: { ticketCount: 42, openTickets: 3, applications: 7, closedThisWeek: 5 },
  // v53 — имената на членовете (страницата „Игра“): дълги имена нарочно — проверка за прелив.
  [`GET /api/servers/${SID}/member-names`]: { members: { "333333333333333333": "Стефан „Бобовдолчанина“ Костадинов", "444444444444444444": "ivan_the_collector_2026" } },
  // 3.20.0 — временни роли: дълго име, изтрита роля, просрочена с причина, непотвърдена.
  [`GET /api/temp-roles/${SID}`]: { limit: 2000, maxHours: 8760, items: [
    { id: "tr1", userId: "333333333333333333", roleId: roles[5].id, grantedById: "444444444444444444", expiresAt: new Date(Date.now() + 3_600_000 * 51).toISOString(), applied: true, lastError: null },
    { id: "tr2", userId: "444444444444444444", roleId: roles[4].id, grantedById: "333333333333333333", expiresAt: new Date(Date.now() + 60_000 * 312).toISOString(), applied: true, lastError: null },
    { id: "tr3", userId: "555555555555555555", roleId: "799999999999999999", grantedById: null, expiresAt: new Date(Date.now() + 3_600_000 * 700).toISOString(), applied: false, lastError: null },
    { id: "tr4", userId: "444444444444444444", roleId: roles[5].id, grantedById: "333333333333333333", expiresAt: new Date(Date.now() - 60_000 * 9).toISOString(), applied: true, lastError: "ROLE_ABOVE_BOT" },
  ] },
  [`GET /api/servers/${SID}/directory`]: {
    ok: true,
    categories: [
      { id: "331", name: "TICKETS", position: 0, canCreate: true },
      { id: "332", name: "APPLICATIONS", position: 1, canCreate: true },
      { id: "333", name: "STAFF ONLY", position: 2, canCreate: false },
    ],
    text: [
      { id: "222222222222222222", name: "welcome", position: 0, parentId: null, canSend: true },
      { id: "223", name: "general", position: 1, parentId: null, canSend: true },
      { id: "224", name: "announcements", position: 2, parentId: null, canSend: false },
    ],
    roles,
  },
  "GET /api/status": {
    status: "operational", timestamp: new Date(0).toISOString(),
    services: { api: { status: "operational", uptime: 3600 }, database: { status: "operational", latencyMs: 2 },
      bot: { status: "operational", latencyMs: 8 }, cache: { status: "operational", latencyMs: 2 } },
    uptime: 3600,
  },
  [`GET /api/analytics/${SID}/dashboard`]: {
    kpis: { ticketsOpened: { value: 12, deltaPct: 8 }, ticketsClosed: { value: 10, deltaPct: -3 },
      avgFirstResponseMin: 7, applications: { value: 4, deltaPct: 0 } },
    // Формата = routes/analytics.js GET /:serverId/dashboard (сверено 24.09.2026).
    // Старият fixture носеше `series: { tickets }` (обект) и `topPanels` — таблото
    // чупеше с „e.map is not a function“ в САМАТА проверка, невидимо, защото
    // гейтът не гледаше екрана на ErrorBoundary.
    days: 14,
    live: { pendingApplications: 1, openTickets: 3, claimedTickets: 1 },
    series: Array.from({ length: 14 }, (_, i) => ({ day: `2026-08-${String(i + 1).padStart(2, "0")}`, opened: (i * 7) % 5, closed: (i * 3) % 4 })),
    distribution: [{ label: "Support", value: 9 }, { label: "Reports", value: 3 }],
    recentTickets: [],
    satisfaction: { avg: 4.6, count: 5 },
  },
  [`GET /api/panels/${SID}`]: [
    { id: "p1", name: "Support", title: "Отвори тикет", buttons: [], supportRoleIds: [roles[2].id], published: true },
  ],
  [`GET /api/forms/${SID}`]: [
    { id: "f1", name: "Staff Application", isApplication: true, questions: [], acceptRoleIds: [], denyRoleIds: [],
      removeRoleIds: [], managerRoleIds: [], pingRoleIds: [], published: true },
    // Формата от снимката на собственика (iPad, 16.12.2026): описанието се смачкваше до една
    // дума на ред. Стои тук, за да хваща проверката за смачкан текст точно този случай.
    { id: "f2", name: "NLR Police Complaint", isApplication: false, description: "Ако искате да се оплачете от полицията това е мястото.",
      questions: [{ id: "q1", label: "Какво е вашето оплакване към полицията?", type: "paragraph", required: true, branches: {} }],
      acceptRoleIds: [], denyRoleIds: [], removeRoleIds: [], managerRoleIds: [], pingRoleIds: [], published: true },
  ],
  // Два тикета (отворен и поет) — за да има бутон „Управлявай“ и дълги имена за прелива.
  [`GET /api/tickets/${SID}`]: { total: 2, tickets: [
    { id: "tk000000000000000000000001", number: 41, status: "OPEN", priority: "HIGH", createdAt: new Date().toISOString(), panelId: "p1", panel: { name: "Общи въпроси и поддръжка на играчи" }, creator: { username: "a-very-long-username-that-should-wrap", avatar: null }, assignee: null, archiveUrl: null },
    { id: "tk000000000000000000000002", number: 42, status: "CLAIMED", priority: "URGENT", createdAt: new Date().toISOString(), panelId: "p1", panel: { name: "Плащания" }, creator: { username: "ivan", avatar: null }, assignee: { username: "maria" }, archiveUrl: null },
  ] },
  // 3.24.0 — друга категория: дълги бележки и никой, който да управлява (остават в прозореца).
  [`POST /api/tickets/${SID}/tk000000000000000000000001/category`]: { ok: true, teamRoleIds: [], warnings: ["people", "private", "partial"] },
  // v52 — канал-стръв (секцията на страница Verification); вътрешният път е /honeypot.
  [`GET /api/honeypot/${SID}`]: { enabled: true, channelId: "223", action: "softban", logChannelId: "224", dmUser: true, warningMessageId: "1", caughtCount: 17, lastCaughtAt: new Date().toISOString() },
  [`GET /api/reactionroles/${SID}`]: [],
  // Истинският каталог на бекенда (същият, който /help ползва) — без него
  // страницата „Commands“ в таблото се снимаше празна (визуален одит 25.09.2026).
  "GET /api/automation/commands-catalog": (await import("../../backend/src/data/commandsCatalog.js")).COMMAND_CATALOG,
  // v51 — админ конзолата: списъци със страници, играта, поддръжката, ботовете.
  "GET /api/admin/users": { total: 120, page: 1, limit: 50, users: [
    { id: "222222222222222222", username: "maria", discriminator: "0", avatar: null, globalRole: "USER", isBlacklisted: true, blacklistReason: "Spam in tickets", blacklistedAt: new Date().toISOString(), blacklistedUntil: new Date(Date.now() + 7 * 864e5).toISOString(), language: "bg", createdAt: new Date().toISOString(), _count: { tickets: 4, applications: 1, serverMembers: 2 } },
    { id: "333333333333333333", username: "a-very-long-username-that-should-wrap", discriminator: "0", avatar: null, globalRole: "SUPPORT_STAFF", isBlacklisted: false, blacklistReason: null, blacklistedAt: null, blacklistedUntil: null, language: "en", createdAt: new Date().toISOString(), _count: { tickets: 0, applications: 0, serverMembers: 1 } },
  ] },
  "GET /api/admin/servers": { total: 140, page: 1, limit: 50, servers: [
    { id: SID, name: "T19C", icon: null, plan: "free", planSource: null, isPremium: true, grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 86400000 * 30).toISOString(), createdAt: new Date().toISOString(), _count: { tickets: 3, panels: 1, forms: 1, members: 5 } },
    { id: "444444444444444444", name: "Free community with a long name", icon: null, plan: "free", planSource: null, isPremium: false, grantPlan: null, createdAt: new Date().toISOString(), _count: { tickets: 0, panels: 0, forms: 0, members: 1 } },
  ] },
  "GET /api/admin/payments": { payments: [], total: 0, collectedThisMonth: 0, page: 1, limit: 100 },
  "GET /api/admin/audit-logs": { total: 250, page: 1, limit: 100, logs: [
    { id: "a1", createdAt: new Date().toISOString(), action: "GAME_MEMBER_ADJUSTED", actorId: "u1", actor: { id: "u1", username: "stefan", avatar: null }, serverId: SID, targetId: "222222222222222222", metadata: { xpDelta: 100, sparksDelta: -20, reason: "refund" } },
  ] },
  "GET /api/admin/fleet/bots": { botReachable: true, botError: null, bots: [
    { id: SID, name: "T19C", plan: "whitelabel", planSource: "discord", customBotName: "T19 Bot", customBotAvatar: null, customBotPausedAt: null, grantPlan: null, accessUntil: null, live: { ready: true, tag: "T19 Bot#0001", applicationId: "1", ping: 42, readySince: new Date().toISOString() } },
    { id: "444444444444444444", name: "Paused brand", plan: "free", planSource: null, customBotName: null, customBotAvatar: null, customBotPausedAt: new Date().toISOString(), grantPlan: "whitelabel", accessUntil: null, live: null },
  ] },
  "GET /api/admin/game/servers/": { server: { id: SID, name: "T19C" }, total: 60, page: 1, limit: 25, members: [
    { userId: "222222222222222222", username: "maria", xp: 12450, level: 14, seasonXp: 3000, sparks: 870, streak: 6, messages: 400, voiceMinutes: 120, activeCompanionId: null, updatedAt: new Date().toISOString(), companions: 3, levelFromXp: 14 },
    { userId: "333333333333333333", username: null, xp: 90, level: 0, seasonXp: 90, sparks: 5, streak: 0, messages: 6, voiceMinutes: 0, activeCompanionId: null, updatedAt: new Date().toISOString(), companions: 0, levelFromXp: 0 },
  ] },
  "GET /api/admin/support/tickets": { total: 80, page: 1, limit: 25, tickets: [
    { id: "ckt1", serverId: SID, number: 142, status: "OPEN", priority: "NORMAL", channelId: "1", closedAt: null, closeReason: null, createdAt: new Date().toISOString(), lastActivityAt: new Date().toISOString(), hasTranscript: false, server: { name: "T19C" }, creator: { id: "222222222222222222", username: "maria" }, assignee: null, panel: { id: "p1", name: "Support" }, _count: { messages: 12 } },
    { id: "ckt2", serverId: SID, number: 141, status: "CLOSED", priority: "NORMAL", channelId: null, closedAt: new Date().toISOString(), closeReason: "Solved", createdAt: new Date().toISOString(), lastActivityAt: new Date().toISOString(), hasTranscript: true, server: { name: "T19C" }, creator: { id: "333333333333333333", username: "ivan" }, assignee: null, panel: null, _count: { messages: 4 } },
  ] },
  "GET /api/admin/support/panels": { total: 1, page: 1, limit: 25, panels: [{ id: "p1", serverId: SID, name: "Support", channelId: "1", messageId: "2", createdAt: new Date().toISOString(), server: { name: "T19C" }, _count: { tickets: 12 } }] },
  "GET /api/admin/support/forms": { total: 1, page: 1, limit: 25, forms: [{ id: "f1", serverId: SID, name: "Staff Application", createdAt: new Date().toISOString(), server: { name: "T19C" }, _count: { questions: 6, applications: 3 } }] },
  // v57 Резервни копия — дълги имена нарочно: прелив на телефон се хваща точно с тях.
  [`GET /api/backups/server/${SID}/cbk000000000000000000000001`]: { backup: { id: "cbk000000000000000000000001" }, summary: {
    tree: [{ id: "500000000000000010", name: "Общи разговори и обявления на общността", channels: [{ id: "500000000000000020", name: "общ-чат-за-всички-членове-на-сървъра", type: 0 }, { id: "500000000000000021", name: "Гласов", type: 2 }] }],
    uncategorized: [{ id: "500000000000000022", name: "правила", type: 0 }],
    roles: [{ id: "500000000000000001", name: "Администратор на сървъра", color: 16711680 }, { id: "500000000000000002", name: "Член", color: 0 }] } },
  [`GET /api/backups/server/${SID}`]: {
    backups: [
      { id: "cbk000000000000000000000001", serverId: SID, guildName: "T19C", kind: "MANUAL", createdBy: "u1", roleCount: 24, categoryCount: 6, channelCount: 41, sizeBytes: 18000, expiresAt: null, createdAt: new Date().toISOString() },
      { id: "cbk000000000000000000000002", serverId: SID, guildName: "T19C", kind: "AUTO", createdBy: null, roleCount: 24, categoryCount: 6, channelCount: 40, sizeBytes: 17800, expiresAt: null, createdAt: new Date(Date.now() - 86400000).toISOString() },
    ],
    limits: { manual: 25, autoKeep: 7, autoEveryDays: 1 }, usage: { manual: 1, auto: 1 },
    lastRestore: { id: "crs000000000000000000000001", status: "DONE", mode: "SAME", counts: { planned: { roles: 3, channels: 9 }, rolesCreated: 3, channelsCreated: 8, failed: 1 }, warnings: [{ kind: "channel", name: "новини-и-съобщения-от-екипа", code: "TYPE_FALLBACK" }], createdAt: new Date().toISOString(), startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() },
  },
  "GET /api/backups/mine": { servers: [
    { serverId: "999999999999999999", name: "Стар сървър, който беше изтрит миналата седмица", botPresent: false, backups: [
      { id: "cbk000000000000000000000009", serverId: "999999999999999999", guildName: "Стар сървър", kind: "AUTO", roleCount: 30, categoryCount: 8, channelCount: 52, sizeBytes: 20000, expiresAt: new Date(Date.now() + 80 * 86400000).toISOString(), createdAt: new Date(Date.now() - 7 * 86400000).toISOString() },
    ] },
    { serverId: SID, name: "T19C", botPresent: true, backups: [
      { id: "cbk000000000000000000000001", serverId: SID, guildName: "T19C", kind: "MANUAL", roleCount: 24, categoryCount: 6, channelCount: 41, sizeBytes: 18000, expiresAt: null, createdAt: new Date().toISOString() },
    ] },
  ] },
  [`GET /api/billing/config`]: { provider: "discord", discord: { enabled: true, configured: true, applicationId: "app", storeUrl: "https://discord.com/application-directory/app/store", plans: { premium: { label: "Premium", monthlyEur: "4.99", skuId: "s1", url: "https://discord.com/application-directory/app/store/s1" }, whitelabel: { label: "White-label", monthlyEur: "9.99", skuId: "s2", url: "https://discord.com/application-directory/app/store/s2" } } }, stripe: { purchasesEnabled: false, legacyManagement: false } },
  [`GET /api/billing/${SID}`]: { provider: "discord", isPremium: true, plan: "whitelabel", source: "grant", grant: { plan: "whitelabel", until: new Date(Date.now() + 86400000 * 30).toISOString(), reason: "agency_ended" }, discord: {}, stripe: { legacy: false, portalAvailable: false } },
};

// MP_DEBUG=1 печата коя заявка кой fixture получава (точно / по префикс / празно).
const DEBUG = process.env.MP_DEBUG === "1";
function fixtureFor(method, path) {
  const key = `${method} ${path}`;
  if (FIX[key]) { if (DEBUG) console.log(`    · ${key} → точен`); return FIX[key]; }
  for (const [k, v] of Object.entries(FIX)) {
    const [m, p] = k.split(" ");
    if (m === method && path.startsWith(p)) { if (DEBUG) console.log(`    · ${key} → ПРЕФИКС ${k}`); return v; }
  }
  if (DEBUG) console.log(`    · ${key} → празно (${method === "GET" ? "[]" : "{ok}"})`);
  return method === "GET" ? [] : { ok: true };
}

// Какво отговаря „сървърът“ само за текущата сцена: { "GET /api/…": { status, delay } }.
let OVERRIDE = {};
/** Чака условието до 5 s; иначе сцената пада с името на това, което не е станало. */
async function expectState(check, what) {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error(`не стана: ${what}`);
}

// ─── Обхватът: какво се отваря и какво се прави там ─────────────────────────
const PAGES = [
  { path: "/", name: "login" },
  { path: "/bg", name: "landing-bg" },
  { path: "/status", name: "status" },
  { path: "/privacy", name: "privacy-policy" },
  { path: "/dpa", name: "dpa" },
  { path: "/dashboard/privacy-settings", name: "privacy-settings" },
  { path: "/commands", name: "commands-public" },
  { path: "/features", name: "features-hub" },
  { path: "/features/discord-ticket-system", name: "features-tickets" },
  // Ръководствата за клиенти (12.11.2026): списъкът и най-дългата страница с таблица и код.
  { path: "/docs", name: "docs-hub" },
  { path: "/docs/getting-started", name: "docs-getting-started" },
  { path: "/docs/webhooks-and-api", name: "docs-webhooks-api" },
  { path: `/dashboard/${SID}`, name: "overview" },
  { path: `/dashboard/${SID}/settings`, name: "settings" },
  { path: `/dashboard/${SID}/forms`, name: "forms" },
  { path: `/dashboard/${SID}/panels`, name: "panels" },
  // Менюто по задачи (12.11.2026): „Автоматизация“ е разделена, а стръвта,
  // дневникът и посрещането имат свои страници. Разделите се отварят по адрес
  // (?tab=…) — така се проверява и самата връзка към раздел.
  { path: `/dashboard/${SID}/polls`, name: "polls" },
  { path: `/dashboard/${SID}/polls?tab=giveaways`, name: "polls-giveaways" },
  { path: `/dashboard/${SID}/messages`, name: "messages" },
  { path: `/dashboard/${SID}/messages?tab=scheduled`, name: "messages-scheduled" },
  { path: `/dashboard/${SID}/welcome`, name: "welcome" },
  { path: `/dashboard/${SID}/welcome?tab=autoroles`, name: "welcome-autoroles" },
  { path: `/dashboard/${SID}/welcome?tab=role-saver`, name: "welcome-role-saver" },
  { path: `/dashboard/${SID}/welcome?tab=reaction-roles`, name: "welcome-reaction-roles" },
  { path: `/dashboard/${SID}/temp-roles`, name: "temp-roles" },
  { path: `/dashboard/${SID}/temp-roles`, name: "temp-roles-give", click: `^${DICT["temp.give"]}$` },
  { path: `/dashboard/${SID}/bait`, name: "bait" },
  { path: `/dashboard/${SID}/activity-log`, name: "activity-log" },
  { path: `/dashboard/${SID}/backups`, name: "backups" },
  { path: `/dashboard/${SID}/backups`, name: "backups-open", click: BACKUP_VIEW },
  // Редакторите с избора „Банер в Discord“ (Токсична броня, 28.11.2026).
  { path: `/dashboard/${SID}/panels`, name: "panels-editor", click: `^${DICT["panels.new"]}$` },
  // v60 — настройките на тикета са във формата: нова тикет-форма показва всички секции.
  { path: `/dashboard/${SID}/forms`, name: "forms-editor", click: `^${DICT["forms.new"]}$` },
  { path: `/dashboard/${SID}/verification`, name: "verification-editor", click: `^${DICT["panels.new"]}$` },
  { path: "/dashboard/backups", name: "my-backups" },
  // Старият адрес трябва да отвори новата страница, не „404“.
  { path: `/dashboard/${SID}/automation`, name: "automation-moved" },
  { path: `/dashboard/${SID}/game`, name: "game" },
  // Останалите пет раздела на играта — дотогава проверката виждаше само „Обзор“
  // (одит 25.09.2026). `tab` = видимото име; кликът е като на потребител.
  { path: `/dashboard/${SID}/game`, name: "game-levels", tab: GAME_TAB("levels") },
  { path: `/dashboard/${SID}/game`, name: "game-shop", tab: GAME_TAB("shop") },
  { path: `/dashboard/${SID}/game`, name: "game-leaderboard", tab: GAME_TAB("leaderboard") },
  { path: `/dashboard/${SID}/game`, name: "game-companions", tab: GAME_TAB("companions") },
  { path: `/dashboard/${SID}/game`, name: "game-quests", tab: GAME_TAB("quests") },
  { path: `/dashboard/${SID}/tickets`, name: "tickets" },
  { path: `/dashboard/${SID}/tickets`, name: "tickets-manage", click: TICKET_MANAGE },
  // 3.24.0 — местене в категория: бележките на бота се четат в самия прозорец.
  { path: `/dashboard/${SID}/tickets`, name: "tickets-category", click: TICKET_MANAGE, after: async (page) => {
    await page.locator("#tm-category").selectOption("331");
    await page.getByRole("button", { name: DICT["tickets.manage.categorySave"], exact: true }).last().click();
    // Веднъж, в самия прозорец; известието над него е плътно (3.24.1 — беше текст върху текст).
    await page.getByRole("dialog").getByText(DICT["tickets.manage.categoryNoTeam"]).waitFor({ timeout: 5000 });
    if (await page.getByText(DICT["tickets.manage.categoryNoTeam"], { exact: false }).count() !== 1) throw new Error("бележката се показва два пъти");
    const bg = await page.getByRole("status").filter({ hasText: DICT["tickets.manage.categoryMoved"] }).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    if (!/^rgb\(/.test(bg)) throw new Error(`известието е прозрачно: ${bg}`);
  } },
  // 3.24.0 — „Приоритет и роли“ във формата, отворена.
  { path: `/dashboard/${SID}/forms`, name: "forms-priority", click: `^${DICT["forms.new"]}$`, after: async (page) => {
    await page.locator("summary", { hasText: DICT["panels.sec.priorityRoles"] }).click();
    await page.getByText(DICT["panels.prio.intro"]).scrollIntoViewIfNeeded({ timeout: 5000 });
    // 3.25.0 — по една категория на приоритет; избраната остава, другите са „не мести“.
    const pick = page.getByLabel(new RegExp(`^${DICT["panels.prio.moveTo"]}`));
    if (await pick.count() !== 4) throw new Error(`категории: ${await pick.count()} вместо 4`);
    await pick.first().selectOption("331");
    await expectState(async () => (await pick.first().inputValue()) === "331" && (await pick.nth(1).inputValue()) === "", "категорията е избрана само за първия приоритет");
    await pick.first().scrollIntoViewIfNeeded();
  } },
  // 3.25.0 — приоритет с категория: прозорецът казва, че тикетът е преместен, или защо не е.
  ...[
    ["tickets-priority-moved", { ok: true, teamRoleIds: [], warnings: ["private"] }, "tickets.manage.priorityMoved", "tickets.manage.warn.private"],
    ["tickets-priority-stayed", { ok: false, code: "CATEGORY_FULL" }, "tickets.manage.prioritySaved", "tickets.manage.categoryFull"],
  ].map(([name, move, toast, note]) => ({ path: `/dashboard/${SID}/tickets`, name, click: TICKET_MANAGE,
    override: { [`PATCH /api/tickets/${SID}/tk000000000000000000000001/priority`]: { body: { priority: "URGENT", move } } },
    after: async (page) => {
      await page.locator("#tm-priority").selectOption("URGENT");
      await page.getByRole("button", { name: DICT["tickets.manage.savePriority"], exact: true }).click();
      await page.getByRole("status").filter({ hasText: DICT[toast] }).first().waitFor({ timeout: 5000 });
      await page.getByRole("dialog").getByText(DICT[note], { exact: false }).waitFor({ timeout: 5000 });
    } })),
  // 3.24.1 — записаният приоритет се помни: след HIGH → LOW старият HIGH пак може да се избере и запише.
  { path: `/dashboard/${SID}/tickets`, name: "tickets-priority-back", click: TICKET_MANAGE, after: async (page) => {
    const save = page.getByRole("button", { name: DICT["tickets.manage.savePriority"], exact: true });
    for (const level of ["LOW", "HIGH"]) {
      await page.locator("#tm-priority").selectOption(level);
      await expectState(() => save.isEnabled(), `„Запази“ е активно за ${level}`);
      await save.click();
      await expectState(async () => !(await save.isEnabled()), `${level} е записан`);
    }
  } },
  // 3.24.1 — бавно местене: човекът затваря и отваря друг тикет; отговорът не затваря новия прозорец,
  // а бележките на бота се казват.
  { path: `/dashboard/${SID}/tickets`, name: "tickets-late-answer", click: TICKET_MANAGE,
    override: { [`POST /api/tickets/${SID}/tk000000000000000000000001/category`]: { delay: 1500 } },
    after: async (page) => {
      await page.locator("#tm-category").selectOption("331");
      await page.getByRole("button", { name: DICT["tickets.manage.categorySave"], exact: true }).last().click();
      await page.getByRole("dialog").getByRole("button", { name: DICT["common.close"], exact: true }).last().click();
      await page.getByRole("button", { name: new RegExp(TICKET_MANAGE) }).nth(1).click();
      await page.getByText(DICT["tickets.manage.categoryNoTeam"], { exact: false }).first().waitFor({ timeout: 6000 });
      await expectState(async () => /0042/.test(await page.getByRole("dialog").first().innerText()), "прозорецът на втория тикет е отворен");
    } },
  // 3.24.1 — провалена заявка казва „не се зареди“, никога „нямаш нищо“; „Опитай пак“ връща екрана.
  ...[
    [`/dashboard/${SID}`, "overview", `GET /api/servers/${SID}`, "overview.notSetup.title"],
    [`/dashboard/${SID}`, "overview-numbers", `GET /api/analytics/${SID}/dashboard`, "overview.recentTickets.empty"],
    [`/dashboard/${SID}/forms`, "forms", `GET /api/forms/${SID}`, "forms.empty.title"],
    [`/dashboard/${SID}/panels`, "panels", `GET /api/panels/${SID}`, "panels.empty.title"],
    [`/dashboard/${SID}/bait`, "bait", `GET /api/honeypot/${SID}`, null],
    [`/dashboard/${SID}/verification`, "verification", `GET /api/verification/${SID}`, "verify.empty.body"],
    [`/dashboard/${SID}/apikeys`, "apikeys", `GET /api/apikeys/${SID}/api-keys`, "apikeys.empty.title"],
    ["/dashboard/security", "security", "GET /api/auth/mfa/status", "security.statusDisabled"],
  ].map(([path, name, key, lie]) => ({ path, name: `${name}-load-failed`, override: { [key]: { status: 500 } }, after: async (page) => {
    const alert = page.getByRole("alert").filter({ hasText: DICT["common.loadFailed"] });
    await alert.first().waitFor({ timeout: 8000 });
    if (lie && await page.getByText(DICT[lie]).count()) throw new Error(`показа „${DICT[lie]}“ при провалена заявка`);
    OVERRIDE = {};
    await alert.first().getByRole("button", { name: DICT["common.retry"] }).click();
    await alert.first().waitFor({ state: "detached", timeout: 8000 });
  } })),
  // 3.24.1 — без интернет: „Опитай пак“ пак казва „не се зареди“, а не „нямаш форми“; връзката се върне → зарежда сама.
  { path: `/dashboard/${SID}/forms`, name: "forms-offline", override: { [`GET /api/forms/${SID}`]: { status: 500 } }, after: async (page) => {
    const alert = page.getByRole("alert").filter({ hasText: DICT["common.loadFailed"] }).first();
    await alert.waitFor({ timeout: 8000 });
    await page.context().setOffline(true);
    try {
      await alert.getByRole("button", { name: DICT["common.retry"] }).click();
      await page.waitForTimeout(2500);
      if (await page.getByText(DICT["forms.empty.title"]).count()) throw new Error("без интернет показа „няма форми“");
      await alert.waitFor({ timeout: 4000 });
      OVERRIDE = {};
    } finally { await page.context().setOffline(false); }
    await alert.waitFor({ state: "detached", timeout: 8000 });
  } },
  // 3.24.1 — без достъп до сървъра: причината, без бутон, който не може да помогне.
  { path: `/dashboard/${SID}`, name: "overview-no-access", override: { [`GET /api/servers/${SID}`]: { status: 403 } }, after: async (page) => {
    await page.getByText(DICT["overview.noAccess.title"]).waitFor({ timeout: 8000 });
    if (await page.locator("main").getByRole("button", { name: DICT["common.retry"] }).count()) throw new Error("предлага нов опит при липсващ достъп");
  } },
  { path: "/dashboard/admin?tab=users", name: "admin-users-load-failed", override: { "GET /api/admin/users": { status: 500 } }, after: async (page) => {
    await page.getByRole("alert").filter({ hasText: "Could not load this tab" }).waitFor({ timeout: 8000 });
  } },
  { path: "/status", name: "status-load-failed", override: { "GET /api/status": { status: 500 } }, after: async (page) => {
    await page.getByText("The status service did not respond", { exact: false }).waitFor({ timeout: 8000 });
    if (await page.getByText("All systems operational").count()) throw new Error("твърди, че всичко работи, без отговор от услугата");
  } },
  { path: `/dashboard/${SID}/premium`, name: "premium" },
  { path: `/dashboard/${SID}/verification`, name: "verification" },
  { path: `/dashboard/${SID}/webhooks`, name: "webhooks" },
  { path: `/dashboard/${SID}/kb`, name: "kb" },
  { path: `/dashboard/${SID}/analytics`, name: "analytics" },
  { path: `/dashboard/${SID}/apikeys`, name: "apikeys" },
  { path: `/dashboard/${SID}/applications`, name: "applications" },
  { path: `/dashboard/${SID}/commands`, name: "commands" },
  { path: "/dashboard/security", name: "security" },
  { path: "/dashboard/admin?tab=system", name: "admin-system" },
  { path: "/dashboard/admin?tab=security", name: "admin-security" },
  { path: "/dashboard/admin?tab=billing", name: "admin-billing" },
  { path: "/dashboard/admin?tab=fleet", name: "admin-fleet" },
  { path: "/dashboard/admin?tab=compliance", name: "admin-compliance" },
  { path: "/dashboard/admin?tab=season", name: "admin-season" },
  // v51 — табовете, които досега изобщо не се обхождаха, + новите.
  { path: "/dashboard/admin?tab=users", name: "admin-users" },
  { path: "/dashboard/admin?tab=servers", name: "admin-servers" },
  { path: "/dashboard/admin?tab=payments", name: "admin-payments" },
  { path: "/dashboard/admin?tab=audit", name: "admin-audit" },
  { path: "/dashboard/admin?tab=game", name: "admin-game", click: "T19C" },
  { path: "/dashboard/admin?tab=support", name: "admin-support" },
  { path: "/dashboard/admin?tab=support", name: "admin-support-forms", tab: "Forms" },
];

// ─── Достъпност: axe-core върху РЕАЛНО рендерираните страници ───────────────
// ЗАЩО ТУК, а не с regex по JSX (одит етап 8, 12.08.2026): опитах да намеря
// полета без достъпно име чрез търсене в изходния код и парсерът сгреши ТРИ
// пъти (вложени скоби в JSX атрибути, преливане в съседен елемент). Изводът е,
// че въпросът „има ли това поле достъпно име" се решава върху ДЪРВОТО, не
// върху текста — а дървото го има точно тук, вече рендерирано.
// EAA/EN 301 549 прави това правно изискване, не козметика.
const AXE_SRC = readFileSync(new URL("../node_modules/axe-core/axe.min.js", import.meta.url), "utf8");

const failures = [];
const note = (ok, msg) => { console.log(`  ${ok ? "✓" : "✗"} ${msg}`); if (!ok) failures.push(msg); };
// Снимките са за човешко око, не критерий на гейта. `page.screenshot` чака
// document.fonts.ready и понякога виси („waiting for fonts to load“) — неуловената
// грешка убиваше ЦЕЛИЯ скрипт насред обиколката (одит 25.09.2026). Сега: ограничено
// чакане на шрифтовете, после снимка; провал = предупреждение, не срив и не ✗.
async function shot(page, file) {
  await page.evaluate(() => Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 3000))])).catch(() => {});
  await page.screenshot({ path: file, timeout: 15_000 }).catch((e) => console.log(`  · снимката ${file.split("/").pop()} пропусната (${e.message.split("\n")[0]})`));
}

// ─── Матрицата от устройства ────────────────────────────────────────────────
// Собственикът, снимка от iPad 16.12.2026: „The tablet UI is kinda buggy“, после „optimize the
// interface for all kinds of devices and resolutions. We can't fall on stuff like this“. До
// 3.15.0 тук имаше два размера — 390 и 1280; всичко между тях (таблетите, където md:/lg:
// точките се разминават), под тях (малък телефон) и над тях (широк монитор) не се мереше и
// формите се смачкваха до една дума на ред при зелен гейт. Сега всяка точка на прекъсване
// има изглед от двете си страни. `touch` = пръст (докосване вместо посочване).
//   phone-small 320 — най-тесният още продаван Android/iPhone SE 1;  mobile 390 — iPhone 14;
//   phone-landscape 844×390 — нисък екран (модали, фиксирани ленти);  tablet-mini 744 — iPad
//   mini портрет (между sm и md);  tablet-portrait 820 — iPad 10/Air;  tablet-pro 1024 — точно
//   на lg (менюто става постоянно);  tablet-landscape 1180;  desktop 1280;  laptop 1366×768 —
//   най-честият лаптоп;  wide 1920;  ultrawide 2560 — съдържанието не бива да се разлива.
const VIEWS = [
  { tag: "phone-small", viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true },
  { tag: "mobile", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { tag: "phone-landscape", viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
  { tag: "tablet-mini", viewport: { width: 744, height: 1133 }, isMobile: true, hasTouch: true },
  { tag: "tablet-portrait", viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true },
  { tag: "tablet-pro", viewport: { width: 1024, height: 1366 }, isMobile: true, hasTouch: true },
  { tag: "tablet-landscape", viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true },
  // MP_TALL=2600 — висок десктоп за ПРЕГЛЕД на цяла страница на една снимка (таблото скролира
  // вътре в <main>, затова fullPage не помага). Гейтът върви без него, на 800.
  { tag: "desktop", viewport: { width: 1280, height: Number(process.env.MP_TALL) || 800 } },
  { tag: "laptop", viewport: { width: 1366, height: 768 } },
  { tag: "wide", viewport: { width: 1920, height: 1080 } },
  { tag: "ultrawide", viewport: { width: 2560, height: 1440 } },
];
// MP_VIEWS=tablet-landscape,mobile — само тези изгледи (диагностика или дъщерен процес).
const VIEWS_ONLY = (process.env.MP_VIEWS || "").split(",").filter(Boolean);
const unknownViews = VIEWS_ONLY.filter((v) => !VIEWS.some((x) => x.tag === v));
if (unknownViews.length) { console.error(`✗ непознат изглед: ${unknownViews.join(", ")} (има: ${VIEWS.map((v) => v.tag).join(", ")})`); process.exit(2); }

// Без MP_VIEWS — пълната матрица, по един дъщерен процес на изглед, MP_JOBS наведнъж (по
// подразбиране до 4). Последователно 11 изгледа са ~30 минути на език; паралелно — колкото
// най-бавният плюс опашката. Изходът на всеки изглед се печата цял, щом той приключи, за да не
// се смесват редовете; кодът на излизане е най-лошият от всички (2 = неизмерено > 1 = провал).
if (!VIEWS_ONLY.length && process.env.MP_SERIAL !== "1") {
  const { spawn } = await import("node:child_process");
  const { availableParallelism, cpus } = await import("node:os");
  const jobs = Math.max(1, Number(process.env.MP_JOBS) || Math.min(4, availableParallelism?.() || cpus().length));
  console.log(`mobile-proof: ${VIEWS.length} изгледа, ${jobs} наведнъж (MP_LANG=${process.env.MP_LANG || "en"})`);
  const queue = [...VIEWS];
  let worst = 0;
  const failed = [];
  // Увиснал изглед (Chromium, страница) не бива да държи гейта вечно: след MP_CHILD_TIMEOUT_MS
  // (по подразбиране 30 мин) детето се убива с цялата си група (и браузъра) и броим провал.
  // Всяко дете е в своя група процеси, затова Ctrl+C/SIGTERM на родителя се препраща ръчно —
  // иначе остават сираци Chromium (ревю на Кодаджията, 16.12.2026).
  const CHILD_MS = Number(process.env.MP_CHILD_TIMEOUT_MS) || 30 * 60_000;
  const live = new Set();
  const killTree = (child) => {
    try { process.kill(-child.pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch { /* вече го няма */ } }
  };
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => { for (const c of live) killTree(c); console.error(`\n✗ mobile-proof: прекъснат (${sig})`); process.exit(2); });
  }
  const runOne = (view) => new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, MP_VIEWS: view.tag }, stdio: ["ignore", "pipe", "pipe"], detached: true,
    });
    live.add(child);
    let out = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, CHILD_MS);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      live.delete(child);
      process.stdout.write(out);
      if (timedOut) console.error(`  ✗ ${view.tag}: не приключи за ${Math.round(CHILD_MS / 60_000)} мин — спрян`);
      if (code !== 0 || timedOut) failed.push(`${view.tag} (${timedOut ? "увисна" : code === null ? `сигнал ${signal}` : `код ${code}`})`);
      worst = Math.max(worst, code === 2 ? 2 : code === 0 && !timedOut ? 0 : 1);
      resolve();
    });
  });
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let v = queue.shift(); v; v = queue.shift()) await runOne(v);
  }));
  if (failed.length) { console.error(`\n✗ mobile-proof: падат изгледи: ${failed.join(", ")}`); process.exit(worst || 1); }
  console.log(`\n✓ mobile-proof: всичките ${VIEWS.length} изгледа — във viewport, нула преливи, нула смачкан текст, нула JS грешки.`);
  process.exit(0);
}

const browser = await launch();
const srv = await serveDist();
const base = `http://127.0.0.1:${srv.address().port}`;
mkdirSync(SHOTS, { recursive: true });

for (const view of VIEWS.filter((v) => !VIEWS_ONLY.length || VIEWS_ONLY.includes(v.tag))) {
  const ctx = await browser.newContext({ ...view, tag: undefined });
  // Външни заявки (аватари от cdn.discordapp.com в тестовите данни, шрифтове,
  // CDN-и) минаваха през мрежата и `page.goto(waitUntil: "load")` ги чакаше —
  // при бавна мрежа случайна страница удряше 30-секундния таймаут (одит
  // 25.09.2026: всяко пускане пропадаше на различна страница). Проверката мери
  // ОФОРМЛЕНИЕТО и JS грешките на нашия код — чуждите ресурси се прекъсват.
  await ctx.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await ctx.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const forced = OVERRIDE[`${req.method()} ${url.pathname}`];
    if (forced?.delay) await new Promise((res) => setTimeout(res, forced.delay));
    if (forced?.status) {
      await route.fulfill({ status: forced.status, contentType: "application/json", body: JSON.stringify({ error: "Internal server error" }) }).catch(() => {});
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify(forced?.body ?? fixtureFor(req.method(), url.pathname)) });
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e).split("\n")[0]));
  // React ErrorBoundary ХВАЩА грешката при рендер — тя никога не става
  // `pageerror`, само console.error. Точно така осемте начални страници
  // показваха „Something went wrong“ (FeatureLinks без import), а проверката
  // беше зелена (одит 24.09.2026). Слушаме и конзолата за ErrorBoundary/ReferenceError.
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const txt = m.text();
    if (/\[ErrorBoundary\]|ReferenceError|TypeError: .* is not a function/.test(txt)) consoleErrors.push(txt.split("\n")[0]);
  });

  console.log(`\n── ${view.tag} ${view.viewport.width}×${view.viewport.height} ──`);
  // MP_ONLY=overview,game — само тези страници (диагностика; пълният гейт е без него).
  const ONLY = (process.env.MP_ONLY || "").split(",").filter(Boolean);
  for (const { path, name, tab, click, after, override } of PAGES.filter((x) => !ONLY.length || ONLY.includes(x.name))) {
    // НЕ networkidle: refetchInterval-ите на React Query държат мрежата будна
    // и „idle" никога не идва — таймаут, който изглежда като счупена страница.
    // domcontentloaded + ограничено чакане на `load`: проверката мери оформлението и
    // JS грешките на НАШИЯ код, не кога браузърът е приключил със всичко. Със
    // `waitUntil: "load"` случайна страница удряше 30 s таймаут в дълго пускане
    // (одит 25.09.2026) — фалшив провал, който учи хората да игнорират гейта.
    OVERRIDE = override || {};
    const nav = await page.goto(base + path, { waitUntil: "domcontentloaded" }).catch((e) => { note(false, `${name}: не зареди (${e.message.split("\n")[0]})`); return null; });
    if (nav) await page.waitForLoadState("load", { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(900); // данните от мока + анимациите на влизане
    if (tab) {
      const t = page.getByRole("tab", { name: tab, exact: true });
      const found = await t.count();
      note(found > 0, `${name}: разделът „${tab}“ съществува`);
      if (found) { await t.first().click(); await page.waitForTimeout(900); }
    }
    // `click` = бутон по видимо име (напр. избор на сървър в админ „Game“).
    if (click) {
      const b = page.getByRole("button", { name: new RegExp(click) });
      const found = await b.count();
      note(found > 0, `${name}: бутонът „${click}“ съществува`);
      if (found) { await b.first().click(); await page.waitForTimeout(900); }
    }
    // `after` = още стъпки след клика (избор, отваряне на секция); паднат ли — екранът не е проверен.
    if (after) {
      const err = await after(page).then(() => null, (e) => e.message.split("\n")[0]);
      note(!err, `${name}: стъпките след клика минаха${err ? ` → ${err}` : ""}`);
      await page.waitForTimeout(400);
    }
    // Резервният екран на ErrorBoundary = страницата НЕ работи, каквото и да казва прелива.
    // По маркер, не по текст: екранът вече е на езика на страницата (23.10.2026).
    const crashed = await page.evaluate(() => !!document.querySelector("[data-error-boundary]") || /Something went wrong/i.test(document.body?.innerText || ""));
    note(!crashed, `${name}: страницата рендерира (не екрана на ErrorBoundary)`);
    // Банерът за бисквитки при първо посещение: целият е в екрана и всеки негов бутон се стига —
    // иначе на нисък екран (телефон легнал, 844×390) изборът е недостъпен, а страницата отдолу е
    // покрита. Мери се веднъж на изглед — банерът е един и същ навсякъде.
    if (name === "login") {
      const BANNER = '[role=dialog][aria-describedby="cookie-consent-description"]';
      const measureBanner = () => page.evaluate((sel) => {
        const d = document.querySelector(sel);
        if (!d) return null;
        const r = d.getBoundingClientRect();
        const vw = window.innerWidth, vh = window.innerHeight;
        // Само видимите контроли (скритите имат правоъгълник 0×0 и иначе минават като „стигат се“).
        const ctrls = [...d.querySelectorAll("button, input")].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
        const reach = ctrls.map((c) => {
          c.scrollIntoView({ block: "nearest" });
          const br = c.getBoundingClientRect();
          return br.top >= 0 && br.bottom <= vh && br.left >= 0 && br.right <= vw;
        });
        return { inside: r.top >= 0 && r.left >= 0 && r.bottom <= vh + 1 && r.right <= vw + 1, share: Math.round((r.width * r.height) / (vw * vh) * 100), btns: ctrls.length, reach: reach.every(Boolean) };
      }, BANNER);
      const banner = await measureBanner();
      if (!banner) note(false, `${name}: банерът за бисквитки не се показа при първо посещение`);
      else {
        note(banner.inside && banner.reach, `${name}: банерът за бисквитки е в екрана и бутоните му (${banner.btns}) се стигат`);
        note(banner.share <= 60, `${name}: банерът покрива ≤60% от екрана (${banner.share}%)`);
        // Последният бутон е „Настройки“: с отворените избори банерът е най-висок — точно тогава
        // на нисък екран бутоните падаха под ръба. Не се мери площта: човекът сам ги е отворил.
        const opened = await page.locator(`${BANNER} button`).last().click({ timeout: 3000 }).then(() => true, () => false);
        await page.waitForTimeout(150);
        const open = opened ? await measureBanner() : null;
        if (!open || open.btns <= banner.btns) note(false, `${name}: настройките на банера не се отвориха`);
        else note(open.inside && open.reach, `${name}: с отворени настройки банерът е в екрана и контролите му (${open.btns}) се стигат`);
      }
    }
    // Банерът е проверен — оттук човекът вече е избрал (както в живота: банерът е само при
    // първо посещение). Иначе на нисък телефон (320×568) той стои на всяка следваща страница
    // и закрива разделите, по които тестът кликва („Forms“ в админа) — фалшив провал.
    if (name === "login" || (ONLY.length && !ONLY.includes("login"))) {
      await page.evaluate(() => { try { localStorage.setItem("supreme-bot-cookie-consent", JSON.stringify({ version: 1, timestamp: new Date().toISOString(), essential: true, analytics: false, marketing: false })); } catch {} });
    }
    const over = await page.evaluate(() => {
      const el = document.documentElement;
      return { sw: el.scrollWidth, cw: el.clientWidth };
    });
    note(over.sw <= over.cw + 1, `${name}: без хоризонтален прелив (${over.sw}/${over.cw})`);

    // Достъпност — само СЕРИОЗНИТЕ нарушения (serious/critical). Пълният набор
    // би удавил сигнала в дребни препоръки; тези са тези, които реално спират
    // човек с екранен четец или само с клавиатура.
    if (view.tag === "desktop") {
      await page.evaluate(AXE_SRC);
      const a11y = await page.evaluate(async () => {
        const r = await window.axe.run(document, {
          resultTypes: ["violations"],
          rules: { "color-contrast": { enabled: false } },   // мери се отделно, срещу палитрата
        });
        return r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => `${v.id} ×${v.nodes.length}`);
      });
      note(a11y.length === 0, `${name}: достъпност — ${a11y.length ? a11y.join(", ") : "нула сериозни"}`);
    }

    // ХОРИЗОНТАЛЕН ПРЕЛИВ ВЪВ ВСЕКИ СКРОЛ КОНТЕЙНЕР, не само в страницата.
    // Проверката само на <html> е сляпа два пъти: `overflow-x: hidden` на body
    // крие прелива, а Layout-ът скролва <main> — прелив ВЪТРЕ в main изобщо не
    // стига до html. Точно така селектът за канал стърчеше от картата на
    // формата (собственикът, снимка 08.08.2026), докато „проверката" беше
    // зелена. Първата поправка тук прескачаше всичко под скролируем прародител
    // — тоест целият дашборд беше изключен от проверката.
    //
    // Правило: контейнер, който може да скролва/реже (auto·scroll·hidden) и
    // има scrollWidth > clientWidth, е дефект — ОСВЕН ако скролът е нарочен
    // (класът казва overflow-x-auto: таблиците в скрол обвивка).
    const sticking = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll("body, body *")) {
        if (el.scrollWidth <= el.clientWidth + 1) continue;
        const st = getComputedStyle(el);
        // Само реално СКРОЛИРУЕМИ (auto/scroll): при тях преливът се вижда
        // като паниране под пръста. hidden/clip е нарочно рязане — дизайнов
        // инструмент (sr-only, truncate, декоративни фонове), не дефект.
        if (!/(auto|scroll)/.test(st.overflowX)) continue;
        const cls = String(el.className);
        if (cls.includes("overflow-x-auto")) continue;      // нарочен скрол
        if (el.closest('[aria-hidden="true"]')) continue;    // декорация
        // Контейнерът казва „има прелив", но виновникът е ДЕТЕ. Намираме
        // най-широките потомци — иначе докладът сочи <main> и се гадае.
        // Мери се ДЕСНИЯТ РЪБ спрямо контейнера, не ширината: първата версия
        // питаше „кой е по-широк от 390" и върна „?" — виновникът беше тесен,
        // но ИЗМЕСТЕН надясно (right=684 при width<390).
        const base = el.getBoundingClientRect().left - el.scrollLeft;
        const culprits = [];
        for (const kid of el.querySelectorAll("*")) {
          const right = kid.getBoundingClientRect().right - base;
          if (right > el.clientWidth + 1 && !culprits.some((c) => c.el.contains(kid))) {
            culprits.push({ el: kid, right });
          }
        }
        culprits.sort((a, b) => b.right - a.right);
        const who = culprits.slice(0, 3)
          .map((c) => `<${c.el.tagName.toLowerCase()} class="${String(c.el.className).slice(0, 60)}" right=${Math.round(c.right)}>`)
          .join(" » ");
        bad.push(`<${el.tagName.toLowerCase()}> ${el.scrollWidth}>${el.clientWidth} виновници: ${who || "?"}`);
        if (bad.length >= 5) break;
      }
      return bad;
    });
    note(sticking.length === 0,
      `${name}: нула хоризонтални преливи в контейнерите${sticking.length ? " → " + sticking.join(" · ") : ""}`);

    // Сляпо петно на горното (визуален одит 25.09.2026): картите са
    // overflow:visible — текстът не скролва, просто ИЗЛИЗА през рамката
    // („configured“ в text-4xl на телефон). Затова всяка карта (cs-card/cs-stat)
    // със съдържание по-широко от нея е дефект, независимо от overflow.
    const spilling = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll(".cs-card, .cs-stat")) {
        if (el.scrollWidth <= el.clientWidth + 1) continue;
        // Карта, която сама скролва/реже (overflow-x-auto на таблиците), не
        // изтича навън — тя е нарочен скрол; само „visible“ пуска текста през ръба.
        if (getComputedStyle(el).overflowX !== "visible") continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        const text = (el.innerText || "").trim().split("\n")[0].slice(0, 40);
        bad.push(`<${el.tagName.toLowerCase()} „${text}“> ${el.scrollWidth}>${el.clientWidth}`);
        if (bad.length >= 5) break;
      }
      return bad;
    });
    note(spilling.length === 0,
      `${name}: нищо не излиза през рамката на карта${spilling.length ? " → " + spilling.join(" · ") : ""}`);

    // Смачкан текст: текст от ≥3 думи, в който всяка дума е на свой ред — колоната е по-тясна
    // от една дума. Прелив няма, всичко е „във viewport“, а страницата е нечетима: точно така
    // изглеждаше описанието на формата на iPad („Ако / искате / да / се…“, собственикът, снимка
    // 16.12.2026), докато горните проверки бяха зелени. Броят се редовете на самия текстов възел
    // (Range.getClientRects дава по един правоъгълник на ред), не височината на елемента.
    const squished = await page.evaluate(() => {
      const bad = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n && bad.length < 5; n = walker.nextNode()) {
        const text = n.textContent.replace(/\s+/g, " ").trim();
        const words = text.split(" ").filter((w) => w.length > 1);
        if (words.length < 3) continue;
        const el = n.parentElement;
        if (!el || el.closest('[aria-hidden="true"], .sr-only, script, style, noscript, svg')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        const lines = new Set(rects.map((r) => Math.round(r.top))).size;
        if (lines >= 3 && lines >= words.length) {
          bad.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 50)}"> „${text.slice(0, 40)}“ — ${lines} реда за ${words.length} думи`);
        }
      }
      return bad;
    });
    note(squished.length === 0,
      `${name}: нула смачкан текст (по дума на ред)${squished.length ? " → " + squished.join(" · ") : ""}`);

    // Разполовена дума: обикновена дума (само букви), пренесена по средата — „connect|ed“,
    // „configur|ed“ в плочките на админа на таблет (одит 16.12.2026). Идентификатори, адреси,
    // числа и код (цифри, _, /, @, :) се пренасят нарочно и не се броят. Мери се ВСЯКА дума
    // поотделно (Range по нейните знаци): „not config|ured“ е 2 реда за 2 думи и броенето на
    // редове срещу думи го пропускаше (ревю на Кодаджията). Дума, която не е само букви, се
    // прескача сама, без да изключва целия текст.
    const brokenWords = await page.evaluate(() => {
      const bad = [];
      // Само букви: тирето е законно място за пренос („anti-bot“, слъговете на каналите).
      const WORD = /^\p{L}[\p{L}'’]*[,.;:!?“”"»)]*$/u;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n && bad.length < 5; n = walker.nextNode()) {
        const raw = n.textContent;
        if (!raw.trim()) continue;
        const el = n.parentElement;
        if (!el || el.closest('[aria-hidden="true"], .sr-only, script, style, noscript, svg')) continue;
        for (const m of raw.matchAll(/\S+/g)) {
          const lead = m[0].match(/^[„“"«(]*/)[0].length;
          const word = m[0].slice(lead);
          if (word.length < 2 || !WORD.test(word)) continue;
          range.setStart(n, m.index + lead);
          range.setEnd(n, m.index + m[0].length);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          if (new Set(rects.map((r) => Math.round(r.top))).size > 1) {
            bad.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 50)}"> „${word}“ в „${raw.trim().slice(0, 40)}“`);
            break;
          }
        }
      }
      return bad;
    });
    note(brokenWords.length === 0,
      `${name}: нула разполовени думи${brokenWords.length ? " → " + brokenWords.join(" · ") : ""}`);

    // Цел за пръст (WCAG 2.2 AA 2.5.8, точното правило): на сензорен екран всеки бутон, връзка и
    // поле е поне 24×24 CSS px — ИЛИ кръг с диаметър 24px с център в средата му не застъпва друга
    // цел, нито кръга на друга малка цел (изключението за разстояние). Изключения по стандарта:
    // връзка в изречение (inline) и скрит елемент. Playwright кликва и през мъничко, пръстът не.
    if (view.hasTouch) {
      const tiny = await page.evaluate(() => {
        const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=checkbox], [role=switch], [role=option]';
        const targets = [];
        for (const el of document.querySelectorAll(sel)) {
          if (el.closest('[aria-hidden="true"], [inert], .sr-only')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const st = getComputedStyle(el);
          if (st.visibility === "hidden" || Number(st.opacity) === 0) continue;
          // Вложена цел (бутон в етикет, връзка в бутон) — целта е външната.
          if (el.parentElement?.closest(sel)) continue;
          let rect = r;
          // Чекбокс/радио в етикет — целта е етикетът.
          if (el.matches("input[type=checkbox], input[type=radio]") && el.closest("label")) rect = el.closest("label").getBoundingClientRect();
          // Връзка в изречение: родителят има и друг текст около нея.
          if (el.tagName === "A" && st.display.startsWith("inline")) {
            const p = el.parentElement;
            if (p && [...p.childNodes].some((c) => c !== el && c.nodeType === 3 && c.textContent.trim())) continue;
          }
          targets.push({ el, rect, small: rect.width < 24 || rect.height < 24 });
        }
        const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        const distToRect = (p, r) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
        const bad = [];
        for (const t of targets) {
          if (!t.small) continue;
          const c = centre(t.rect);
          const clash = targets.some((o) => o !== t && (distToRect(c, o.rect) < 12 || (o.small && Math.hypot(centre(o.rect).x - c.x, centre(o.rect).y - c.y) < 24)));
          if (!clash) continue;
          const label = (t.el.getAttribute("aria-label") || t.el.textContent || t.el.getAttribute("placeholder") || t.el.tagName).trim().replace(/\s+/g, " ").slice(0, 30);
          bad.push(`<${t.el.tagName.toLowerCase()} „${label}“ ${Math.round(t.rect.width)}×${Math.round(t.rect.height)}>`);
          if (bad.length >= 6) break;
        }
        return bad;
      });
      note(tiny.length === 0, `${name}: целите за пръст — ≥24×24 или с място около тях (WCAG 2.5.8)${tiny.length ? " → " + tiny.join(" · ") : ""}`);
    }
    await shot(page, join(SHOTS, `${view.tag}-${name}.png`));
  }

  // Обиколката по-горе мери страниците при ПЪРВО посещение — с банера за бисквитки, на всеки
  // размер. Оттук нататък се пробват действия (модали, списъци) като човек, който вече е
  // избрал: на нисък екран (844×390, 320×568) банерът иначе стои върху бутоните и Playwright
  // чака до таймаут. Същият ключ и версия като CookieConsent.jsx.
  await page.evaluate(() => { try { localStorage.setItem("supreme-bot-cookie-consent", JSON.stringify({ version: 1, timestamp: new Date().toISOString(), essential: true, analytics: false, marketing: false })); } catch {} });

  // ─── Порталът на ролите: отвори и премери ────────────────────────────────
  // Автоматичните роли са раздел на „Посрещане и роли“ (до 12.11.2026 — дъното на „Настройки“).
  await page.goto(`${base}/dashboard/${SID}/welcome?tab=autoroles`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  // Надписът идва от речника на езика на акаунта (MP_LANG) — не е зашит.
  const addRole = page.locator(`button:has-text("${ADD_ROLE}")`).first();
  if (await addRole.count()) {
    // Скрол + клик в ЕДНО evaluate. Поотделно Playwright-кликът (actionability
    // проверките му) ВРЪЩАШЕ скрола на мобилния контекст между двете стъпки —
    // инструментирането показа btnBottom=443 при отваряне, при измерени 744
    // след скрола. `el.click()` от DOM не скролва нищо.
    // Скролва се най-близкият скролируем прародител: Layout-ът е `h-screen
    // overflow-hidden` и скролва <main>, а `window.scrollBy` там е безшумно нищо.
    const scrollToEdge = (el) => {
      let n = el.parentElement;
      while (n && n.scrollHeight <= n.clientHeight + 4) n = n.parentElement;
      (n || document.scrollingElement).scrollBy(0, el.getBoundingClientRect().bottom - (window.innerHeight - 100));
      return Math.round(el.getBoundingClientRect().bottom);
    };
    // Разделът „Автоматични роли“ е къс (12.11.2026) и бутонът не стига до ръба
    // със скрол, както на старата дълга страница. Затова свиваме прозореца,
    // докато бутонът застане на ~100px от долния край: същият случай — списък
    // без място надолу — независимо колко е дълга страницата.
    let vp = view.viewport;
    const reach = await addRole.evaluate(scrollToEdge);
    if (reach < vp.height - 200) {
      vp = { width: vp.width, height: Math.max(420, reach + 100) };
      await page.setViewportSize(vp);
      await page.waitForTimeout(150);
    }
    // Позицията на бутона В МОМЕНТА на отваряне (преди клика) — доказателство, че тестът
    // изобщо тества ръба; в средата на екрана и счупен код минава. След клика списъкът
    // (в потока на страницата) сам превърта модала, за да се вижда целият.
    const btnBottom = await addRole.evaluate((el, scroll) => {
      new Function("el", `return (${scroll})(el)`)(el);
      const b = Math.round(el.getBoundingClientRect().bottom);
      el.click();
      return b;
    }, scrollToEdge.toString());
    await page.waitForTimeout(250);
    note(btnBottom > vp.height - 200, `${view.tag}: бутонът е НА ръба при отваряне (bottom=${btnBottom} от ${vp.height})`);
    const box = await page.locator("[data-picker-list]").first().boundingBox().catch(() => null);
    if (!box) note(false, `${view.tag}: списъкът с роли не се отвори`);
    else {
      const inside = box.x >= -1 && box.y >= -1 && box.x + box.width <= vp.width + 1 && box.y + box.height <= vp.height + 1;
      note(inside, `${view.tag}: списъкът с роли е изцяло във viewport (${Math.round(box.y)}+${Math.round(box.height)} от ${vp.height})`);
      note(box.height >= 150, `${view.tag}: списъкът е използваем на височина (${Math.round(box.height)}px)`);
      await shot(page, join(SHOTS, `${view.tag}-role-picker-open.png`));

      await page.keyboard.press("Escape");
    }
    await page.setViewportSize(view.viewport);
  } else note(false, `${view.tag}: бутонът „Add role…" липсва на „Посрещане и роли“`);

  // ─── Списъкът с роли се затваря САМО от човека (редакторът на форма) ────
  // Собственикът, 15.12.2026: „When I click on add role it waits 1 second and
  // automatically closes. Fix once and for all“. Тук се пуска точно този път:
  // „Нов формуляр“ → „Екип и тагване“ → „Добави роля“. Чистият Chromium не затваря
  // нищо сам, затова се пускат и нещата от истинския браузър: синтетични събития от
  // разширение и превод на страницата (Google Translate сменя текстовите възли с <font>
  // и пази само елементи с translate="no").
  await page.goto(`${base}/dashboard/${SID}/forms`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  const newForm = page.getByRole("button", { name: new RegExp(`^${DICT["forms.new"]}$`) }).first();
  if (await newForm.count()) {
    await newForm.click();
    await page.waitForTimeout(600);
    const dialog = page.locator("[role=dialog]").first();
    const add = dialog.locator(`button:has-text("${ADD_ROLE}")`).first();
    const list = page.locator("[data-picker-list]");
    const openCount = async () => list.count();
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await page.waitForTimeout(2500);
    const stays = await openCount() === 1 && await list.first().isVisible();
    note(stays, `${view.tag}: списъкът с роли стои отворен след 2,5 s`);

    await page.evaluate(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(300);
    note(await openCount() === 1 && await dialog.count() === 1, `${view.tag}: синтетичен mousedown и Escape не затварят списъка (нито редактора)`);

    await page.evaluate(() => {
      const root = document.querySelector("[role=dialog]");
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (w.nextNode()) {
        const n = w.currentNode;
        if (n.nodeValue.trim() && !n.parentElement.closest('[translate="no"]')) nodes.push(n);
      }
      for (const n of nodes) {
        const f1 = document.createElement("font"), f2 = document.createElement("font");
        f2.textContent = n.nodeValue;
        f1.appendChild(f2);
        n.parentNode.replaceChild(f1, n);
      }
    });
    const search = list.first().locator("input").first();
    await search.fill("o");
    await page.waitForTimeout(200);
    await search.fill("");
    const chipsBefore = await dialog.locator(REMOVE_ROLE).count();
    await list.first().locator("[role=option] button").first().click();
    await page.waitForTimeout(300);
    const chipsAfter = await dialog.locator(REMOVE_ROLE).count();
    const crashedT = await page.evaluate(() => !!document.querySelector("[data-error-boundary]"));
    note(!crashedT && await openCount() === 1 && chipsAfter === chipsBefore + 1,
      `${view.tag}: списъкът оцелява превод на страницата (избор ${chipsBefore}→${chipsAfter})`);

    await dialog.locator("h2").first().click();
    await page.waitForTimeout(300);
    note(await openCount() === 0 && await dialog.count() === 1, `${view.tag}: истински клик извън списъка го затваря`);

    await add.click();
    await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    note(await openCount() === 0 && await dialog.count() === 1, `${view.tag}: Escape затваря само списъка, не редактора`);

    // aria-labelledby = „<надписът на полето> <видимият текст на бутона>“ — първото е надписът.
    const labelId = (await add.getAttribute("aria-labelledby"))?.split(" ")[0];
    const before = await dialog.locator(REMOVE_ROLE).count();
    if (labelId) await page.locator(`[id="${labelId}"]`).click();
    await page.waitForTimeout(300);
    const after = await dialog.locator(REMOVE_ROLE).count();
    note(!!labelId && before > 0 && after === before && await openCount() === 0,
      `${view.tag}: клик върху името на полето не маха роля (${before}→${after})`);
    await shot(page, join(SHOTS, `${view.tag}-forms-role-picker.png`));
    await page.keyboard.press("Escape");
  } else note(false, `${view.tag}: бутонът „${DICT["forms.new"]}“ липсва на „Формуляри“`);

  // ─── „?“ до всяка опция (3.11.0) ─────────────────────────────────────────
  // Собственикът, 15.12.2026: „I want a ? close to every single option that explains what
  // that option is used for“. Статичният договор (helpEverywhere.test.js) казва, че „?“ го
  // има; тук се доказва, че работи: посочване (телефон: докосване) и клавиатура показват
  // обяснението на езика на акаунта като плаващ балон, „?“ в надписа не фокусира полето, „?“
  // в ред с отметка не я превключва, нищо не мърда и балонът не прелива на телефон.
  // Банерът за бисквитки (fixed, отдолу) покрива реда с отметка на 390px — човек го приема
  // първо, затова записваме съгласие като реален втори визит (виж и стъпката за лентата).
  await page.evaluate(() => { try { localStorage.setItem("supreme-bot-cookie-consent", JSON.stringify({ version: 1, timestamp: new Date().toISOString(), essential: true, analytics: false, marketing: false })); } catch {} });
  await page.goto(`${base}/dashboard/${SID}/forms`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  const newForm2 = page.getByRole("button", { name: new RegExp(`^${DICT["forms.new"]}$`) }).first();
  if (await newForm2.count()) {
    await newForm2.click();
    await page.waitForTimeout(600);
    const dialog = page.locator("[role=dialog]").first();
    const helps = dialog.locator("[data-help]");
    note(await helps.count() >= 15, `${view.tag}: редакторът на форма има „?“ до опциите (${await helps.count()})`);
    const HELP_TEXTS = new Set(Object.entries(DICT).filter(([k]) => k.startsWith("help.")).map(([, v]) => v));

    // 3.13.0 — собственикът: „The use of the ? around the whole panel should be on mouse hover
    // and not on mouse click. On mouse click the UI gets pretty buggy.“ Компютър: посочване
    // показва плаващ балон, кликът не го превключва, излизането го скрива. Телефон: докосване.
    // И в двата случая балонът е в екрана, а съдържанието под него не мърда.
    const first = helps.first();
    await first.scrollIntoViewIfNeeded();
    const noteEl = dialog.locator("[data-help-text]");
    const layoutOf = () => page.evaluate(() => {
      const d = document.querySelector("[role=dialog]");
      const h = d?.querySelector("[data-help]");
      const lbl = h?.closest("label, div");
      return { h: Math.round(h?.getBoundingClientRect().top ?? 0), next: Math.round(lbl?.nextElementSibling?.getBoundingClientRect().top ?? 0), sh: d?.scrollHeight };
    });
    const before = await layoutOf();
    const touch = !!view.hasTouch; // телефон и таблет — пръст; десктоп — мишка
    if (touch) await first.tap(); else await first.hover();
    await page.waitForTimeout(350);
    const shown = await noteEl.count() === 1 ? (await noteEl.first().innerText()).trim() : "";
    note(HELP_TEXTS.has(shown) && await first.getAttribute("aria-expanded") === "true",
      `${view.tag}: ${touch ? "докосване" : "посочване"} на „?“ показва обяснението („${shown.slice(0, 40)}…“)`);
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
    note(focusedTag !== "INPUT" && focusedTag !== "TEXTAREA" && focusedTag !== "SELECT",
      `${view.tag}: „?“ в надписа не фокусира полето (фокус: ${focusedTag})`);
    const after = await layoutOf();
    note(after.h === before.h && after.next === before.next && after.sh === before.sh,
      `${view.tag}: отвореният балон не мести съдържанието (${before.next}→${after.next}, височина ${before.sh}→${after.sh})`);
    const fit = await page.evaluate(() => {
      const d = document.querySelector("[role=dialog]");
      const n = d?.querySelector("[data-help-text]");
      const r = n?.getBoundingClientRect();
      return { dsw: d?.scrollWidth, dcw: d?.clientWidth, right: r ? Math.round(r.right) : 0, left: r ? Math.round(r.left) : 0, top: r ? Math.round(r.top) : 0, bottom: r ? Math.round(r.bottom) : 0, vw: window.innerWidth, vh: window.innerHeight };
    });
    note(fit.dsw <= fit.dcw + 1 && fit.left >= 0 && fit.right <= fit.vw && fit.top >= 0 && fit.bottom <= fit.vh,
      `${view.tag}: балонът е в екрана, без прелив (${fit.left}–${fit.right} от ${fit.vw}, ${fit.top}–${fit.bottom} от ${fit.vh})`);
    await shot(page, join(SHOTS, `${view.tag}-help-open.png`));
    if (!touch) {
      await page.evaluate(AXE_SRC);
      const a11y = await page.evaluate(async () => {
        const r = await window.axe.run(document.querySelector("[role=dialog]"), { resultTypes: ["violations"], rules: { "color-contrast": { enabled: false } } });
        return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} ×${v.nodes.length}`);
      });
      note(a11y.length === 0, `${view.tag}: достъпност с отворено обяснение — ${a11y.length ? a11y.join(", ") : "нула сериозни"}`);
      // Клик с мишка НЕ затваря (старото превключване беше „бъгавото“).
      await first.click();
      await page.waitForTimeout(250);
      note(await noteEl.count() === 1, `${view.tag}: клик по „?“ не скрива обяснението`);
      // Излизане → скрито.
      const db = await dialog.boundingBox();
      await page.mouse.move(db.x + 6, db.y + 6);
      await page.waitForTimeout(400);
      note(await noteEl.count() === 0, `${view.tag}: показалецът излиза — обяснението се скрива`);
      await first.evaluate((el) => el.blur());
    } else {
      await first.tap();
      await page.waitForTimeout(250);
      note(await noteEl.count() === 0, `${view.tag}: второ докосване на „?“ скрива обяснението`);
      await first.evaluate((el) => el.blur());
    }

    // Клавиатура: фокус показва, Escape скрива само балона (диалогът остава).
    await first.focus();
    await page.waitForTimeout(250);
    note(await noteEl.count() === 1, `${view.tag}: фокус от клавиатурата върху „?“ показва обяснението`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    note(await noteEl.count() === 0 && await dialog.isVisible(), `${view.tag}: Escape скрива обяснението, диалогът остава`);
    await first.evaluate((el) => el.blur(), null, { timeout: 3000 }).catch(() => {});

    // Ред с отметка: „?“ не я превключва и отметката не мърда.
    // Само видим ред: част от отметките са в свити секции (Playwright `:visible`).
    const rowHelp = dialog.locator("label:has(input[type=checkbox]) [data-help]:visible").first();
    if (await rowHelp.count()) {
      const box = rowHelp.locator("xpath=ancestor::label[1]//input[@type='checkbox']").first();
      const was = await box.isChecked();
      await rowHelp.scrollIntoViewIfNeeded();
      const yBefore = (await box.boundingBox())?.y ?? 0;
      if (touch) await rowHelp.tap({ timeout: 5000 }).catch(() => {});
      else { await rowHelp.hover(); await page.waitForTimeout(250); await rowHelp.click({ timeout: 5000 }).catch(() => {}); }
      await page.waitForTimeout(250);
      note(await box.isChecked() === was && await noteEl.count() === 1,
        `${view.tag}: „?“ в ред с отметка показва обяснението и не я превключва (${was}→${await box.isChecked()})`);
      const yAfter = (await box.boundingBox())?.y ?? 0;
      note(Math.abs(yAfter - yBefore) <= 1, `${view.tag}: отметката не мърда при отворено обяснение (${Math.round(yBefore)}→${Math.round(yAfter)})`);
      await noteEl.first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(200);
      note(await box.isChecked() === was, `${view.tag}: клик по текста на обяснението не превключва отметката`);
      await shot(page, join(SHOTS, `${view.tag}-help-checkbox.png`));
    } else note(false, `${view.tag}: в редактора няма ред с отметка и „?“`);
    await page.keyboard.press("Escape");
  } else note(false, `${view.tag}: бутонът „${DICT["forms.new"]}“ липсва на „Формуляри“ („?“)`);

  // ─── Забранени роли във вратата (3.12.0) ─────────────────────────────────
  // Собственикът, 15.12.2026: „an option in every verification gate for forms and
  // applications that forbid users to open tickets if they have certain role“. Тук:
  // кандидатура → „Изискване за верификация“ → полето за забранени роли с „?“; една и
  // съща роля и в двата списъка → жълто предупреждение; нищо не прелива на телефон.
  await page.goto(`${base}/dashboard/${SID}/forms`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  const newForm3 = page.getByRole("button", { name: new RegExp(`^${DICT["forms.new"]}$`) }).first();
  if (await newForm3.count()) {
    await newForm3.click();
    await page.waitForTimeout(600);
    const dialog = page.locator("[role=dialog]").first();
    await dialog.locator('select:has(option[value="true"])').first().selectOption("true");
    await page.waitForTimeout(300);
    const gate = dialog.locator("details", { has: page.locator(`summary:has-text("${DICT["panels.sec.verifyGate"]}")`) }).first();
    await gate.locator("summary").first().click();
    await page.waitForTimeout(300);
    const blockedLabel = gate.getByText(DICT["ui.blockedRolesAny"], { exact: false }).first();
    note(await blockedLabel.isVisible().catch(() => false), `${view.tag}: кандидатурата има поле „${DICT["ui.blockedRolesAny"]}“`);
    note(await gate.locator("[data-help]").count() >= 3, `${view.tag}: във вратата има „?“ и за забранените роли`);

    const list = page.locator("[data-picker-list]");
    const adds = gate.locator(`button:has-text("${ADD_ROLE}")`);
    const pickFirst = async (n) => {
      await adds.nth(n).scrollIntoViewIfNeeded();
      await adds.nth(n).click();
      await page.waitForTimeout(300);
      await list.first().locator("[role=option] button:not([disabled])").first().click().catch(() => {});
      await page.waitForTimeout(200);
      await dialog.locator("h2").first().click();
      await page.waitForTimeout(200);
    };
    const warn = gate.getByText(DICT["panels.gate.overlap"], { exact: false });
    note(await warn.count() === 0, `${view.tag}: без обща роля няма предупреждение`);
    if (await adds.count() >= 2) {
      await pickFirst(0);
      await pickFirst(1);
      note(await warn.first().isVisible().catch(() => false), `${view.tag}: една роля и изискана, и забранена → предупреждение`);
    } else note(false, `${view.tag}: във вратата няма два бутона „${ADD_ROLE}“`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    note(overflow <= 1, `${view.tag}: вратата не прелива (${overflow}px)`);
    await (await warn.count() ? warn.first() : gate).scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, join(SHOTS, `${view.tag}-forms-blocked-roles.png`));
    await page.keyboard.press("Escape");
  } else note(false, `${view.tag}: бутонът „${DICT["forms.new"]}“ липсва на „Формуляри“ (забранени роли)`);

  // ─── Напомняне за кандидатура без решение (3.13.0) ───────────────────────
  // Собственикът, 15.12.2026: „tag a certain role if a decision hasn't been taken in a
  // certain time, so no application gets forgotten“. Тук: кандидатура → двете полета с „?“
  // видими (не в „Разширени“); часове без роли → жълто предупреждение; нищо не прелива.
  await page.goto(`${base}/dashboard/${SID}/forms`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  const newForm4 = page.getByRole("button", { name: new RegExp(`^${DICT["forms.new"]}$`) }).first();
  if (await newForm4.count()) {
    await newForm4.click();
    await page.waitForTimeout(600);
    const dialog = page.locator("[role=dialog]").first();
    await dialog.locator('select:has(option[value="true"])').first().selectOption("true");
    await page.waitForTimeout(300);
    const rolesLabel = dialog.getByText(DICT["ui.reminderRoles"], { exact: false }).first();
    const hoursLabel = dialog.getByText(DICT["ui.reminderAfterHours"], { exact: false }).first();
    note(await rolesLabel.isVisible().catch(() => false), `${view.tag}: кандидатурата има поле „${DICT["ui.reminderRoles"]}“`);
    note(await hoursLabel.isVisible().catch(() => false), `${view.tag}: кандидатурата има поле „${DICT["ui.reminderAfterHours"]}“`);
    const hours = dialog.locator('input[type=number][max="720"]').first();
    const incomplete = dialog.getByText(DICT["forms.reminderIncomplete"], { exact: false });
    note(await incomplete.count() === 0, `${view.tag}: празно напомняне — без предупреждение`);
    await hours.scrollIntoViewIfNeeded().catch(() => {});
    await hours.fill("24");
    await page.waitForTimeout(200);
    note(await incomplete.first().isVisible().catch(() => false), `${view.tag}: часове без роли → предупреждение „${DICT["forms.reminderIncomplete"].slice(0, 30)}…“`);
    // „?“ до часовете: посочване/докосване показва точно своето обяснение.
    const hoursRow = hoursLabel.locator("xpath=ancestor::label[1]");
    const tip = hoursRow.locator("[data-help]").first();
    if (await tip.count()) {
      if (view.hasTouch) await tip.tap().catch(() => {}); else await tip.hover().catch(() => {});
      await page.waitForTimeout(300);
      note(await page.getByRole("tooltip").filter({ hasText: DICT["help.forms.reminderAfterHours"].slice(0, 25) }).first().isVisible().catch(() => false),
        `${view.tag}: „?“ до „${DICT["ui.reminderAfterHours"]}“ показва обяснението`);
    } else note(false, `${view.tag}: до „${DICT["ui.reminderAfterHours"]}“ няма „?“`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    note(overflow <= 1, `${view.tag}: напомнянето не прелива (${overflow}px)`);
    await shot(page, join(SHOTS, `${view.tag}-forms-reminder.png`));
    await page.keyboard.press("Escape");
  } else note(false, `${view.tag}: бутонът „${DICT["forms.new"]}“ липсва на „Формуляри“ (напомняне)`);

  // ─── Разклонения и проверка на отговора (3.19.0, Д15) ────────────────────
  // Рекламираха се, но в таблото нямаше как да се настроят. Тук е целият път: опции → нов въпрос
  // отдолу → „Да“ води към него → записът носи връзката още първия път; отказан шаблон отваря точния
  // въпрос с обяснение и фокус; на Free полетата са заключени.
  {
    const saves = [];
    let premium = true;
    await page.route(`**/api/forms/${SID}`, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      saves.push(JSON.parse(route.request().postData()));
      return saves.length === 1
        ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "x", code: "INVALID_REGEX", question: 1 }) })
        : route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
    });
    await page.route(`**/api/servers/${SID}`, (route) => route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ ...fixtureFor("GET", `/api/servers/${SID}`), isPremium: premium }) }));
    const openNew = async () => {
      await page.goto(`${base}/dashboard/${SID}/forms`, { waitUntil: "load" }).catch(() => {});
      await page.waitForTimeout(900);
      await page.getByRole("button", { name: new RegExp(`^${DICT["forms.new"]}$`) }).first().click();
      await page.waitForTimeout(500);
      return page.locator("[role=dialog]").first();
    };
    const dialog = await openNew();
    const label = () => dialog.getByPlaceholder(DICT["forms.ph.question"]);
    const typeOf = () => dialog.locator('select:has(option[value="MULTI_SELECT"])');
    const branchOf = (choice) => dialog.getByLabel(DICT["forms.branch.aria"].replace("{choice}", choice));
    await dialog.getByPlaceholder(DICT["forms.ph.staffApp"]).fill("Whitelist");
    await label().fill("Играл ли си преди?");
    await typeOf().selectOption("SELECT");
    await dialog.getByPlaceholder(DICT["forms.choicesPh"]).fill("Да\nНе");
    note(await dialog.getByText(DICT["forms.branch.noTargets"]).isVisible().catch(() => false), `${view.tag}: последен въпрос → казва, че няма накъде да води`);
    await dialog.getByRole("button", { name: DICT["forms.addQuestion"] }).click();
    await label().fill("Discord ID");
    const pattern = dialog.getByPlaceholder("^[0-9]{17,20}$");
    await pattern.fill("(a+)+");
    note(await dialog.getByText(DICT["forms.check.unsafe"]).isVisible().catch(() => false), `${view.tag}: опасен шаблон → обяснение, докато се пише`);
    await pattern.fill("^[0-9]+$");
    note(await dialog.getByText(DICT["forms.check.unsafe"]).count() === 0, `${view.tag}: поправен шаблон → обяснението изчезва`);
    await dialog.getByRole("button", { name: /Играл ли си преди/ }).first().click();
    await branchOf("Да").selectOption({ label: "2. Discord ID" });
    await dialog.getByPlaceholder(DICT["forms.choicesPh"]).fill("Да!\nНе");
    note((await branchOf("Да!").inputValue().catch(() => "")) !== "", `${view.tag}: преименувана опция пази целта си`);
    await branchOf("Да!").scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, join(SHOTS, `${view.tag}-forms-branches.png`));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    note(overflow <= 1, `${view.tag}: разклоненията не преливат (${overflow}px)`);
    const save = dialog.getByRole("button", { name: DICT["forms.create"] });
    await save.click();
    await page.waitForTimeout(500);
    const [first] = saves;
    note(!!first && first.questions[0].branches["Да!"] === first.questions[1].tempId && !!first.questions[1].tempId,
      `${view.tag}: първото „Запази“ носи връзката към новия въпрос`);
    note(await dialog.getByText(DICT["forms.check.invalid"], { exact: true }).isVisible().catch(() => false), `${view.tag}: отказан шаблон → обяснение до полето на точния въпрос`);
    note(await pattern.evaluate((el) => el === document.activeElement).catch(() => false), `${view.tag}: отказан шаблон → фокусът е в полето му`);
    await shot(page, join(SHOTS, `${view.tag}-forms-pattern-error.png`));
    await save.click();
    await page.waitForTimeout(500);
    note(saves.length === 2 && await page.locator("[role=dialog]").count() === 0, `${view.tag}: приет запис → редакторът се затваря`);

    premium = false;
    const free = await openNew();
    note(await free.getByPlaceholder("^[0-9]{17,20}$").isDisabled().catch(() => false), `${view.tag}: Free → шаблонът се вижда заключен`);
    await free.locator('select:has(option[value="MULTI_SELECT"])').selectOption("SELECT");
    await free.getByPlaceholder(DICT["forms.choicesPh"]).fill("Да");
    await free.getByRole("button", { name: DICT["forms.addQuestion"] }).click();
    await free.getByRole("button", { name: new RegExp(DICT["forms.untitledQuestion"]) }).first().click();
    note(await free.getByLabel(DICT["forms.branch.aria"].replace("{choice}", "Да")).isDisabled().catch(() => false), `${view.tag}: Free → разклонението се вижда заключено`);
    await shot(page, join(SHOTS, `${view.tag}-forms-rules-free.png`));
    await page.unroute(`**/api/forms/${SID}`);
    await page.unroute(`**/api/servers/${SID}`);
    await page.keyboard.press("Escape");
  }

  // ─── Долният блок на страничната лента: името и менюто за език ──────────
  // Собственикът, снимка 17.09.2026: името се режеше до една буква („Z"), а
  // списъкът с езици — отляво („ски", „ch", „ol"). Причина: с четвъртата икона
  // (Сигурност, 3.4.0) редът надхвърли 256px и flex сви името до 7px; менюто
  // беше закачено right-0 към икона в левия край → left −49px. Статичният гейт
  // не мери ширини, затова се мери тук — на двата размера.
  // Банерът за бисквитки (fixed, z-100) иначе покрива долния блок на 390px и
  // Playwright не може да кликне през него — записваме съгласие като реален
  // втори визит (същият ключ и версия като CookieConsent.jsx).
  await page.evaluate(() => { try { localStorage.setItem("supreme-bot-cookie-consent", JSON.stringify({ version: 1, timestamp: new Date().toISOString(), essential: true, analytics: false, marketing: false })); } catch {} });
  await page.goto(`${base}/dashboard`, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(900);
  // Под lg (1024px) менюто е чекмедже — телефон и таблет в портрет (Layout.jsx, 16.12.2026).
  const drawer = view.viewport.width < 1024;
  if (drawer) { await page.click('button[aria-controls="dashboard-sidebar"]').catch(() => {}); await page.waitForTimeout(300); }
  // По концепцията (10.10.2026) профилът и езикът са в ГОРНАТА лента на
  // десктоп, а на телефон — в долния блок на чекмеджето. Мерим видимото копие.
  const holder = drawer ? "#dashboard-sidebar" : "#main-content > header";
  const nameBox = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const el = root && [...root.querySelectorAll("p, span")].find((x) => x.textContent.trim() === "stefan" && x.offsetParent !== null);
    return el ? { clientWidth: el.clientWidth, scrollWidth: el.scrollWidth } : null;
  }, holder);
  if (!nameBox) note(false, `${view.tag}: името на потребителя липсва (${holder})`);
  else note(nameBox.scrollWidth <= nameBox.clientWidth, `${view.tag}: името не се реже (${nameBox.scrollWidth}/${nameBox.clientWidth}px)`);
  const langBtn = page.locator(`${holder} button[aria-haspopup=listbox]`).first();
  if (await langBtn.count()) {
    await langBtn.click();
    const menu = await page.locator("ul[role=listbox]").first().boundingBox().catch(() => null);
    if (!menu) note(false, `${view.tag}: менюто за език не се отвори`);
    else {
      const vp = view.viewport;
      const inside = menu.x >= -1 && menu.y >= -1 && menu.x + menu.width <= vp.width + 1 && menu.y + menu.height <= vp.height + 1;
      note(inside, `${view.tag}: менюто за език е изцяло във viewport (x=${Math.round(menu.x)}, ${Math.round(menu.width)}px широко)`);
      await shot(page, join(SHOTS, `${view.tag}-language-menu-open.png`));
    }
    await page.keyboard.press("Escape");
  } else note(false, `${view.tag}: бутонът за език липсва (${holder})`);

  // Под lg горната лента я няма — търсенето по страници е в чекмеджето (ревю на Кодаджията:
  // на 768–1023px то беше изчезнало). Пише се началото на „Моите бекъпи“ от самото меню
  // (езикът е какъвто е), Enter трябва да отвори страницата и да затвори чекмеджето.
  if (drawer) {
    const toggle = page.locator('button[aria-controls="dashboard-sidebar"]');
    if ((await toggle.getAttribute("aria-expanded")) !== "true") { await toggle.click().catch(() => {}); await page.waitForTimeout(300); }
    const search = page.locator("#dashboard-sidebar input[role=combobox]");
    const label = ((await page.locator('#dashboard-sidebar nav a[href="/dashboard/backups"]').first().textContent().catch(() => "")) || "").trim();
    if (!(await search.count())) note(false, `${view.tag}: търсенето липсва в чекмеджето`);
    else if (!label) note(false, `${view.tag}: „Моите бекъпи“ липсва в менюто — няма какво да се търси`);
    else {
      await search.fill(label.slice(0, 4));
      await page.waitForTimeout(150);
      const opt = await page.evaluate(() => {
        const o = document.querySelector("#dashboard-sidebar [role=listbox] [role=option]");
        if (!o) return null;
        const r = o.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { inside: r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth, onTop: !!hit && o.contains(hit) };
      });
      note(!!opt && opt.inside && opt.onTop, `${view.tag}: търсенето в чекмеджето показва резултат, видим и стигаем`);
      await shot(page, join(SHOTS, `${view.tag}-drawer-search.png`));
      await search.press("Enter");
      await page.waitForTimeout(400);
      const closed = (await toggle.getAttribute("aria-expanded")) === "false";
      note(new URL(page.url()).pathname === "/dashboard/backups" && closed,
        `${view.tag}: Enter в търсенето отваря страницата и затваря чекмеджето (${new URL(page.url()).pathname}, затворено: ${closed})`);
    }
  }

  if (consoleErrors.length) note(false, `${view.tag}: JS грешки: ${[...new Set(consoleErrors)].slice(0, 3).join(" · ")}`);
  await ctx.close();
}

await browser.close();
srv.close();

console.log(`\nСнимки: ${SHOTS}`);
if (failures.length) { console.error(`\n✗ ${failures.length} провала.`); process.exit(1); }
console.log("✓ mobile-proof: всичко във viewport, нула преливи, нула JS грешки.");
