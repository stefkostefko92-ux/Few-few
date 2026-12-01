import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

// ── Module mocks ────────────────────────────────────────────────────────────
// We exercise the real Express app + routers + middleware + zod + argon2, but
// stub the external infrastructure (Postgres, Redis, email, Discord) so the
// suite needs no running services.

// In-memory user table standing in for prisma.user.
interface FakeUser {
  id: string;
  email: string;
  passwordHash: string | null;
  displayName: string;
  locale: string;
  role: string;
  emailVerified: boolean;
  banned: boolean;
  banReason: string | null;
  banUntil: Date | null;
  tokenVersion: number;
  deletedAt: Date | null;
  chips: bigint;
  gems: number;
  xp: number;
  level: number;
  vipTier: string;
  termsAcceptedAt: Date | null;
  lastSeenAt: Date | null;
}

const users = new Map<string, FakeUser>();
let idSeq = 0;

// A Prisma P2002 (unique-constraint) error look-alike. The route checks
// `e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"`.
class FakeKnownRequestError extends Error {
  code: string;
  constructor(code: string) {
    super(`prisma error ${code}`);
    this.code = code;
  }
}

vi.mock("@aso/db", () => {
  const userDelegate = {
    create: vi.fn(async ({ data }: { data: Partial<FakeUser> }) => {
      if ([...users.values()].some((u) => u.email === data.email)) {
        throw new FakeKnownRequestError("P2002");
      }
      const user: FakeUser = {
        id: `user_${++idSeq}`,
        email: data.email!,
        passwordHash: data.passwordHash ?? null,
        displayName: data.displayName ?? "Player",
        locale: data.locale ?? "bg",
        role: "PLAYER",
        emailVerified: false,
        banned: false,
        banReason: null,
        banUntil: null,
        tokenVersion: 0,
        deletedAt: null,
        chips: 0n,
        gems: 0,
        xp: 0,
        level: 1,
        vipTier: "NONE",
        termsAcceptedAt: data.termsAcceptedAt ?? null,
        lastSeenAt: null,
      };
      users.set(user.id, user);
      return user;
    }),
    findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
      if (where.id) return users.get(where.id) ?? null;
      if (where.email) return [...users.values()].find((u) => u.email === where.email) ?? null;
      return null;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const user = users.get(where.id);
      if (!user) throw new Error("user not found");
      // Поддържа Prisma `{ increment: n }` (напр. tokenVersion при нулиране на парола).
      for (const [k, v] of Object.entries(data)) {
        const cur = (user as unknown as Record<string, unknown>)[k];
        (user as unknown as Record<string, unknown>)[k] =
          v && typeof v === "object" && "increment" in v && typeof cur === "number"
            ? cur + (v as { increment: number }).increment
            : v;
      }
      return user;
    }),
    // Условното вдигане на изтекъл бан (isBanActive).
    updateMany: vi.fn(
      async ({ where, data }: { where: { id: string; banUntil?: { lte?: Date } }; data: Partial<FakeUser> }) => {
        const user = users.get(where.id);
        const lte = where.banUntil?.lte;
        if (!user || !user.banned || !user.banUntil || (lte && user.banUntil > lte)) return { count: 0 };
        Object.assign(user, data);
        return { count: 1 };
      },
    ),
  };

  // OAuth links (resolveOAuthUser): none exist up front; create just records.
  const oAuthAccountDelegate = {
    findUnique: vi.fn(async () => null),
    create: vi.fn(async ({ data }: { data: unknown }) => data),
  };

  return {
    prisma: { user: userDelegate, oAuthAccount: oAuthAccountDelegate },
    Prisma: { PrismaClientKnownRequestError: FakeKnownRequestError },
    AuthTokenType: { EMAIL_VERIFY: "EMAIL_VERIFY", PASSWORD_RESET: "PASSWORD_RESET" },
    OAuthProvider: { GOOGLE: "GOOGLE", FACEBOOK: "FACEBOOK" },
  };
});

