// backend/src/__tests__/webhookUrlAtRest.test.js
// К9 (docs/AGENCY_REMOVAL_SPEC.md) — адресът на изходящия уебкук е ТАЙНА.
//
// Защо: адресът на Discord уебкук (https://discord.com/api/webhooks/<id>/<token>)
// Е самото право за писане в канала. Досега `Webhook.url` стоеше в открит текст и
// GET/POST/PUT го връщаха цял на всеки с „Manage Server“ (verify-critic CC8).
//
// Договорът (К9.1–К9.2):
//   • POST/PUT пазят `url` шифрован (`encrypt`); PUT без `url` не го пипа.
//   • Доставката ползва `decryptSafe(hook.url)`; стар открит ред пак се доставя.
//   • Ключова грешка → постоянен провал; шифротекстът НИКОГА не е адрес.
//   • Отговорите махат `url` и дават `urlPreview` (произход + път, последният
//     сегмент маскиран с „••••“).
//
// Тестовете са поведенчески: реалният Express маршрут, реалният
// `encrypt`/`decryptSafe`, реалната `deliverWebhook`; мокнати са само базата,
// мрежата (axios) и DNS. Кодът за К9 още не съществува — тестовете падат на
// липсващото поведение, не на синтаксис.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const KEY_A = randomBytes(32).toString("hex");
const KEY_B = randomBytes(32).toString("hex");
process.env.ENCRYPTION_KEY = KEY_A;

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "u1", globalRole: "USER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));
vi.mock("../lib/premium.js", () => ({
  requirePremium: () => (_req, _res, next) => next(),
  getServerTier: async () => ({ plan: "premium", limits: { webhooks: 10 } }),
  planHasFeature: () => true,
}));

// Мрежата и DNS: нито една истинска заявка. Публичен адрес за SSRF проверката.
const axiosPost = vi.fn();
vi.mock("axios", () => ({ default: { post: (...a) => axiosPost(...a) } }));
const dnsLookup = vi.fn();
vi.mock("dns/promises", () => ({ lookup: (...a) => dnsLookup(...a) }));

const { default: router } = await import("../routes/webhooks.js");
const { encrypt, decryptSafe } = await import("../lib/crypto.js");
const { deliverWebhook } = await import("../services/webhooks.js");

const SID = "111111111111111111";
// Токенът се сглобява в runtime — литерален Discord уебкук адрес събужда secret-scan.
const TOKEN = ["Tok", "en", "Zz9_-Qq77"].join("");
const DISCORD_URL = `https://discord.com/api/webhooks/123456789012345678/${TOKEN}`;
const PLAIN_URL = "https://example.com/h";

const CIPHERTEXT_RE = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i; // iv:tag:тяло

const baseHook = (over = {}) => ({
  id: "w1", serverId: SID, name: "n", url: encrypt(PLAIN_URL), secret: null,
  events: ["TICKET_OPEN"], enabled: true, createdBy: "u1", ...over,
});

function app() {
  const a = express();
  a.use(express.json());
  a.use("/api/servers", router);
  return a;
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env.ENCRYPTION_KEY = KEY_A;
  dnsLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  axiosPost.mockResolvedValue({ status: 200, data: "ok" });
  prismaMock.webhook.count.mockResolvedValue(0);
  prismaMock.webhook.findFirst.mockResolvedValue({ id: "w1" });
  prismaMock.webhook.findUnique.mockResolvedValue({ failCount: 0 });
  prismaMock.webhook.create.mockImplementation(async ({ data }) => baseHook({ ...data }));
  prismaMock.webhook.update.mockImplementation(async ({ data }) => baseHook({ ...data }));
});
afterEach(() => { process.env.ENCRYPTION_KEY = KEY_A; });

const body = (over = {}) => ({ name: "n", url: DISCORD_URL, events: ["TICKET_OPEN"], ...over });

