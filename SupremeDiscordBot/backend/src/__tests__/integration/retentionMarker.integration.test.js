// backend/src/__tests__/integration/retentionMarker.integration.test.js
// Финално ревю на 3.17.0 срещу ЖИВ Postgres (Изпитателят, Кодаджията KB1):
//  1) `notClearedByRetention()` — `NOT (archiveHtml LIKE '<!-- anonymized%')` при NULL дава NULL, не
//     TRUE; затова условието има изрично `archiveHtml: null`. Мокът проверява само формата — тук
//     се проверява, че празен и обикновен транскрипт се записват, а маркерът не.
//  2) KB1 — отваряне наново след метлата маха маркера; затворен тикет и обикновен HTML не се пипат.
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

const { notClearedByRetention, RETENTION_MARKER_PREFIX } = await import("../../lib/transcriptAtRest.js");

const UID = "123456789012345678";
const MARKER = `${RETENTION_MARKER_PREFIX} 2026-12-01T00:00:00.000Z — retention 30 days -->`;
let serverId;

beforeEach(async () => {
  await resetDb();
  serverId = (await makeServer()).id;
  await makeUser(UID);
});

afterAll(async () => { await prisma.$disconnect(); });

const mk = (n, archiveHtml, status = "CLOSED") => prisma.ticket.create({
  data: { serverId, creatorId: UID, channelId: `90000000000000000${n}`, status, archiveHtml, closedAt: status === "CLOSED" ? new Date() : null },
});

describe("notClearedByRetention по истинската схема", () => {
  it("празен (NULL) и обикновен транскрипт минават; маркерът на метлата — не", async () => {
    const empty = await mk(1, null);
    const plain = await mk(2, "<html>стар транскрипт</html>");
    const cleared = await mk(3, MARKER);
    const r = await prisma.ticket.updateMany({
      where: { id: { in: [empty.id, plain.id, cleared.id] }, ...notClearedByRetention() },
      data: { archiveHtml: "<html>нов</html>" },
    });
    expect(r.count).toBe(2);
    const rows = Object.fromEntries((await prisma.ticket.findMany({ select: { id: true, archiveHtml: true } })).map((t) => [t.id, t.archiveHtml]));
    expect(rows[empty.id]).toBe("<html>нов</html>");
    expect(rows[plain.id]).toBe("<html>нов</html>");
    expect(rows[cleared.id]).toBe(MARKER);
  });

  it("само `NOT startsWith` (без изричния NULL) пропуска празния ред — затова условието го има", async () => {
    const empty = await mk(4, null);
    const r = await prisma.ticket.updateMany({
      where: { id: empty.id, NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
      data: { archiveHtml: "x" },
    });
    expect(r.count).toBe(0);
  });
});

describe("KB1 — условието за махане на маркера при отваряне наново", () => {
  const clearOnReopen = (id) => prisma.ticket.updateMany({
    where: { id, status: "OPEN", archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } },
    data: { archiveHtml: null },
  });

  it("OPEN с маркер → archiveHtml става NULL и транскриптът пак може да се запише", async () => {
    const t = await mk(5, MARKER, "OPEN");
    expect((await clearOnReopen(t.id)).count).toBe(1);
    const w = await prisma.ticket.updateMany({ where: { id: t.id, ...notClearedByRetention() }, data: { archiveHtml: "<html>нов разговор</html>" } });
    expect(w.count).toBe(1);
  });

  it("затворен с маркер и отворен с обикновен транскрипт → нищо не се пипа", async () => {
    const closed = await mk(6, MARKER, "CLOSED");
    const open = await mk(7, "<html>жив</html>", "OPEN");
    expect((await clearOnReopen(closed.id)).count).toBe(0);
    expect((await clearOnReopen(open.id)).count).toBe(0);
    expect((await prisma.ticket.findUnique({ where: { id: closed.id } })).archiveHtml).toBe(MARKER);
    expect((await prisma.ticket.findUnique({ where: { id: open.id } })).archiveHtml).toBe("<html>жив</html>");
  });
});
