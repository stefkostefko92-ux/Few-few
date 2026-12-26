// backend/src/__tests__/exportsSealed318Pdf.test.js
// К2.4 (3.18.0): PDF архивът на тикет получава ОТКРИТ текст, не шифротекст.
//
// Поведенчески, с ИСТИНСКИ crypto: Prisma връща запечатани стойности (както ги пази базата),
// маршрутът рендира с истинския PDFKit, а ние четем какъв текст е ПОСОЧЕН за рисуване. PDF
// потокът е компресиран и шрифтът е вграден като глифове (Identity-H), така че текст от
// байтовете не се чете — затова следим `PDFDocument.prototype.text` (преминава към истинския
// метод). Така проверяваме реалното поведение на изхода, не изходния код.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import { randomBytes } from "node:crypto";
import PDFDocument from "pdfkit";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "u1" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));

const getServerTier = vi.fn();
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: (...a) => getServerTier(...a),
}));

// Ключът се слага ПРЕДИ динамичния импорт; lib/crypto.js го чете лениво.
process.env.ENCRYPTION_KEY ||= randomBytes(32).toString("hex");
const { sealText, sealAnswers } = await import("../lib/textAtRest.js");
const { default: exportRouter } = await import("../routes/export.js");

function app() {
  const a = express();
  a.use("/api/export", exportRouter);
  return a;
}

/** Двоичен отговор като Buffer (supertest не го буферира сам за application/pdf). */
const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

let drawn; // всичко, което PDFKit е получил за рисуване като текст
let textSpy;

beforeEach(() => {
  vi.clearAllMocks();
  getServerTier.mockResolvedValue({ isPremium: true });
  drawn = [];
  const original = PDFDocument.prototype.text;
  textSpy = vi.spyOn(PDFDocument.prototype, "text").mockImplementation(function (str, ...rest) {
    if (typeof str === "string") drawn.push(str);
    return original.call(this, str, ...rest);
  });
});

afterEach(() => { textSpy.mockRestore(); });

const baseTicket = (over = {}) => ({
  id: "t1", status: "closed", createdAt: new Date("2026-01-01"), closedAt: new Date("2026-01-02"),
  creator: { username: "creator" }, assignee: null, panel: { name: "Support" },
  closeReason: null, messages: [], application: null,
  ...over,
});

describe("GET /api/export/:serverId/ticket/:ticketId/pdf — запечатан текст при покой", () => {
  it("Close Reason влиза в PDF-а открит, без enc1:", async () => {
    prismaMock.ticket.findFirst.mockResolvedValueOnce(
      baseTicket({ closeReason: sealText("Затворен след потвърждение ТЕСТ-Ж") }),
    );

    const res = await request(app()).get("/api/export/s1/ticket/t1/pdf").buffer(true).parse(binary);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(res.body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(drawn).toContain("Close Reason".toUpperCase());
    expect(drawn).toContain("Затворен след потвърждение ТЕСТ-Ж");
    expect(drawn.join("\n")).not.toMatch(/enc1:/);
  });

  it("съобщенията и отговорите на кандидатурата влизат открити, без enc1:", async () => {
    prismaMock.ticket.findFirst.mockResolvedValueOnce(baseTicket({
      messages: [{
        id: "m1", authorTag: "стефан", createdAt: new Date("2026-01-01"),
        content: sealText("Съобщение в тикета ТЕСТ-Ж"),
        originalContent: sealText("Първоначален текст ТЕСТ-Ж"), editedAt: new Date("2026-01-01"),
        attachments: [],
      }],
      application: {
        id: "a1", answers: sealAnswers({ q1: "Отговор в кандидатурата ТЕСТ-Ж" }),
        form: { questions: [{ id: "q1", label: "Защо искаш?" }] },
      },
    }));

    const res = await request(app()).get("/api/export/s1/ticket/t1/pdf").buffer(true).parse(binary);

    expect(res.status).toBe(200);
    expect(drawn).toContain("Съобщение в тикета ТЕСТ-Ж");
    expect(drawn).toContain("Original: Първоначален текст ТЕСТ-Ж");
    expect(drawn).toContain("Отговор в кандидатурата ТЕСТ-Ж");
    expect(drawn.join("\n")).not.toMatch(/enc1:/);
  });

  it("контрол: без запечатани данни PDF-ът пак се генерира (спирачка срещу фалшиво червено)", async () => {
    prismaMock.ticket.findFirst.mockResolvedValueOnce(baseTicket({ closeReason: "Открит текст ТЕСТ-Ж" }));

    const res = await request(app()).get("/api/export/s1/ticket/t1/pdf").buffer(true).parse(binary);

    expect(res.status).toBe(200);
    expect(drawn).toContain("Открит текст ТЕСТ-Ж");
  });
});
