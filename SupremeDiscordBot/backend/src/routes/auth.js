// backend/src/routes/auth.js
import { Router } from "express";
import { isBlacklistActive } from "../lib/blacklist.js";
import { randomBytes } from "crypto";
import { encrypt } from "../lib/crypto.js";
import { discordAxios } from "../lib/discordHttp.js";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser } from "../middleware/auth.js";
import { SUPPORTED_LANGUAGES, isSupportedLanguage } from "../lib/languages.js";
import { sessionCookieName, sessionCookieOptions } from "../lib/sessionCookie.js";

const router = Router();

const DISCORD_API = "https://discord.com/api/v10";

// ─── GET /api/auth/login ──────────────────────────────────────────────────────
// Redirect the user to Discord's OAuth2 consent page

router.get("/login", (req, res) => {
  // CSRF protection: bind the OAuth flow to this session via `state`
  const state = randomBytes(16).toString("hex");
  req.session.oauthState = state;
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: process.env.DISCORD_REDIRECT_URI,
    response_type: "code",
    // `email` — иска се САМО за транзакционни известия по абонамента (изтичащ
    // пробен период, провалено плащане). Основание: GDPR чл. 6(1)(б) —
    // изпълнение на договора. Ако Discord върне сесия без имейл (потребителят
    // може да откаже scope-а), логинът пак минава — имейлът е незадължителен.
    // ВНИМАНИЕ: разширен scope → Discord показва отново екрана за съгласие на
    // вече свързаните потребители (очаквано, не е грешка).
    scope: "identify email guilds",
    state,
  });
  req.session.save(() => res.redirect(`https://discord.com/oauth2/authorize?${params}`));
});

// ─── GET /api/auth/callback ───────────────────────────────────────────────────
// Discord redirects here after the user authorises (or declines)

// Входът идва от адресната лента — недоверен. Повторен параметър
// (`?code=a&code=b`) Express го дава като масив; схемата го отхвърля.
const callbackQuerySchema = z.object({
  code: z.string().min(1).max(512).optional(),
  state: z.string().max(128).optional(),
  error: z.string().max(64).optional(),
});

// Отговорът на Discord при провалена обмяна на кода. Пазим САМО кода на
// грешката и HTTP статуса — никога кода за достъп, токени или потребителски данни.
function discordErrorOf(err) {
  const data = err?.response?.data;
  return {
    status: err?.response?.status ?? null,
    error: typeof data?.error === "string" ? data.error : (err?.code || "unknown"),
  };
}

const toFrontend = (res, path) => res.redirect(`${process.env.FRONTEND_URL}${path}`);

const persistSession = (req) =>
  new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));

