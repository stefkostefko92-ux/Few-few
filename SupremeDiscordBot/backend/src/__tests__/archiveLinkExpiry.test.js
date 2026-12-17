// backend/src/__tests__/archiveLinkExpiry.test.js
// К5 (CC5) на docs/AGENCY_REMOVAL_SPEC.md — линковете към транскриптите изтичат след 30 дни.
// (Миграцията v66 — колоната и обновяването на старите токени — е извън този файл.)
//
// ДЕФЕКТЪТ: публичен адрес с 128-битова тайна отваря транскрипта на всеки, който го има, ЗАВИНАГИ.
// Решение на собственика: оповестяваме в политиката И линкът спира да работи след 30 дни.
//   • `archiveTokenMatches(ticket, token, now)` е false при празен или минал `archiveTokenExpiresAt`;
//   • `ensureArchiveToken` прави НОВ токен при липсващ или изтекъл; валиден НЕ се удължава;
//   • и двете публични врати четат колоната и отговарят еднакво (404) за изтекъл и за грешен токен;
//   • списъкът в таблото дава на екипа работещ линк (изтеклият се подменя, валидният не се пипа).
//
// Върви през истинските маршрути; мокът на `ticket.findUnique` връща САМО избраните от `select` полета,
// та маршрут, който не чете колоната, да не получава срока „по случайност“.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/bruteForce.js", () => ({
  check: vi.fn(async () => ({ blocked: false })),
  recordFailure: vi.fn(async () => {}),
  recordSuccess: vi.fn(async () => {}),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "111111111111111111" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));

const DAY = 24 * 60 * 60 * 1000;
const TOKEN = "0123456789abcdef0123456789abcdef";
const SID = "222222222222222222";

const loadModule = () => import("../lib/archiveToken.js");

/** Подава САМО полетата от `select` — като истинска Prisma. */
function selectOnly(row) {
  return async ({ select } = {}) => {
    if (!select) return { ...row };
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("К5.5 — една константа", () => {
  it("ARCHIVE_LINK_DAYS = 30 в lib/archiveToken.js", async () => {
    const m = await loadModule();
    expect(m.ARCHIVE_LINK_DAYS).toBe(30);
  });
});

describe("К5.2 — archiveTokenMatches проверява срока", () => {
  const now = new Date("2027-01-10T12:00:00Z");

  it("правилен токен и срок в бъдещето → true", async () => {
    const { archiveTokenMatches } = await loadModule();
    const ticket = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(now.getTime() + DAY) };
    expect(archiveTokenMatches(ticket, TOKEN, now)).toBe(true);
  });

  it("правилен токен, но archiveTokenExpiresAt е null → false", async () => {
    const { archiveTokenMatches } = await loadModule();
    expect(archiveTokenMatches({ archiveToken: TOKEN, archiveTokenExpiresAt: null }, TOKEN, now)).toBe(false);
    expect(archiveTokenMatches({ archiveToken: TOKEN }, TOKEN, now)).toBe(false);
  });

  it("правилен токен, но срокът е минал → false", async () => {
    const { archiveTokenMatches } = await loadModule();
    const ticket = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(now.getTime() - 1000) };
    expect(archiveTokenMatches(ticket, TOKEN, now)).toBe(false);
  });

  it("граница: срокът е точно сега (<= now) → false", async () => {
    const { archiveTokenMatches } = await loadModule();
    expect(archiveTokenMatches({ archiveToken: TOKEN, archiveTokenExpiresAt: new Date(now.getTime()) }, TOKEN, now)).toBe(false);
    expect(archiveTokenMatches({ archiveToken: TOKEN, archiveTokenExpiresAt: new Date(now.getTime() + 1) }, TOKEN, now)).toBe(true);
  });

  it("без трети аргумент ползва текущото време", async () => {
    const { archiveTokenMatches } = await loadModule();
    expect(archiveTokenMatches({ archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() + DAY) }, TOKEN)).toBe(true);
    expect(archiveTokenMatches({ archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() - DAY) }, TOKEN)).toBe(false);
  });

  it("срок в бъдещето не оправдава грешен токен", async () => {
    const { archiveTokenMatches } = await loadModule();
    const ticket = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(now.getTime() + DAY) };
    expect(archiveTokenMatches(ticket, "f".repeat(32), now)).toBe(false);
    expect(archiveTokenMatches(ticket, null, now)).toBe(false);
  });
});