describe("К9.1 — адресът се шифрова при запис", () => {
  it("POST: в базата влиза шифротекст, който се дешифрира до подадения адрес", async () => {
    await request(app()).post(`/api/servers/${SID}/webhooks`).send(body()).expect(201);
    const data = prismaMock.webhook.create.mock.calls[0][0].data;
    expect(data.url).not.toBe(DISCORD_URL);
    expect(data.url).toMatch(CIPHERTEXT_RE);
    expect(decryptSafe(data.url)).toBe(DISCORD_URL);
    // Нито едно друго поле от записа не носи токена (напр. през разпръскване на тялото).
    expect(JSON.stringify(data)).not.toContain(TOKEN);
  });

  it("PUT с нов адрес: записва шифротекст на новия адрес", async () => {
    await request(app()).put(`/api/servers/${SID}/webhooks/w1`).send({ url: DISCORD_URL }).expect(200);
    const data = prismaMock.webhook.update.mock.calls[0][0].data;
    expect(data.url).not.toBe(DISCORD_URL);
    expect(decryptSafe(data.url)).toBe(DISCORD_URL);
    expect(JSON.stringify(data)).not.toContain(TOKEN);
  });

  it("PUT без `url` НЕ пипа адреса (нито го зачиства, нито го презаписва)", async () => {
    await request(app()).put(`/api/servers/${SID}/webhooks/w1`).send({ name: "ново име" }).expect(200);
    const data = prismaMock.webhook.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("url");
    expect(data.name).toBe("ново име");
  });

  it("проверката за SSRF става върху ОТКРИТИЯ адрес: частен адрес → 400, нищо не се записва", async () => {
    const r = await request(app()).post(`/api/servers/${SID}/webhooks`).send(body({ url: "https://127.0.0.1/x" }));
    expect(r.status).toBe(400);
    expect(prismaMock.webhook.create).not.toHaveBeenCalled();
    const p = await request(app()).put(`/api/servers/${SID}/webhooks/w1`).send({ url: "https://127.0.0.1/x" });
    expect(p.status).toBe(400);
    expect(prismaMock.webhook.update).not.toHaveBeenCalled();
  });
});