// Redis denylist: isRevoked() calls redis.exists — return 0 (not revoked).
// Отменените с „Изход“ refresh токени (rt-revoked:*) — единственото, което
// тестовете пазят в „Redis“; останалото е без състояние.
const revokedRefresh = new Map<string, string>();
vi.mock("../redis.js", () => ({
  redis: {
    exists: vi.fn(async (k: string) => (revokedRefresh.has(k) ? 1 : 0)),
    get: vi.fn(async (k: string) => revokedRefresh.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => {
      if (k.startsWith("rt-revoked:")) revokedRefresh.set(k, v);
      return "OK";
    }),
    del: vi.fn(async () => 1),
    call: vi.fn(async () => null),
  },
  pingRedis: vi.fn(async () => true),
}));

// Email + auth-token issuance + Discord are best-effort side effects; stub them.
vi.mock("../email/mailer.js", () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock("../auth/authTokens.js", () => ({
  issueAuthToken: vi.fn(async () => ({ raw: "verify-token-raw-value-1234567890" })),
  consumeAuthToken: vi.fn(async () => null),
}));
vi.mock("../integrations/discord.js", () => ({
  notifyRegistration: vi.fn(),
  notifyPurchase: vi.fn(),
  notifyVip: vi.fn(),
}));

// ── Helpers ─────────────────────────────────────────────────────────────────

const { createApp } = await import("./../app.js");
const app = createApp();

const ORIGIN = "http://localhost:4502"; // matches vitest.setup CORS_ORIGINS

function validRegister(overrides: Record<string, unknown> = {}) {
  return {
    email: `player${++idSeq}@example.com`,
    password: "correct-horse-battery",
    displayName: "Тестер",
    acceptedTerms: true,
    ...overrides,
  };
}

/** Pull a named cookie value out of a Set-Cookie header array. */
function cookieValue(setCookie: string[] | undefined, name: string): string | undefined {
  const line = (setCookie ?? []).find((c) => c.startsWith(`${name}=`));
  return line?.split(";")[0]?.split("=").slice(1).join("=");
}

beforeEach(() => {
  revokedRefresh.clear();
  users.clear();
});

afterEach(() => {
  vi.clearAllMocks();
});

// ── register ────────────────────────────────────────────────────────────────

describe("POST /api/auth/register", () => {
  it("happy path: 201 + sets the access cookie", async () => {
    const body = validRegister();
    const res = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: body.email, displayName: body.displayName });
    expect(res.body.user.passwordHash).toBeUndefined();

    const setCookie = res.headers["set-cookie"] as unknown as string[];
    expect(cookieValue(setCookie, "aso_at")).toBeTruthy();
    expect(cookieValue(setCookie, "aso_rt")).toBeTruthy();
  });

  it("rejects missing acceptedTerms with a validation error", async () => {
    const body = validRegister();
    delete (body as Record<string, unknown>).acceptedTerms;
    const res = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("rejects a weak password via zod", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .set("Origin", ORIGIN)
      .send(validRegister({ password: "short" }));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("rejects an invalid email via zod", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .set("Origin", ORIGIN)
      .send(validRegister({ email: "not-an-email" }));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("returns 409 email_taken on a duplicate registration", async () => {
    const body = validRegister();
    await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);
    const res = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("email_taken");
  });
});

// ── login ───────────────────────────────────────────────────────────────────

describe("POST /api/auth/login", () => {
  async function registerUser(password = "correct-horse-battery") {
    const body = validRegister({ password });
    await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);
    return body;
  }

  it("200 + Set-Cookie on valid credentials", async () => {
    const body = await registerUser();
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: body.email, password: body.password });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(body.email);
    const setCookie = res.headers["set-cookie"] as unknown as string[];
    expect(cookieValue(setCookie, "aso_at")).toBeTruthy();
  });

  it("401 on wrong password", async () => {
    const body = await registerUser();
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: body.email, password: "wrong-password-entirely" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("returns the SAME generic error for an unknown email (no enumeration)", async () => {
    const body = await registerUser();
    const wrongPw = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: body.email, password: "wrong-password-entirely" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "nobody@example.com", password: "wrong-password-entirely" });

    expect(unknownEmail.status).toBe(wrongPw.status);
    expect(unknownEmail.body).toEqual(wrongPw.body);
  });
});

// ── me / refresh / logout ─────────────────────────────────────────────────────

describe("GET /api/auth/me", () => {
  it("401 without a cookie", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("200 with the access cookie issued by register", async () => {
    const body = validRegister();
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);
    const setCookie = reg.headers["set-cookie"] as unknown as string[];

    const res = await request(app).get("/api/auth/me").set("Cookie", setCookie);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(body.email);
  });
});