describe("К5.3 — ensureArchiveToken", () => {
  const approx = (d, expectedMs, slack = 10_000) => {
    expect(d, "archiveTokenExpiresAt не е записан като Date").toBeInstanceOf(Date);
    return Math.abs(d.getTime() - expectedMs) <= slack;
  };

  it("липсващ токен → нов токен и archiveTokenExpiresAt = сега + 30 дни", async () => {
    const { ensureArchiveToken } = await loadModule();
    const client = { ticket: { findUnique: vi.fn(selectOnly({ archiveToken: null, archiveTokenExpiresAt: null })), update: vi.fn(async () => ({})) } };

    const t0 = Date.now();
    const token = await ensureArchiveToken("t1", undefined, client);

    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(client.ticket.update).toHaveBeenCalledTimes(1);
    const { where, data } = client.ticket.update.mock.calls[0][0];
    expect(where).toEqual({ id: "t1" });
    expect(data.archiveToken).toBe(token);
    expect(data.archiveTokenExpiresAt).toBeInstanceOf(Date);
    expect(approx(data.archiveTokenExpiresAt, t0 + 30 * DAY)).toBe(true);
  });

  it("явно подаден null (редът е прочетен без токен) → нов токен със срок", async () => {
    const { ensureArchiveToken } = await loadModule();
    const client = { ticket: { findUnique: vi.fn(), update: vi.fn(async () => ({})) } };
    const token = await ensureArchiveToken("t1", null, client);
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    const { data } = client.ticket.update.mock.calls[0][0];
    expect(data.archiveToken).toBe(token);
    expect(approx(data.archiveTokenExpiresAt, Date.now() + 30 * DAY)).toBe(true);
  });

  it("изтекъл токен в базата (existing = undefined) → нов токен, различен от стария, със свеж срок", async () => {
    const { ensureArchiveToken } = await loadModule();
    const row = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() - DAY) };
    const client = { ticket: { findUnique: vi.fn(selectOnly(row)), update: vi.fn(async () => ({})) } };

    const token = await ensureArchiveToken("t1", undefined, client);

    expect(token).not.toBe(TOKEN);
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    const { data } = client.ticket.update.mock.calls[0][0];
    expect(data.archiveToken).toBe(token);
    expect(approx(data.archiveTokenExpiresAt, Date.now() + 30 * DAY)).toBe(true);
  });

  it("подаден низ, но срокът в базата е минал → пак нов токен (сигнатурата не заобикаля срока)", async () => {
    const { ensureArchiveToken } = await loadModule();
    const row = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() - 1000) };
    const client = { ticket: { findUnique: vi.fn(selectOnly(row)), update: vi.fn(async () => ({})) } };

    const token = await ensureArchiveToken("t1", TOKEN, client);

    expect(token).not.toBe(TOKEN);
    expect(client.ticket.findUnique).toHaveBeenCalled();
    expect(client.ticket.findUnique.mock.calls[0][0].select).toMatchObject({ archiveTokenExpiresAt: true });
    expect(client.ticket.update.mock.calls[0][0].data.archiveToken).toBe(token);
  });

  it("подаден низ с празен срок в базата (заварен ред) → нов токен", async () => {
    const { ensureArchiveToken } = await loadModule();
    const row = { archiveToken: TOKEN, archiveTokenExpiresAt: null };
    const client = { ticket: { findUnique: vi.fn(selectOnly(row)), update: vi.fn(async () => ({})) } };
    const token = await ensureArchiveToken("t1", TOKEN, client);
    expect(token).not.toBe(TOKEN);
    expect(client.ticket.update).toHaveBeenCalledTimes(1);
  });

  it("валиден токен се връща без запис — не се удължава (existing = undefined)", async () => {
    const { ensureArchiveToken } = await loadModule();
    const row = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() + 5 * DAY) };
    const client = { ticket: { findUnique: vi.fn(selectOnly(row)), update: vi.fn(async () => ({})) } };
    expect(await ensureArchiveToken("t1", undefined, client)).toBe(TOKEN);
    expect(client.ticket.update).not.toHaveBeenCalled();
  });

  it("валиден токен се връща без запис — не се удължава (existing е низ)", async () => {
    const { ensureArchiveToken } = await loadModule();
    const row = { archiveToken: TOKEN, archiveTokenExpiresAt: new Date(Date.now() + 5 * DAY) };
    const client = { ticket: { findUnique: vi.fn(selectOnly(row)), update: vi.fn(async () => ({})) } };
    expect(await ensureArchiveToken("t1", TOKEN, client)).toBe(TOKEN);
    expect(client.ticket.update).not.toHaveBeenCalled();
  });
});

