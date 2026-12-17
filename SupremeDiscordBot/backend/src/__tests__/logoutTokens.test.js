// backend/src/__tests__/logoutTokens.test.js
// К4 (CC1) на docs/AGENCY_REMOVAL_SPEC.md — изходът от таблото трие нашето копие на Discord
// OAuth токените.
//
// ДЕФЕКТЪТ: `POST /api/auth/logout` само унищожава бисквитната сесия. Редът в `sessions`
// (шифрованите access/refresh токени на Discord) оставаше до изтичането си — а политиката
// обещава „изтриват се при изход“. Решение на собственика: трием нашето копие, без отмяна при
// Discord (поведението на отмяната не е проверено).
//
// Тестът върви през ИСТИНСКИ express-session с хранилище, което записва реда на събитията:
// триенето на реда трябва да стане ПРЕДИ `session.destroy` и да оцелее при грешка на хранилището.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import session from "express-session";
import request from "supertest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.FRONTEND_URL = "https://app.test";
process.env.DISCORD_CLIENT_ID = "client-id-test";
process.env.DISCORD_CLIENT_SECRET = "client-secret-test";
process.env.DISCORD_REDIRECT_URI = "https://app.test/api/auth/callback";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/crypto.js", () => ({ encrypt: (v) => `enc(${v})`, decryptSafe: (v) => v }));

const axiosPost = vi.fn();
const axiosGet = vi.fn();
vi.mock("axios", () => ({ default: { post: (...a) => axiosPost(...a), get: (...a) => axiosGet(...a) } }));

const { default: authRouter } = await import("../routes/auth.js");

const USER = "111111111111111111";
const OTHER_ROW = "oauth-row-of-another-device";
const ROW = "oauth-row-1";

let events;
let storeFails;

/** Хранилище, което помни кога е извикано `destroy` и може да се счупи по заявка. */
class RecordingStore extends session.MemoryStore {
  destroy(sid, cb) {
    events.push("store.destroy");
    if (storeFails) return cb(new Error("session store down"));
    return super.destroy(sid, cb);
  }
}

function makeApp() {
  const app = express();
  app.use(session({
    name: "sid",
    secret: "test-session-secret",
    resave: false,
    saveUninitialized: false,
    store: new RecordingStore(),
    cookie: { httpOnly: true, sameSite: "lax" },
  }));
  // Стара сесия: вписан потребител БЕЗ id на OAuth реда (създадена преди това издание).
  app.post("/__legacy-login", (req, res) => {
    req.session.userId = USER;
    req.session.save(() => res.json({ ok: true }));
  });
  app.get("/__probe", (req, res) => res.json({ oauthSessionId: req.session.oauthSessionId ?? null, userId: req.session.userId ?? null }));
  app.use("/api/auth", authRouter);
  return app;
}

const sidOf = (res) => (res.headers["set-cookie"] || []).map((c) => c.split(";")[0]).find((c) => c.startsWith("sid="));

/** Пълният вход през callback → бисквитка на нова сесия, носеща id на OAuth реда. */
async function loginViaDiscord(app, { rowId = ROW } = {}) {
  axiosPost.mockResolvedValue({ data: { access_token: "access-token-secret", refresh_token: "refresh-token-secret", expires_in: 604800 } });
  axiosGet.mockResolvedValue({ data: { id: USER, username: "tester", discriminator: "0", avatar: null } });
  prismaMock.user.upsert.mockResolvedValue({ id: USER, isBlacklisted: false, blacklistedUntil: null });
  prismaMock.session.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.session.create.mockResolvedValue({ id: rowId });

  const start = await request(app).get("/api/auth/login");
  const state = new URL(start.headers.location).searchParams.get("state");
  const cb = await request(app).get(`/api/auth/callback?code=code-123&state=${state}`).set("Cookie", sidOf(start));
  expect(cb.status).toBe(302);
  expect(cb.headers.location).toBe("https://app.test/dashboard");
  // Събитията от самия вход (чистенето на изтекли редове) не са предмет на изхода.
  events.length = 0;
  prismaMock.session.deleteMany.mockClear();
  prismaMock.session.delete.mockClear();
  return sidOf(cb);
}

/** Всички опити да се изтрие ред от `sessions` — и през delete, и през deleteMany. */
function sessionRowDeletes() {
  return [
    ...prismaMock.session.delete.mock.calls.map(([a]) => a?.where ?? {}),
    ...prismaMock.session.deleteMany.mock.calls.map(([a]) => a?.where ?? {}),
  ];
}