describe("POST /api/auth/refresh & /logout", () => {
  it("refresh with the refresh cookie issues fresh auth cookies", async () => {
    const reg = await request(app)
      .post("/api/auth/register")
      .set("Origin", ORIGIN)
      .send(validRegister());
    const setCookie = reg.headers["set-cookie"] as unknown as string[];

    const res = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", setCookie);

    expect(res.status).toBe(200);
    const fresh = res.headers["set-cookie"] as unknown as string[];
    expect(cookieValue(fresh, "aso_at")).toBeTruthy();
    expect(cookieValue(fresh, "aso_rt")).toBeTruthy();
  });

  it("refresh without a refresh cookie is 401", async () => {
    const res = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN);
    expect(res.status).toBe(401);
  });

  it("logout clears the auth cookies", async () => {
    const res = await request(app).post("/api/auth/logout").set("Origin", ORIGIN);
    expect(res.status).toBe(200);
    const setCookie = (res.headers["set-cookie"] as unknown as string[]) ?? [];
    // clearCookie emits the cookie with an empty value + an Expires in the past.
    expect(setCookie.some((c) => c.startsWith("aso_at=;"))).toBe(true);
    expect(setCookie.some((c) => c.startsWith("aso_rt=;"))).toBe(true);
  });
});

// ── CSRF origin guard ─────────────────────────────────────────────────────────

describe("CSRF origin guard on /api/*", () => {
  it("rejects a non-GET request with a disallowed Origin (403)", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example.com")
      .send({ email: "a@b.com", password: "x" });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("csrf_origin");
  });

  it("passes a non-GET request with an allowed Origin", async () => {
    // Reaches the handler (validation 400), i.e. NOT blocked by the CSRF guard.
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "not-an-email", password: "" });

    expect(res.status).not.toBe(403);
  });

  it("passes a non-GET request with no Origin (non-browser client)", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "not-an-email", password: "" });

    expect(res.status).not.toBe(403);
  });
});

// ── Временни банове: изтичат сами ─────────────────────────────────────────────

describe("temp bans expire on their own (not only via the admin panel)", () => {
  async function registerAndBan(banUntil: Date | null) {
    const input = validRegister();
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(input);
    const user = [...users.values()].find((u) => u.email === input.email)!;
    Object.assign(user, { banned: true, banReason: "спам", banUntil });
    return { input, user, cookies: reg.headers["set-cookie"] as unknown as string[] };
  }

  it("an expired temp ban lets the player log in and is lifted in the DB", async () => {
    const { input, user } = await registerAndBan(new Date(Date.now() - 60_000));
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: input.email, password: input.password });
    expect(res.status).toBe(200);
    expect(user.banned).toBe(false);
    expect(user.banReason).toBeNull();
    expect(user.banUntil).toBeNull();
  });

  it("an active temp ban refuses login with the reason and the expiry", async () => {
    const until = new Date(Date.now() + 86_400_000);
    const { input, user } = await registerAndBan(until);
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: input.email, password: input.password });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: "banned", message: "спам", until: until.toISOString() });
    expect(user.banned).toBe(true);
  });

  it("a permanent ban refuses login with until = null", async () => {
    const { input } = await registerAndBan(null);
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: input.email, password: input.password });
    expect(res.status).toBe(403);
    expect(res.body.error.until).toBeNull();
  });

  it("refresh and /me also honor an expired ban (and still refuse an active one)", async () => {
    const expired = await registerAndBan(new Date(Date.now() - 1000));
    const refresh = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", expired.cookies);
    expect(refresh.status).toBe(200);
    const me = await request(app).get("/api/auth/me").set("Cookie", expired.cookies);
    expect(me.status).toBe(200);

    const active = await registerAndBan(new Date(Date.now() + 60_000));
    const refused = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", active.cookies);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("banned");
  });
});

// ── Нулиране на парола прекратява другите сесии ─────────────────────────────