// ─── двете публични врати ───────────────────────────────────────────────────

async function buildGateApps(row) {
  prismaMock.ticket.findUnique.mockImplementation(selectOnly(row));
  const archive = (await import("../routes/archive.js")).default;
  const tickets = (await import("../routes/tickets.js")).default;
  const a = express(); a.use("/archive", archive);
  const b = express(); b.use("/api/tickets", tickets);
  return { a, b };
}

const GATES = [
  ["/archive/ticket/t1", "a"],
  ["/api/tickets/archives/t1", "b"],
];

const baseRow = (over) => ({
  id: "t1", serverId: SID, status: "CLOSED", number: 7,
  archiveHtml: "<html><body>транскрипт-канарче</body></html>",
  archiveToken: TOKEN,
  ...over,
});

describe("К5.2 — публичните врати четат срока и отговарят еднакво", () => {
  for (const [path, which] of GATES) {
    it(`${path}: валиден токен и бъдещ срок → 200 с транскрипта`, async () => {
      const apps = await buildGateApps(baseRow({ archiveTokenExpiresAt: new Date(Date.now() + 5 * DAY) }));
      const res = await request(apps[which]).get(`${path}?t=${TOKEN}`);
      expect(res.status).toBe(200);
      expect(res.text).toContain("транскрипт-канарче");
    });

    it(`${path}: правилен токен, но срокът е минал → 404 без транскрипта`, async () => {
      const apps = await buildGateApps(baseRow({ archiveTokenExpiresAt: new Date(Date.now() - 1000) }));
      const res = await request(apps[which]).get(`${path}?t=${TOKEN}`);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain("транскрипт-канарче");
    });

    it(`${path}: правилен токен, но без срок (null) → 404`, async () => {
      const apps = await buildGateApps(baseRow({ archiveTokenExpiresAt: null }));
      const res = await request(apps[which]).get(`${path}?t=${TOKEN}`);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain("транскрипт-канарче");
    });

    it(`${path}: изтеклият линк е неразличим от грешния токен (същата 404 страница)`, async () => {
      const expired = await buildGateApps(baseRow({ archiveTokenExpiresAt: new Date(Date.now() - DAY) }));
      const resExpired = await request(expired[which]).get(`${path}?t=${TOKEN}`);
      const resWrong = await request(expired[which]).get(`${path}?t=${"f".repeat(32)}`);
      expect(resWrong.status).toBe(404);
      expect(resExpired.status).toBe(resWrong.status);
      expect(resExpired.text).toBe(resWrong.text);
      expect(resExpired.headers["content-type"]).toBe(resWrong.headers["content-type"]);
    });

    it(`${path}: изтеклият линк се отчита като неуспешен опит`, async () => {
      const { recordFailure, recordSuccess } = await import("../lib/bruteForce.js");
      const apps = await buildGateApps(baseRow({ archiveTokenExpiresAt: new Date(Date.now() - DAY) }));
      await request(apps[which]).get(`${path}?t=${TOKEN}`);
      expect(recordFailure).toHaveBeenCalledWith("archive", expect.anything());
      expect(recordSuccess).not.toHaveBeenCalled();
    });
  }
});