router.get("/callback", async (req, res) => {
  const parsed = callbackQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    console.warn("OAuth callback: rejected malformed query");
    return toFrontend(res, "/?error=oauth_failed");
  }
  const { code, state, error } = parsed.data;

  // Validate the CSRF state issued in /login (single-use)
  const expectedState = req.session.oauthState;
  delete req.session.oauthState;

  // Потребителят е натиснал „Cancel“ в Discord → `?error=access_denied`, без код.
  // Всяка друга грешка от Discord (server_error, temporarily_unavailable,
  // invalid_scope…) НЕ е отказ на човека — пише се в дневника като наш провал.
  if (error === "access_denied") return toFrontend(res, "/?error=oauth_denied");
  if (error) {
    console.warn(`OAuth callback: discord error=${/^[a-z_]{1,64}$/.test(error) ? error : "other"}`);
    return toFrontend(res, "/?error=oauth_failed");
  }
  if (!code) return toFrontend(res, "/?error=no_code");

  if (!state || !expectedState || state !== expectedState) {
    // Същият адрес, отворен втори път. Типичен случай: браузърът вече е пратил
    // заявката, после е показал предупреждение (напр. Safe Browsing) и при
    // „Продължи“ я праща отново — първата заявка е изконсумирала state и кода.
    // Вписана сесия → входът вече е минал, няма грешка за показване. Кодът НЕ
    // се ползва в този клон, затова това не отваря login CSRF.
    if (req.session.userId) return toFrontend(res, "/dashboard");
    console.warn(`OAuth callback: state ${expectedState ? "mismatch" : "missing in session"}`);
    return toFrontend(res, "/?error=oauth_expired");
  }

  // Коя стъпка е паднала — за дневника, без съдържание от заявката.
  let step = "state";
  try {
    // Изразходваният state се записва в хранилището ПРЕДИ кодът да тръгне към
    // Discord. Иначе изтриването живее само в паметта до края на отговора и
    // повторна заявка със същата бисквитка (напр. при „Продължи“ след
    // предупреждение на браузъра) минава проверката и праща кода втори път.
    await persistSession(req);

    // 1. Exchange code for tokens
    step = "token";
    const tokenRes = await discordAxios.post(
      `${DISCORD_API}/oauth2/token`,
      new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: process.env.DISCORD_REDIRECT_URI,
      }),
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    );

    const { access_token, refresh_token, expires_in } = tokenRes.data;

    // 2. Fetch Discord user info
    step = "me";
    const userRes = await discordAxios.get(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    const discordUser = userRes.data;

    // Имейлът идва от /users/@me само при одобрен scope `email`. Пазим го
    // единствено за транзакционни известия по абонамента (GDPR чл. 6(1)(б) —
    // изпълнение на договора). Празен низ третираме като липсващ, за да не
    // запишем "" в базата. Непотвърден имейл (verified=false) НЕ записваме —
    // изпращане до непотвърден адрес е доставка към чужд/неверен получател.
    const email =
      typeof discordUser.email === "string" && discordUser.email.trim() && discordUser.verified === true
        ? discordUser.email.trim()
        : null;

    // 3. Determine global role
    //    Main Owner is hardcoded from env — cannot be changed through the UI
    const isMainOwner = discordUser.id === process.env.MAIN_OWNER_ID;

    // 4. Upsert user in database
    step = "db";
    const user = await prisma.user.upsert({
      where: { id: discordUser.id },
      create: {
        id: discordUser.id,
        username: discordUser.username,
        discriminator: discordUser.discriminator || "0",
        avatar: discordUser.avatar,
        email,
        globalRole: isMainOwner ? "MAIN_OWNER" : "USER",
      },
      update: {
        username: discordUser.username,
        discriminator: discordUser.discriminator || "0",
        avatar: discordUser.avatar,
        // Само при наличен имейл — иначе логин без одобрен `email` scope би
        // ИЗТРИЛ вече записания адрес и би спрял транзакционните известия.
        ...(email && { email }),
        // Preserve existing role except if this is the Main Owner
        ...(isMainOwner && { globalRole: "MAIN_OWNER" }),
      },
    });

    if (isBlacklistActive(user)) {
      return res.redirect(`${process.env.FRONTEND_URL}/?error=blacklisted`);
    }

    // 5. Clean up expired sessions, then store new one
    await prisma.session.deleteMany({
      where: { userId: user.id, expiresAt: { lt: new Date() } },
    });

    const oauthRow = await prisma.session.create({
      data: {
        userId: user.id,
        // Discord OAuth tokens encrypted at rest (AES-256-GCM), like customBotToken.
        accessToken: encrypt(access_token),
        refreshToken: encrypt(refresh_token),
        expiresAt: new Date(Date.now() + expires_in * 1000),
      },
    });

    // Session fixation защита: регенерирай session id при login, за да не може
    // предварително подхвърлена от нападателя сесия да се повиши до
    // автентикирана (OWASP A07). Пренасяме userId в НОВАТА сесия.
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error("Session regenerate error:", regenErr.message);
        return res.redirect(`${process.env.FRONTEND_URL}/?error=session_failed`);
      }
      req.session.userId = user.id;
      // К4.1: id на реда с OAuth токените — за да го изтрием при изход.
      if (oauthRow?.id) req.session.oauthSessionId = oauthRow.id;
      req.session.save(() => res.redirect(`${process.env.FRONTEND_URL}/dashboard`));
    });
  } catch (err) {
    const { status, error: discordError } = discordErrorOf(err);
    // Само имена и кодове — никога err.message (може да носи данни от заявката).
    console.error(`OAuth callback error: step=${step} status=${status} error=${discordError} type=${err?.name ?? "Error"}`);
    // `invalid_grant` при обмяната = кодът е изтекъл или вече използван —
    // потребителят просто влиза наново. Всичко друго (напр. `invalid_client`
    // при сгрешен DISCORD_CLIENT_SECRET) е проблем на нашата настройка.
    const expired = step === "token" && discordError === "invalid_grant";
    toFrontend(res, expired ? "/?error=oauth_expired" : "/?error=oauth_failed");
  }
});