describe("password reset ends every other session (tokenVersion)", () => {
  it("an old refresh cookie is 401 after a reset; a fresh login's cookie works", async () => {
    const { consumeAuthToken } = await import("../auth/authTokens.js");
    const input = validRegister();
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(input);
    const oldCookies = reg.headers["set-cookie"] as unknown as string[];
    const user = [...users.values()].find((u) => u.email === input.email)!;

    vi.mocked(consumeAuthToken).mockResolvedValueOnce(user.id);
    const reset = await request(app)
      .post("/api/auth/reset-password")
      .set("Origin", ORIGIN)
      .send({ token: "reset-token-raw-value-1234567890", password: "brand-new-password-42" });
    expect(reset.status).toBe(200);
    expect(user.tokenVersion).toBe(1);

    const stale = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", oldCookies);
    expect(stale.status).toBe(401);

    const login = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: input.email, password: "brand-new-password-42" });
    expect(login.status).toBe(200);
    const fresh = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", ORIGIN)
      .set("Cookie", login.headers["set-cookie"] as unknown as string[]);
    expect(fresh.status).toBe(200);
  });

  it("a legacy refresh token without a version counts as version 0", async () => {
    const input = validRegister();
    await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(input);
    const user = [...users.values()].find((u) => u.email === input.email)!;
    const legacy = jwt.sign({ sub: user.id }, process.env.JWT_REFRESH_SECRET!, { algorithm: "HS256", expiresIn: 60 });

    const ok = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${legacy}`);
    expect(ok.status).toBe(200);

    user.tokenVersion = 1; // напр. след нулиране на паролата
    const stale = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${legacy}`);
    expect(stale.status).toBe(401);
  });
});

// ── Денилист по време: отменя само вече издадените access токени ─────────────

describe("revocation is time-based (role change must not lock the player out)", () => {
  it("rejects an access token issued before the revocation, accepts one issued after", async () => {
    const { redis } = await import("../redis.js");
    const input = validRegister();
    await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(input);
    const user = [...users.values()].find((u) => u.email === input.email)!;
    const now = Math.floor(Date.now() / 1000);
    const token = (iat: number) =>
      jwt.sign({ sub: user.id, role: "PLAYER", locale: "bg", iat }, process.env.JWT_SECRET!, { algorithm: "HS256" });

    vi.mocked(redis.get).mockResolvedValue(String(now));
    const old = await request(app).get("/api/auth/me").set("Cookie", `aso_at=${token(now - 30)}`);
    expect(old.status).toBe(401);
    const fresh = await request(app).get("/api/auth/me").set("Cookie", `aso_at=${token(now + 1)}`);
    expect(fresh.status).toBe(200);

    // Легаси стойност „1“ (отпреди промяната) отменя всичко.
    vi.mocked(redis.get).mockResolvedValue("1");
    const legacy = await request(app).get("/api/auth/me").set("Cookie", `aso_at=${token(now + 1)}`);
    expect(legacy.status).toBe(401);
    // Обратно към „Redis“ на теста (денилистът на refresh токените живее в него).
    vi.mocked(redis.get).mockImplementation(async (k: string) => revokedRefresh.get(k) ?? null);
  });
});

describe("OAuth не дели акаунт с този, който е заел имейла (pre-hijack)", () => {
  it("свързване с непотвърден локален акаунт маха чуждата парола и прекратява сесиите му", async () => {
    const email = "victim@example.com";
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(validRegister({ email }));
    expect(reg.status).toBe(201);
    const id = [...users.values()].find((u) => u.email === email)!.id;

    const { resolveOAuthUser } = await import("./auth.js");
    const linked = await resolveOAuthUser("GOOGLE" as never, {
      providerAccountId: "g-1",
      email,
      emailVerified: true,
      displayName: "Victim",
    });
    expect(linked?.id).toBe(id);
    const row = users.get(id)!;
    expect(row.emailVerified).toBe(true);
    expect(row.passwordHash).toBeNull();
    expect(row.tokenVersion).toBe(1); // старият refresh токен на заелия вече не важи
    // Отменят се токените ДО предишната секунда — новата OAuth сесия (същата секунда) важи.
    const { redis } = await import("../redis.js");
    const revokedAt = Number(vi.mocked(redis.set).mock.calls.at(-1)![1]);
    expect(revokedAt).toBeLessThan(Math.floor(Date.now() / 1000));

    const login = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email, password: "correct-horse-battery" });
    expect(login.status).toBe(401);
  });

  it("потвърден локален акаунт си пази паролата при свързване", async () => {
    const email = "owner@example.com";
    await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(validRegister({ email }));
    const row = [...users.values()].find((u) => u.email === email)!;
    row.emailVerified = true;
    const hash = row.passwordHash;

    const { resolveOAuthUser } = await import("./auth.js");
    await resolveOAuthUser("GOOGLE" as never, { providerAccountId: "g-2", email, emailVerified: true, displayName: "O" });
    expect(users.get(row.id)!.passwordHash).toBe(hash);
    expect(users.get(row.id)!.tokenVersion).toBe(0);
  });
});