describe("К9.2 — отговорите не връщат адреса, а `urlPreview`", () => {
  it("POST: без `url`, с `urlPreview`; токенът не се вижда никъде в тялото", async () => {
    const r = await request(app()).post(`/api/servers/${SID}/webhooks`).send(body()).expect(201);
    expect(r.body).not.toHaveProperty("url");
    expect(typeof r.body.urlPreview).toBe("string");
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
    // Произход + път, последният сегмент маскиран (в спеца: …/webhooks/123…/••••).
    expect(r.body.urlPreview).toMatch(/^https:\/\/discord\.com\/api\/webhooks\/\d+…?\/••••$/);
  });

  it("PUT: същото — без `url`, с `urlPreview` (и когато адресът не е пипан)", async () => {
    const withUrl = await request(app()).put(`/api/servers/${SID}/webhooks/w1`).send({ url: DISCORD_URL }).expect(200);
    expect(withUrl.body).not.toHaveProperty("url");
    expect(withUrl.body.urlPreview).toMatch(/\/••••$/);
    expect(JSON.stringify(withUrl.body)).not.toContain(TOKEN);

    const without = await request(app()).put(`/api/servers/${SID}/webhooks/w1`).send({ name: "x" }).expect(200);
    expect(without.body).not.toHaveProperty("url");
    expect(without.body.urlPreview).toBe("https://example.com/••••");
  });

  it("GET списък: прегледът се смята от ДЕШИФРИРАНИЯ адрес; шифротекстът не излиза", async () => {
    const stored = encrypt(DISCORD_URL);
    prismaMock.webhook.findMany.mockResolvedValue([baseHook({ url: stored })]);
    const r = await request(app()).get(`/api/servers/${SID}/webhooks`).expect(200);
    expect(r.body[0]).not.toHaveProperty("url");
    expect(r.body[0].urlPreview).toMatch(/^https:\/\/discord\.com\/api\/webhooks\/\d+…?\/••••$/);
    expect(JSON.stringify(r.body)).not.toContain(stored);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
  });

  it("GET: стар открит ред също се показва само като преглед", async () => {
    prismaMock.webhook.findMany.mockResolvedValue([baseHook({ url: DISCORD_URL })]);
    const r = await request(app()).get(`/api/servers/${SID}/webhooks`).expect(200);
    expect(r.body[0]).not.toHaveProperty("url");
    expect(r.body[0].urlPreview).toMatch(/\/••••$/);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
  });

  it("преглед: последният сегмент и заявката (?...) се маскират/махат, произходът и пътят остават", async () => {
    prismaMock.webhook.findMany.mockResolvedValue([
      baseHook({ url: encrypt("https://hooks.example.com/services/abc123SECRET?key=QUERYSECRET") }),
    ]);
    const r = await request(app()).get(`/api/servers/${SID}/webhooks`).expect(200);
    const preview = r.body[0].urlPreview;
    expect(preview.startsWith("https://hooks.example.com/services/")).toBe(true);
    expect(preview.endsWith("/••••")).toBe(true);
    expect(preview).not.toContain("abc123SECRET");
    expect(preview).not.toContain("QUERYSECRET");
    expect(preview).not.toContain("?");
  });

  it("преглед на адрес с един сегмент: произход + „/••••“", async () => {
    prismaMock.webhook.findMany.mockResolvedValue([baseHook({ url: encrypt(PLAIN_URL) })]);
    const r = await request(app()).get(`/api/servers/${SID}/webhooks`).expect(200);
    expect(r.body[0].urlPreview).toBe("https://example.com/••••");
  });

  it("грешен ключ: шифротекст с грешен ключ не се сервира нито като `url`, нито в прегледа", async () => {
    const stored = encrypt(DISCORD_URL);
    process.env.ENCRYPTION_KEY = KEY_B; // сменен/липсващ ключ
    prismaMock.webhook.findMany.mockResolvedValue([baseHook({ url: stored })]);
    const r = await request(app()).get(`/api/servers/${SID}/webhooks`).expect(200);
    expect(r.body[0]).not.toHaveProperty("url");
    expect(!r.body[0].urlPreview).toBe(true); // null — няма какво да се покаже
    expect(JSON.stringify(r.body)).not.toContain(stored);
  });
});

describe("К9.1 — доставката ползва decryptSafe(hook.url)", () => {
  const noSleep = vi.fn();

  it("шифрован адрес → заявката отива към ДЕШИФРИРАНИЯ адрес", async () => {
    await deliverWebhook(baseHook({ url: encrypt(PLAIN_URL) }), "{}", { sleep: noSleep });
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(axiosPost.mock.calls[0][0]).toBe(PLAIN_URL);
  });

  it("стар открит ред пак се доставя (миграция „при следващ запис“)", async () => {
    await deliverWebhook(baseHook({ url: PLAIN_URL }), "{}", { sleep: noSleep });
    expect(axiosPost).toHaveBeenCalledTimes(1);
    expect(axiosPost.mock.calls[0][0]).toBe(PLAIN_URL);
  });

  it("ключова грешка → постоянен провал: шифротекстът не става адрес, няма повторения", async () => {
    const stored = encrypt(PLAIN_URL);
    process.env.ENCRYPTION_KEY = KEY_B;
    await deliverWebhook(baseHook({ url: stored }), "{}", { sleep: noSleep });
    // Нищо не е излязло навън и DNS не е питан за шифротекста.
    expect(axiosPost).not.toHaveBeenCalled();
    for (const call of dnsLookup.mock.calls) expect(String(call[0])).not.toContain(stored.slice(0, 12));
    // Постоянен (не преходен) провал: без изчакване за повторен опит…
    expect(noSleep).not.toHaveBeenCalled();
    // …но провалът се отчита (броячът расте), за да се изключи след 10.
    const updates = prismaMock.webhook.update.mock.calls.map((c) => c[0].data);
    expect(updates.some((d) => d.failCount?.increment === 1)).toBe(true);
  });
});