beforeEach(() => {
  vi.resetAllMocks();
  events = [];
  storeFails = false;
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  // Всяко триене на ред от sessions се вписва в същия дневник като destroy на хранилището.
  prismaMock.session.delete.mockImplementation(async () => { events.push("row.deleted"); return {}; });
  prismaMock.session.deleteMany.mockImplementation(async () => { events.push("row.deleted"); return { count: 1 }; });
});

describe("К4.1 — при вход id-то на OAuth реда се пази в сесията", () => {
  it("req.session.oauthSessionId е id-то на новия Session ред (в НОВАТА, регенерирана сесия)", async () => {
    const app = makeApp();
    const cookie = await loginViaDiscord(app);
    const probe = await request(app).get("/__probe").set("Cookie", cookie);
    expect(probe.body).toEqual({ oauthSessionId: ROW, userId: USER });
  });
});

describe("К4.2 — POST /api/auth/logout трие OAuth реда преди да унищожи сесията", () => {
  it("изтрива точно реда на тази сесия, а не редовете на другите устройства", async () => {
    const app = makeApp();
    const cookie = await loginViaDiscord(app);
    const res = await request(app).post("/api/auth/logout").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const deletes = sessionRowDeletes();
    expect(deletes.length, "редът не е изтрит").toBeGreaterThan(0);
    for (const where of deletes) {
      expect(where, "триенето трябва да е по id на реда — иначе сваля и другите устройства").toHaveProperty("id", ROW);
    }
    expect(JSON.stringify(deletes)).not.toContain(OTHER_ROW);
  });

  it("редът се трие ПРЕДИ session.destroy", async () => {
    const app = makeApp();
    const cookie = await loginViaDiscord(app);
    await request(app).post("/api/auth/logout").set("Cookie", cookie);
    expect(events).toEqual(["row.deleted", "store.destroy"]);
  });

  it("грешка на хранилището на сесиите → пак { ok: true }, а редът вече е изтрит", async () => {
    const app = makeApp();
    const cookie = await loginViaDiscord(app);
    storeFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app).post("/api/auth/logout").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(events[0]).toBe("row.deleted");
    expect(sessionRowDeletes().length).toBeGreaterThan(0);
  });

  it("стара сесия без id → трият се всички Session редове на потребителя", async () => {
    const app = makeApp();
    const legacy = await request(app).post("/__legacy-login");
    const cookie = sidOf(legacy);
    expect(cookie, "тестовата сесия не е създадена").toBeTruthy();

    const res = await request(app).post("/api/auth/logout").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const deletes = sessionRowDeletes();
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toMatchObject({ userId: USER });
    expect(deletes[0]).not.toHaveProperty("id");
    expect(events).toEqual(["row.deleted", "store.destroy"]);
  });

  it("неавтентикиран изход не трие нищо — `where` без userId би изтрило редовете на ВСИЧКИ", async () => {
    const app = makeApp();
    const res = await request(app).post("/api/auth/logout");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(sessionRowDeletes()).toEqual([]);
  });
});

describe("К4.3 — политиката казва какво наистина правим", () => {
  const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
  const privacy = readFileSync(join(SRC, "..", "..", "frontend", "src", "pages", "PrivacyPage.jsx"), "utf8");

  const oauthLine = () => {
    const items = [...privacy.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    return items.find((li) => /Discord OAuth2 tokens/.test(li));
  };

  it("реда за Discord OAuth2 токените го има (иначе тестът е сляп)", () => {
    expect(oauthLine(), "няма ред за OAuth2 токените в раздела за срокове").toBeTruthy();
  });

  it("токените се изтриват при изход и при изтриване на акаунта", () => {
    const li = oauthLine();
    expect(li).toMatch(/deleted/i);
    expect(li).toMatch(/log ?out|sign(?:ing)?[- ]?out/i);
    expect(li).toMatch(/account deletion|deleting (?:your|the) account|delete (?:your|the) account|deletion of (?:your|the) account/i);
  });

  it("няма „revoked“ — не отменяме токените при Discord", () => {
    expect(oauthLine()).not.toMatch(/revoke/i);
    expect(privacy).not.toMatch(/revoked (?:at|with|by) Discord/i);
  });
});