// ─── GET /api/auth/me ─────────────────────────────────────────────────────────

router.get("/me", requireAuth, loadUser, async (req, res) => {
  const { id, username, discriminator, avatar, globalRole, language } = req.user;
  // v3.4 — таблото решава от тук дали да покаже записване/потвърждение на
  // втория фактор преди админ конзолата (без втора заявка при всеки рендер).
  const { mfaPolicyFor } = await import("../middleware/mfa.js");
  const mfa = mfaPolicyFor(req.user, req.session);
  res.json({
    id,
    username,
    discriminator,
    avatar,
    globalRole,
    language: language || "en",
    mfa: { enabled: mfa.enabled, required: mfa.required, enrollmentRequired: mfa.enrollmentRequired, verifiedInSession: mfa.verifiedInSession },
    avatarUrl: (() => {
      if (avatar) {
        const ext = avatar.startsWith('a_') ? 'gif' : 'png';
        return `https://cdn.discordapp.com/avatars/${id}/${avatar}.${ext}`;
      }
      try {
        return `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(id) >> BigInt(22)) % 6}.png`;
      } catch {
        return `https://cdn.discordapp.com/embed/avatars/0.png`;
      }
    })(),
  });
});

// PATCH /api/auth/me — update user preferences (language etc.)
router.patch("/me", requireAuth, loadUser, async (req, res, next) => {
  const { language } = req.body || {};
  if (language && !isSupportedLanguage(language)) {
    return res.status(400).json({ error: `Unsupported language. Allowed: ${SUPPORTED_LANGUAGES.join(", ")}` });
  }
  try {
    const updated = await (await import("../lib/prisma.js")).prisma.user.update({
      where: { id: req.user.id },
      data: { language },
      select: { language: true },
    });
    res.json(updated);
  } catch (err) { next(err); }
});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

router.post("/logout", async (req, res) => {
  // К4.2: първо трием нашето копие на OAuth токените (по id на реда; за стара сесия
  // без id — всички редове на потребителя). Без вход — нищо (`where` без userId би
  // изтрило редовете на всички). Грешка тук не бива да спира изхода.
  try {
    const { userId, oauthSessionId } = req.session || {};
    if (typeof oauthSessionId === "string" && oauthSessionId) {
      await prisma.session.delete({ where: { id: oauthSessionId } });
    } else if (typeof userId === "string" && userId) {
      await prisma.session.deleteMany({ where: { userId } });
    }
  } catch (e) {
    console.error(`Logout: OAuth row delete failed type=${e?.name ?? "Error"}`);
  }
  req.session.destroy((err) => {
    // Токените вече са изтрити; грешка на хранилището на express сесиите не е
    // причина да лъжем клиента — бисквитката се чисти и отговорът е `{ ok: true }`.
    if (err) console.error(`Logout: session destroy failed type=${err?.name ?? "Error"}`);
    res.clearCookie(sessionCookieName(), sessionCookieOptions());
    res.json({ ok: true });
  });
});

export default router;