// ─── К5.4 списъкът в таблото ────────────────────────────────────────────────

describe("К5.4 — GET /api/tickets/:serverId дава на екипа работещ линк", () => {
  function listApp(rows) {
    prismaMock.ticket.findMany.mockResolvedValue(rows);
    prismaMock.ticket.count.mockResolvedValue(rows.length);
    prismaMock.ticket.groupBy.mockResolvedValue([]);
    prismaMock.ticket.update.mockResolvedValue({});
    prismaMock.ticket.findUnique.mockImplementation(async ({ where, select } = {}) => {
      const r = rows.find((x) => x.id === where?.id);
      return r ? selectOnly(r)({ select }) : null;
    });
    return import("../routes/tickets.js").then(({ default: tickets }) => {
      const app = express(); app.use(express.json()); app.use("/api/tickets", tickets); return app;
    });
  }
  const row = (over) => ({
    id: "t1", serverId: SID, status: "CLOSED", archiveHtml: "sealed", archiveToken: TOKEN,
    createdAt: new Date(), creator: { id: "u1", username: "u" }, assignee: null, panel: { name: "P" },
    ...over,
  });
  const tokenOf = (url) => new URL(url, "https://x.test").searchParams.get("t");

  it("изтекъл токен на затворен тикет → нов токен в archiveUrl и запис със срок 30 дни", async () => {
    const app = await listApp([row({ archiveTokenExpiresAt: new Date(Date.now() - DAY) })]);
    const res = await request(app).get(`/api/tickets/${SID}`);

    expect(res.status).toBe(200);
    const url = res.body.tickets[0].archiveUrl;
    expect(url).toMatch(/^\/archive\/ticket\/t1\?t=[0-9a-f]{32}$/);
    expect(tokenOf(url)).not.toBe(TOKEN);

    expect(prismaMock.ticket.update).toHaveBeenCalledTimes(1);
    const { where, data } = prismaMock.ticket.update.mock.calls[0][0];
    expect(where).toEqual({ id: "t1" });
    expect(data.archiveToken).toBe(tokenOf(url));
    expect(data.archiveTokenExpiresAt).toBeInstanceOf(Date);
    expect(Math.abs(data.archiveTokenExpiresAt.getTime() - (Date.now() + 30 * DAY))).toBeLessThan(10_000);
  });

  it("валиден токен се връща непроменен и не се пише нищо", async () => {
    const app = await listApp([row({ archiveTokenExpiresAt: new Date(Date.now() + 10 * DAY) })]);
    const res = await request(app).get(`/api/tickets/${SID}`);
    expect(res.status).toBe(200);
    expect(tokenOf(res.body.tickets[0].archiveUrl)).toBe(TOKEN);
    expect(prismaMock.ticket.update).not.toHaveBeenCalled();
  });

  it("смес: подменя се само изтеклият, валидният остава", async () => {
    const OTHER = "abcdefabcdefabcdefabcdefabcdefab";
    const app = await listApp([
      row({ id: "t1", archiveTokenExpiresAt: new Date(Date.now() - DAY) }),
      row({ id: "t2", archiveToken: OTHER, archiveTokenExpiresAt: new Date(Date.now() + DAY) }),
    ]);
    const res = await request(app).get(`/api/tickets/${SID}`);
    const byId = Object.fromEntries(res.body.tickets.map((t) => [t.id, t.archiveUrl]));
    expect(tokenOf(byId.t1)).not.toBe(TOKEN);
    expect(tokenOf(byId.t2)).toBe(OTHER);
    expect(prismaMock.ticket.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.ticket.update.mock.calls[0][0].where).toEqual({ id: "t1" });
  });

  it("токенът и срокът не изтичат в отговора като отделни полета", async () => {
    const app = await listApp([row({ archiveTokenExpiresAt: new Date(Date.now() - DAY) })]);
    const res = await request(app).get(`/api/tickets/${SID}`);
    expect(res.body.tickets[0].archiveToken).toBeUndefined();
  });
});