describe("CSRF: Origin, който го има, но не е истински произход", () => {
  it("`Origin: null` (sandbox iframe, data:, file:) → 403, не „без Origin“", async () => {
    const res = await request(app).post("/api/auth/logout").set("Origin", "null");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("csrf_origin");
  });
});

describe("грешно тяло на заявката е 4xx, не 500", () => {
  it("невалиден JSON → 400 bad_request", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("bad_request");
  });

  it("твърде голямо тяло → 413", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ email: "a@b.c", password: "x".repeat(200_000) }));
    expect(res.status).toBe(413);
  });
});

describe("вътрешният маршрут за резултати не е публичен", () => {
  it("през публичния прокси (X-Forwarded-For) → 404, дори с правилната тайна", async () => {
    const res = await request(app)
      .post("/api/progression/internal/match")
      .set("X-Forwarded-For", "203.0.113.7")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET ?? "dev-internal-secret-change-me")
      .send({});
    expect(res.status).toBe(404);
  });

  it("директно, но с грешна тайна → 403", async () => {
    const res = await request(app)
      .post("/api/progression/internal/match")
      .set("x-internal-secret", "wrong-secret-wrong-secret")
      .send({});
    expect(res.status).toBe(403);
  });
});

describe("изход: краят на сесията е и край на refresh токена", () => {
  async function loggedIn() {
    const body = validRegister();
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(body);
    const cookies = reg.headers["set-cookie"] as unknown as string[];
    return { at: cookieValue(cookies, "aso_at")!, rt: cookieValue(cookies, "aso_rt")!, email: body.email };
  }

  it("след изход старият refresh токен (напр. откраднато копие) не подновява сесия", async () => {
    const { rt } = await loggedIn();
    await request(app).post("/api/auth/logout").set("Origin", ORIGIN).set("Cookie", `aso_rt=${rt}`).expect(200);
    const again = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${rt}`);
    expect(again.status).toBe(401);
  });

  it("изходът на едно устройство не изкарва другото (отделен refresh токен)", async () => {
    const { rt, email } = await loggedIn();
    const login = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email, password: "correct-horse-battery" });
    const rt2 = cookieValue(login.headers["set-cookie"] as unknown as string[], "aso_rt")!;
    expect(rt2).not.toBe(rt);
    await request(app).post("/api/auth/logout").set("Origin", ORIGIN).set("Cookie", `aso_rt=${rt}`).expect(200);
    const other = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${rt2}`);
    expect(other.status).toBe(200);
  });

  it("„Изход от всички устройства“ спира всеки refresh токен (tokenVersion)", async () => {
    const { at, rt } = await loggedIn();
    const res = await request(app).post("/api/auth/logout-all").set("Origin", ORIGIN).set("Cookie", `aso_at=${at}`);
    expect(res.status).toBe(200);
    const again = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${rt}`);
    expect(again.status).toBe(401);
  });

  it("„Изход от всички устройства“ без вход → 401", async () => {
    expect((await request(app).post("/api/auth/logout-all").set("Origin", ORIGIN)).status).toBe(401);
  });
});

describe("ротация на refresh токена", () => {
  async function session() {
    const reg = await request(app).post("/api/auth/register").set("Origin", ORIGIN).send(validRegister());
    return cookieValue(reg.headers["set-cookie"] as unknown as string[], "aso_rt")!;
  }

  it("след подновяване старият токен спира да подновява (след толеранса за паралелни табове)", async () => {
    const old = await session();
    const r1 = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${old}`);
    expect(r1.status).toBe(200);
    // Втори таб в същия миг — още минава.
    const sameMoment = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${old}`);
    expect(sameMoment.status).toBe(200);
    // След толеранса — откраднатото старо копие е мъртво.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31_000);
    try {
      const later = await request(app).post("/api/auth/refresh").set("Origin", ORIGIN).set("Cookie", `aso_rt=${old}`);
      expect(later.status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });
});
