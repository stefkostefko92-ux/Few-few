// backend/src/index.js
import "dotenv/config";
// Sentry.init runs inside instrument.js, imported FIRST so OpenTelemetry
// auto-instrumentation patches express/pg/prisma before they are imported below.
import "./instrument.js";
import * as Sentry from "@sentry/node";

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import rateLimit from "express-rate-limit";
import { redisStore } from "./lib/rateLimitStore.js";
import { logPath, errorLogArgs } from "./lib/redactUrl.js";
import { envProblems } from "./lib/envGuard.js";

// ─── Startup validation ───────────────────────────────────────────────────────
const REQUIRED_ENV = ["DATABASE_URL", "SESSION_SECRET", "ENCRYPTION_KEY", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_REDIRECT_URI", "MAIN_OWNER_ID", "API_SECRET", "FRONTEND_URL"];

// FRONTEND_URL с вътрешния порт (напр. :8080, който е 127.0.0.1-only зад
// reverse proxy-то) прави ВСИЧКИ редиректи и линкове мъртви за външен клиент:
// OAuth callback-ът праща браузъра на :8080 → нищо не зарежда, а относителните
// линкове (футър и т.н.) наследяват порта. Не е фатално за старта (dev ползва
// localhost:5173), но в продукция е винаги грешка → крещим силно в лога.
if (process.env.NODE_ENV === "production" && /:\d+\/?$/.test(process.env.FRONTEND_URL || "")) {
  console.error(
    `⚠️  FRONTEND_URL (${process.env.FRONTEND_URL}) съдържа порт — в продукция това чупи ` +
    "OAuth редиректите и линковете (порт 8080 е достъпен само от 127.0.0.1). " +
    "Задай FRONTEND_URL=https://supremebot.carbonstealth.eu (без порт) и рестартирай."
  );
}

// NODE_ENV не е в REQUIRED_ENV (dev легитимно върви без него), но cookie.secure,
// HSTS и morgan форматът зависят от NODE_ENV === "production". Забравен NODE_ENV
// при жив публичен https деплой тихо изключва Secure-cookie и HSTS — сесийната
// cookie тръгва по чист HTTP. Ако видим признаци на продукция (публичен https
// FRONTEND_URL без порт, не localhost), а NODE_ENV не е production → крещим.
{
  const fe = process.env.FRONTEND_URL || "";
  const looksProd = /^https:\/\//.test(fe) && !/localhost|127\.0\.0\.1/.test(fe) && !/:\d+\/?$/.test(fe);
  if (looksProd && process.env.NODE_ENV !== "production") {
    console.error(
      `⚠️  NODE_ENV=${process.env.NODE_ENV || "(unset)"} при публичен FRONTEND_URL (${fe}). ` +
      "Secure-cookie и HSTS се задействат САМО при NODE_ENV=production — иначе " +
      "сесийната cookie пътува без Secure флаг. Задай NODE_ENV=production и рестартирай."
    );
  }
}
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`❌ Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}
// Примерни тайни от .env.example → отказ при старт (lib/envGuard.js). Преди сървърът
// тръгваше „здрав“ с тях, а примерният API_SECRET отваряше вътрешните маршрути.
const envCheck = envProblems(process.env);
for (const w of envCheck.warn) console.warn(`⚠️  ${w}`);
if (envCheck.fatal.length) {
  console.error(`❌ Refusing to start with placeholder/invalid configuration: ${envCheck.fatal.join("; ")}`);
  process.exit(1);
}

// Живият Stripe с непълна карта на цените е по-опасен от изключен Stripe:
// checkout за конфигурираните тарифи работи, но webhook-ът не разпознава цената
// и пада на резервния клон „premium“ — клиент плаща White-label и получава
// Premium. Парите влизат, правата са грешни, нищо не гърми. Крещим при старт.
// (VPS-аджията, одит 07.08.2026)
//
// v3.3 — плащанията са Discord-first (lib/billing.js). Stripe картата на цените
// има значение САМО ако Stripe все още ПРОДАВА (BILLING_PROVIDER=stripe|both);
// при Discord-only липсващи SKU-та са същият клас дефект: бутонът за покупка
// в бота и магазинът в таблото мълчат, а клиентът няма как да плати.
{
  const { billingProvider, stripePurchasesEnabled, discordPurchasesEnabled, missingDiscordBillingConfig } =
    await import("./lib/billing.js");
  if (process.env.STRIPE_SECRET_KEY && stripePurchasesEnabled()) {
    const { missingStripePrices } = await import("./lib/premium.js");
    const gaps = missingStripePrices();
    if (gaps.length) {
      console.error(
        `❌ Stripe е активен, но ${gaps.length} цени липсват: ${gaps.join(", ")}. ` +
        "Плащане по такава тарифа ще даде ГРЕШЕН план. Пусни scripts/stripe-setup.sh " +
        "и попълни стойностите от изхода му."
      );
    }
  }
  if (discordPurchasesEnabled()) {
    const gaps = missingDiscordBillingConfig();
    if (gaps.length) {
      console.error(
        `❌ BILLING_PROVIDER=${billingProvider()}, но Discord монетизацията е непълна: ${gaps.join(", ")}. ` +
        "Без тях няма бутон за покупка в бота и няма магазин в таблото — виж docs/DISCORD_MONETIZATION.md."
      );
    }
  }
}

import authRouter from "./routes/auth.js";
import serversRouter from "./routes/servers.js";
import panelsRouter from "./routes/panels.js";
import formsRouter from "./routes/forms.js";
import ticketsRouter from "./routes/tickets.js";
import applicationsRouter from "./routes/applications.js";
import adminRouter from "./routes/admin.js";
import stripeRouter from "./routes/stripe.js";
import discordEntitlementsRouter from "./routes/discordEntitlements.js";
import topggRouter from "./routes/topgg.js";
import botRouter from "./routes/bot.js";
import exportRouter from "./routes/export.js";
import verificationRouter from "./routes/verification.js";
import botV18Router from "./routes/bot_v18.js";
import webhooksRouter from "./routes/webhooks.js";
import automationRouter from "./routes/automation.js";
import billingRouter from "./routes/billing.js";
import mfaRouter from "./routes/mfa.js";
import adminOpsRouter from "./routes/adminOps.js";
import adminManageRouter from "./routes/adminManage.js"; // v51 CRUD: игра по сървъри, поддръжка, white-label, потребители
import analyticsRouter from "./routes/analytics.js";
import statusRouter from "./routes/status.js";
import publicApiRouter, { apiKeyManagementRouter } from "./routes/publicApi.js";
import archiveRouter from "./routes/archive.js";
import supportRouter from "./routes/support.js";
import backupsRouter from "./routes/backups.js";
import botBackupsRouter from "./routes/bot_backups.js";
import botSetupRouter from "./routes/bot_setup.js";
import v1Router from "./routes/v1.js";
import gdprRouter from "./routes/gdpr.js";
import kbRouter from "./routes/kb.js";
import cannedRouter from "./routes/canned.js";
import reactionRolesRouter from "./routes/reactionroles.js";
import gameRouter from "./routes/game.js";           // v50 Server Season (табло)
import botGameRouter from "./routes/bot_game.js";    // v50 Server Season (бот)
import botCompanionsRouter from "./routes/bot_companions.js"; // v50 Server Season — спътници (бот)
import botMinigamesRouter from "./routes/bot_minigames.js";   // v50 Server Season — Counting, куестове, trivia (бот)
import honeypotRouter from "./routes/honeypot.js";            // v52 — капан за спам ботове (табло)
import botHoneypotRouter from "./routes/bot_honeypot.js";     // v52 — капан за спам ботове (бот)
import tempRolesRouter from "./routes/tempRoles.js";            // v72 — временни роли (табло)
import botTempRolesRouter from "./routes/bot_temp_roles.js";     // v72 — временни роли (бот)
import "./services/scheduler.js"; // Start background jobs
import { prisma } from "./lib/prisma.js";
import { ensureEncryptionKeyChecked, encryptionKeyMismatch } from "./lib/encryptionKeyCheck.js";
import { csrfOriginGuard } from "./middleware/csrfOrigin.js";
import { ipKeyGenerator, ipLimiterOptions } from "./lib/ipKey.js";
import { sessionCookieName, sessionCookieOptions, clearLegacySessionCookie } from "./lib/sessionCookie.js";

const app = express();
const PORT = process.env.PORT || 3000;

// Trust the reverse-proxy chain — production has TWO hops in front of Express
// (host nginx/Caddy → frontend-container nginx → backend). Trusting only 1 hop
// would make every client share the docker-gateway IP, so the 20/15min auth
// limiter would rate-limit ALL logins globally. "loopback" + "uniquelocal"
// trusts local/private-range proxies regardless of exact hop count.
app.set("trust proxy", ["loopback", "uniquelocal"]);

// ─── Middleware ────────────────────────────────────────────────────────────────

// Helmet with production-grade security headers.
// CSP is relaxed for the API (it doesn't serve HTML, only JSON).
// HSTS is enforced in production only.
app.use(
  helmet({
    // CSP е изключен ГЛОБАЛНО, но твърдението „API-то не сервира HTML" беше
    // НЕВЯРНО (одит етап 10, 12.08.2026): архивните транскрипти се сервират
    // точно оттук — `/archive/ticket/:id` и `/api/tickets/archives/:id` —
    // и съдържат потребителско съдържание с лични данни.
    //
    // Днес това е безопасно, защото ВСЯКА от двете врати слага СВОЙ, по-строг
    // CSP (`default-src 'none'`, нула скриптове) — виж routes/archive.js
    // (secureHtml) и routes/tickets.js. Тоест защитата съществува, но е
    // per-route: нов HTML маршрут БЕЗ собствен CSP няма да получи нищо по
    // подразбиране. Който добавя такъв, слага и заглавията.
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    hsts: process.env.NODE_ENV === "production" ? {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
      preload: true, // HSTS preload list eligibility per standard 4
    } : false,
  })
);
// :url в двата формата е адресът с query частта — без нея всеки вход през Discord оставяше
// `code`/`state` в лога, а всеки транскрипт — токена си. От 17.12.2026 остава само пътят
// (logPath): политиката обещава „път“, а списък на опасните параметри изостава от новите.
morgan.token("url", (req) => logPath(req.originalUrl || req.url));
// В продукция редът пази само IP, време, метод, път и статус (К8.1, политиката и ROPA — К8.3).
// „combined“ пишеше и препращача (`Referer` с `?t=` към транскрипт е пълен ключ, без маскиране),
// и браузъра — идентификатор без цел. Пътят минава през подменения :url горе.
morgan.format("supreme", ':remote-addr [:date[iso]] ":method :url" :status');
app.use(morgan(process.env.NODE_ENV === "production" ? "supreme" : "dev"));

// Stripe webhooks need raw body — mount BEFORE express.json()
app.use(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  (req, _res, next) => {
    req.rawBody = req.body;
    next();
  }
);

app.use(express.json({ limit: "1mb" }));
// express.urlencoded е МАХНАТ (10.10.2026): API-то приема само JSON, а
// парсерът за HTML форми беше единственото, което правеше класическа CSRF
// форма от съседен поддомейн валидна заявка. Нищо входящо не ползва форми.

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true,
  })
);

const PgSession = connectPgSimple(session);

app.use(clearLegacySessionCookie());
app.use(
  session({
    store: new PgSession({
      conString: process.env.DATABASE_URL,
      tableName: "express_sessions",
      createTableIfMissing: true,
      pruneSessionInterval: 60 * 60, // prune expired sessions every hour (seconds)
    }),
    name: sessionCookieName(), // „__Host-sid“ в продукция (lib/sessionCookie.js)
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      ...sessionCookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    },
  })
);


// ─── Rate Limiting ─────────────────────────────────────────────────────────────
// Global limiter: 200 req/min per IP for all API routes
const globalLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 60 * 1000,
  max: 200,
  store: redisStore("rl:global"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests — please slow down" },
  // Never limit health checks; never throttle the Stripe webhook — it is
  // signature-verified + idempotent, and 429s would make Stripe retry (a burst
  // of events from few egress IPs could otherwise trip the per-IP limit).
  // ВНИМАНИЕ: лимитерът е монтиран с app.use("/api", …), затова `req.path` е
  // ОТНОСИТЕЛЕН на mount точката ("/stripe/webhook"), не пълният път. Условието
  // по-долу дълго време сравняваше с "/api/stripe/webhook" и НИКОГА не съвпадаше
  // — тоест инвариантът „webhook-ът е извън лимитера“ беше записан, но не
  // изпълнен. Ползваме originalUrl (без query частта), който е абсолютен.
  // Проверено с изпълнен express експеримент (Продавача, 07.08.2026).
  skip: (req) => {
    const path = (req.originalUrl || "").split("?")[0];
    // `/api/bot` се пропуска СЪЗНАТЕЛНО: той има свой, по-подходящ лимитер
    // (botLimiter, 600/мин). Досега важаха И ДВАТА, тоест реалният таван за
    // бота беше 200/мин — един процес с един адрес, който при активен сървър
    // (логване на съобщения, тикети, верификации) го надхвърля лесно и започва
    // да получава 429 от собствения ни backend. Маршрутът и без това е зад
    // requireBotSecret + защитата срещу налучкване. (Червен екип, 12.08.2026)
    return path === "/api/health"
      || path === "/api/stripe/webhook"
      || path.startsWith("/api/bot/");
  },
});

// Stricter limiter for auth endpoints to prevent brute force / OAuth abuse.
// САМО за входа (login + callback), не за целия /api/auth: таблото вика
// GET /api/auth/me при всяко зареждане и 20 зареждания от един адрес (офис,
// NAT) заключваха входа за 15 минути (Кодаджията, 10.10.2026).
const authLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  store: redisStore("rl:auth"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts — please try again in 15 minutes" },
});

// Strict limiter for bot-internal endpoints (should only be called by 1 bot process)
const botLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 60 * 1000,
  max: 600, // 10/s — generous for message logging
  store: redisStore("rl:bot"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Bot endpoint rate limit exceeded" },
});

// Публичният архив на транскрипти. Той е ИЗВЪН /api, значи глобалният лимитер
// изобщо не го покриваше — единственият напълно неавтентикиран маршрут, който
// чете от базата и при липсващ транскрипт го ГЕНЕРИРА наново (скъпо: всички
// съобщения на тикета + сглобяване на HTML). Токенът пази съдържанието, но не
// пази ресурса: познат линк, пуснат в цикъл, е безплатен товар върху базата.
const archiveLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 60 * 1000,
  max: 60,
  store: redisStore("rl:archive"),
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many requests — please slow down",
});

// `/support` е публично пренасочване извън `/api` (значи и извън общия лимитер).
// Евтино е (стойността е в паметта), но анонимен адрес без таван е покана за цикъл.
const supportLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 60 * 1000,
  max: 60,
  store: redisStore("rl:support"),
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many requests — please slow down",
});

// Вторият фактор: отделен, по-широк лимит само за опитите (не-GET) — над
// гарда срещу налучкване по потребител в routes/mfa.js.
const mfaLimiter = rateLimit({
  keyGenerator: ipKeyGenerator, // IPv6 по /56 (lib/ipKey.js)
  validate: ipLimiterOptions.validate, // v8 не разпознава нашия /56 помощник
  windowMs: 15 * 60 * 1000,
  max: 30,
  store: redisStore("rl:mfa"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many second-factor attempts — please try again in 15 minutes" },
});

app.use("/api", globalLimiter);
app.use(["/api/auth/login", "/api/auth/callback"], authLimiter);
app.use("/api/auth/mfa", (req, res, next) => (req.method === "GET" ? next() : mfaLimiter(req, res, next)));
app.use("/api/bot", botLimiter);
// CSRF: промените под /api — само от нашия Origin (middleware/csrfOrigin.js).
app.use("/api", csrfOriginGuard);
app.use("/archive", archiveLimiter);

// ─── Health check MUST come before any auth-protected routers ──────────────
app.get("/api/health", async (_req, res) => {
  // Статично `{status:"ok"}` значеше, че контейнерът се обявява за здрав при
  // МЪРТВА база — Docker никога не го рестартира, а всяка заявка се проваля.
  // Liveness трябва да отразява реалната зависимост, не факта, че Express слуша.
  // (Наблюдателят, 07.08.2026)
  // БЕЗ `uptime` в отговора (одит по сигурност, 08.09.2026): маршрутът е
  // публичен, без автентикация и извън лимитера. Времето от последния рестарт
  // казва на непознат кога е бил последният деплой/срив — тоест кога паметта на
  // процеса е била празна. Никой наш консуматор не го четеше (smoke.sh гледа
  // само `database`, Docker — само кода), а публичната status страница има свой
  // маршрут. Информация без потребител вътре е информация само за нападател.
  try {
    await prisma.$queryRaw`SELECT 1`;
    // VP4(3) — fail-closed: сменен ENCRYPTION_KEY смесва два ключа в базата (lib/encryptionKeyCheck.js).
    // Проверката е веднъж на процес; без `enc1:` редове (нова инсталация) не пречи.
    await ensureEncryptionKeyChecked();
    if (encryptionKeyMismatch()) {
      return res.status(503).json({ status: "degraded", database: "up", encryption: "key_mismatch" });
    }
    res.json({ status: "ok", database: "up" });
  } catch (err) {
    console.error("[health] базата е недостъпна:", err?.message);
    res.status(503).json({ status: "degraded", database: "down" });
  }
});

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use("/api/auth", authRouter);
app.use("/api/status", statusRouter);         // v2.1 Public status page (no auth) — MUST come before /api catch-alls
app.use("/api/servers", serversRouter);
app.use("/api/panels", panelsRouter);
app.use("/api/forms", formsRouter);
app.use("/api/tickets", ticketsRouter);
app.use("/api/applications", applicationsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/stripe", stripeRouter);
app.use("/api/discord", discordEntitlementsRouter); // v3.0 Native Discord monetization (entitlement events from the bot)
app.use("/api/topgg", topggRouter);           // top.gg vote webhook (secret-gated) + публичен брояч
app.use("/api/bot", botRouter); // Internal bot <-> API communication
app.use("/api/export", exportRouter);
app.use("/api/verification", verificationRouter);
app.use("/api/bot", botV18Router);           // v1.8 polls/giveaways/sticky/schedule bot endpoints
app.use("/api/automation", automationRouter); // v1.8 dashboard CRUD for polls/giveaways/sticky/scheduled + commands catalog
app.use("/api/auth/mfa", mfaRouter);
app.use("/api/admin", adminOpsRouter);        // v3.4 System · Security · Billing · Fleet · DSR (същите гардове + MFA)         // v3.4 Втори фактор (TOTP) — задължителен за staff
app.use("/api/admin", adminManageRouter);     // v51 — игра по сървъри · поддръжка · white-label · потребители (същите гардове + MFA)
app.use("/api/billing", billingRouter);       // v3.3 Доставчико-неутрално състояние на плащанията (Discord-first)
app.use("/api/analytics", analyticsRouter);   // v2.1 Heatmap, leaderboard, funnel
app.use("/api/apikeys", apiKeyManagementRouter); // v2.1 API key CRUD (dashboard-authed)
app.use("/api/kb", kbRouter);                 // v3.1 Knowledge base CRUD (dashboard-authed)
app.use("/api/reactionroles", reactionRolesRouter); // v3.2 Reaction roles CRUD + spawn (dashboard-authed)
app.use("/api/game", gameRouter);                   // v50 Server Season — настройки/магазин/класация (dashboard-authed)
app.use("/api/bot", botGameRouter);                 // v50 Server Season — XP партиди, /daily, профил, магазин (bot secret)
app.use("/api/bot", botCompanionsRouter);           // v50 Server Season — спътници: поява/улавяне/хранене/размяна (bot secret)
app.use("/api/bot", botMinigamesRouter);            // v50 Server Season — Counting, куестове, trivia (bot secret)
app.use("/api/honeypot", honeypotRouter);           // v52 — капан за спам ботове (dashboard-authed)
app.use("/api/bot", botHoneypotRouter);             // v52 — капан за спам ботове (bot secret)
app.use("/api/temp-roles", tempRolesRouter);        // v72 — временни роли (dashboard-authed)
app.use("/api/bot", botTempRolesRouter);            // v72 — временни роли (bot secret)
app.use("/public/v1", publicApiRouter);       // v2.1 Public REST API (bearer token)
app.use("/archive", archiveRouter);           // v2.1 Public ticket transcript viewer
app.use("/support", supportLimiter, supportRouter); // v56 Публично пренасочване към сървъра за поддръжка (целта — от конзолата на главния акаунт)
// apikeys.js (файлът-примамка) е ИЗТРИТ на 09.08.2026: немонтиран, но с втори
// дрейфнал списък scope-ове, от който v1.js внасяше requireApiKey — направи
// /api/v1/server вечно 403 и подлъга и одитори. Едното определение живее в
// lib/apiKeyAuth.js.
app.use("/api/canned", cannedRouter);        // v29 табло за готовите отговори (одит 09.08.2026)
app.use("/api/v1", v1Router);                 // v2.1 Public API (bearer-authed)
app.use("/api/gdpr", gdprRouter);             // GDPR Articles 15, 17, 20 + DSA abuse reports
app.use("/api/backups", backupsRouter);       // v57 резервни копия на сървъра (docs/BACKUP_SPEC.md)
app.use("/api/bot", botBackupsRouter);        // v57 резервни копия — страната на бота (bot secret)
app.use("/api/bot", botSetupRouter);          // /setup wizard → чернова на тикет панел (bot secret)

// ── webhooksRouter е ПОСЛЕДЕН, и това е СЪЩЕСТВЕНО ──────────────────────────
// Той се монтира на ГОЛ "/api" (маршрутите му са с форма /api/:serverId/webhooks,
// /api/events, /api/:serverId/panels/:panelId/duplicate), а вътре има
// router.use(requireAuth, loadUser). В Express 4 това middleware се изпълнява за
// ВСЯКА заявка под /api, която стигне дотук — БЕЗ значение дали някой негов
// маршрут съвпада.
//
// Досега стоеше по средата на списъка, затова всичко монтирано СЛЕД него минаваше
// първо през сесийната автентикация. За session-authed рутери това беше само
// двойна работа, но /api/v1 е BEARER-authed (API ключ, не сесия) → requireAuth
// го отрязваше с 401, преди v1Router изобщо да бъде достигнат.
// Тоест ЦЯЛОТО публично REST API — платена Premium функция — беше мъртво.
// (Кодаджията, 07.08.2026; доказано с изпълнен Express репро)
//
// Ако добавяш нов рутер под /api, добави го НАД този ред.
app.use("/api", webhooksRouter);

// ─── Error handler ────────────────────────────────────────────────────────────

// Sentry must capture errors before the response is sent
if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app);
}

app.use((err, req, res, _next) => {
  // `err.message` НЕ отива при клиента. Prisma слага в съобщението пълния път
  // до файла, ОКОЛНИТЕ РЕДОВЕ ИЗХОДЕН КОД и самата заявка — тоест невалидна
  // дата в query параметър връщаше на всеки любопитен наш сорс и вътрешната ни
  // схема. `errorFormat` по подразбиране носи сниппета и в production.
  // (Разбивача, 07.08.2026 — доказано с PoC)
  //
  // Клиентът получава общо съобщение + идентификатор, с който да намерим точния
  // случай в логовете. 4xx-ите, които сами си слагат `status` и `expose`,
  // остават четими — те са предвидени съобщения, не изтекли вътрешности.
  const status = err.status || 500;
  const id = Math.random().toString(36).slice(2, 10);
  // 3.18.1 (K4/R6): без целия обект на грешката — в него е тялото на счупения JSON (`err.body`).
  // Трето ревю (K1): статусът в лога е този от отговора; при 5xx — кадрите без съобщението (K3/R1).
  console.error(...errorLogArgs(err, req, id, status));
  if (status < 500 && err.expose !== false && err.message) {
    return res.status(status).json({ error: err.message, errorId: id });
  }
  res.status(status).json({ error: "Internal Server Error", errorId: id });
});

const server = app.listen(PORT, () => {
  console.log(`🚀 Backend API running on http://localhost:${PORT}`);
  // VP4(3): ключът се сверява с базата още при старт — известието тръгва, без да чака първия health.
  ensureEncryptionKeyChecked().catch(() => {});
  // ГДПР ретенцията и дунингът се планират от services/scheduler.js (job()
  // обвивка: lock + Sentry + пулс + CRON_TZ) — одит 09.08.2026.
});

// ─── Graceful shutdown ────────────────────────────────────────────────────────
process.on("SIGTERM", () => {
  console.log("SIGTERM received — shutting down gracefully");
  server.close(() => process.exit(0));
});
process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
