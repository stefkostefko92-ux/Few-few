// backend/src/__tests__/dataRetention.test.js
// Регресии за секция 3б на retention job-а (07.08.2026).
//
// Историята зад тях: първата версия на секцията триеше самия ред Server за
// сървъри без бот от 30+ дни. PaymentLog и AuditLog висят на Server с
// onDelete: Cascade → изтриването унищожаваше финансовите записи, за които
// заглавието на СЪЩИЯ файл казва „7 години, НИКОГА не се трият автоматично“,
// и GDPR доказателствата, които секция 2 изрично пази. Дефектът беше намерен
// при собствена проверка, преди да стигне до продукция.
import { describe, it, expect, vi, beforeEach } from "vitest";

const db = {
  lastWhere: null,
  servers: [],
  deleted: [],      // { table, serverId }
  auditCreated: [], // { serverId, action }
};

const del = (table) => ({
  deleteMany: vi.fn(({ where }) => {
    db.deleted.push({ table, serverId: where.serverId });
    return { count: 1 };
  }),
});

vi.mock("../lib/prisma.js", () => ({
  prisma: {
    server: {
      findMany: vi.fn((args) => { db.lastWhere = args?.where; return filterServers(args?.where); }),
      // KB2: „имаше ли бял токен“ — маркер, за да се види, че е елемент от масива на транзакцията.
      findFirst: vi.fn(({ where }) => {
        const s = db.servers.find((x) => x.id === where?.id);
        return s && s.customBotToken != null && where?.customBotToken?.not === null ? { id: s.id, __probe: s.id } : null;
      }),
      update: vi.fn(({ where, data }) => { db.serverUpdates.push({ id: where.id, data }); return { id: where.id, ...data }; }),
    },
    ticket: {
      ...del("ticket"),
      findMany: vi.fn(() => []),
      update: vi.fn(({ where, data }) => { db.ticketUpdates.push({ id: where.id, data }); return data; }),
      // Секция 1 пише условно (финално ревю на 3.17.0): маркерът минава през updateMany.
      updateMany: vi.fn(({ where, data }) => { db.ticketUpdates.push({ id: where.id, data }); return { count: 1 }; }),
    },
    application: del("application"),
    form: del("form"),
    panel: del("panel"),
    verificationPanel: del("verificationPanel"),
    reactionRoleMessage: del("reactionRoleMessage"),
    kbArticle: del("kbArticle"),
    serverMember: del("serverMember"),
    // v72: със `serverId` — чистенето на сървър без бот (3б); с дата — 30-те дни след срока (2в).
    tempRole: {
      deleteMany: vi.fn(({ where }) => {
        if (where?.serverId) { db.deleted.push({ table: "tempRole", serverId: where.serverId }); return { count: 1 }; }
        db.tempRoleCutoff = where?.expiresAt?.lt; return { count: 0 };
      }),
    },
    // Седемте без външен ключ към Server — точно тези нищо не достигаше.
    poll: del("poll"),
    giveaway: del("giveaway"),
    scheduledMessage: del("scheduledMessage"),
    stickyMessage: del("stickyMessage"),
    cannedResponse: del("cannedResponse"),
    webhook: del("webhook"),
    dailyMetric: del("dailyMetric"),
    // v50 — Server Season: десетте таблици на играта (стъпка 3б ги чисти).
    memberProgress: del("memberProgress"),
    gameXpGrant: del("gameXpGrant"),
    shopPurchase: del("shopPurchase"),
    shopItem: del("shopItem"),
    memberCompanion: del("memberCompanion"),
    companionSpawn: del("companionSpawn"),
    companionTrade: del("companionTrade"),
    // v53 — битките: по сървър при изчистване (3б) и по възраст (0б, 30 дни).
    companionBattle: {
      deleteMany: vi.fn(({ where }) => {
        if (where?.serverId) { db.deleted.push({ table: "companionBattle", serverId: where.serverId }); return { count: 1 }; }
        db.battleCutoff = where?.createdAt?.lt;
        return { count: 4 };
      }),
    },
    serverQuest: del("serverQuest"),
    triviaRound: del("triviaRound"),
    gameSettings: del("gameSettings"),
    // v45 „лепкави роли" — стъпка 2б. ЛИПСВАШЕ в мока (одит, 02.09.2026):
    // job-ът хващаше `Cannot read properties of undefined (reading 'deleteMany')`,
    // логваше „❌ Role snapshot retention failed" 24 пъти и продължаваше — тоест
    // fail-safe-ът работеше, но стъпката беше НЕТЕСТВАНА и шумът криеше, че е
    // така. Мок, който липсва, не е „не се тества", а „тества се, че пада".
    memberRoleSnapshot: {
      // 3.17.0 (Р8.2): със `serverId` — чистенето на сървър без бот (3б); с дата — 180-те дни (2б).
      deleteMany: vi.fn(({ where }) => {
        if (where?.serverId) { db.deleted.push({ table: "memberRoleSnapshot", serverId: where.serverId }); return { count: 1 }; }
        db.snapshotCutoff = where?.capturedAt?.lt; return { count: 0 };
      }),
    },
    // 3.18.0 (К16.1): чистката на махнат сървър трие и apiKey редовете му.
    apiKey: { deleteMany: vi.fn(({ where }) => { db.deleted.push({ table: "apiKey", serverId: where.serverId }); return { count: 0 }; }) },
    ticketMessage: { deleteMany: vi.fn(() => ({ count: 0 })) },
    verificationAttempt: { deleteMany: vi.fn(({ where }) => { db.verificationCutoff = where?.createdAt?.lt; return { count: 3 }; }) },
    auditLog: {
      deleteMany: vi.fn(() => ({ count: 0 })),
      create: vi.fn(({ data }) => {
        db.auditCreated.push({ serverId: data.serverId, action: data.action });
        return data;
      }),
    },
    // И двете форми: масив от заявки и интерактивна транзакция (callback с `tx` = същият мок).
    $transaction: vi.fn(async function (ops) { return typeof ops === "function" ? ops(this) : Promise.all(ops); }),
  },
}));

// effectiveFreeWhere НЕ се мокне: тя е чиста функция и точно нейната форма е
// предмет на проверката по-долу. Мок с `() => ({})` криеше факта, че гардът за
// плащащите по друг път изобщо липсва в заявката.

const ACTIVE_PAID = ["active", "past_due", "trialing"];

function filterServers(where) {
  // ВНИМАНИЕ: това е ГРУБА имитация само за да върне кандидати. Тя НЕ доказва
  // нищо за реалната SQL семантика — първата ѝ версия пресмяташе филтъра с JS
  // `includes` и заради това зелен тест скри, че `NOT { in: [...] }` изхвърля
  // редовете с stripeStatus = NULL. Затова формата на `where` се проверява
  // ОТДЕЛНО, в описанието „формата на заявката“ по-долу.
  const and = where?.AND;
  const botRemoved = and?.find?.((c) => c.botRemovedAt)?.botRemovedAt;
  if (!botRemoved) return [];
  const cutoff = botRemoved.lt;
  // Списъкът с платени статуси се чете от самата заявка — копие тук би скрило разминаване.
  const paid = and.find((c) => c.OR?.some((o) => o.stripeStatus?.notIn)).OR.find((o) => o.stripeStatus?.notIn).stripeStatus.notIn;
  return db.servers
    .filter((s) => s.botRemovedAt && s.botRemovedAt < cutoff)
    .filter((s) => !paid.includes(s.stripeStatus))
    .map((s) => ({ id: s.id, botRemovedAt: s.botRemovedAt, auditLogs: s.purgedAt ? [{ createdAt: s.purgedAt }] : [] }));
}

// KB2: ботът се вика само през помощника (никаква мрежа в теста).
const reconcileWhitelabel = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ reconcileWhitelabel, notifyBot: vi.fn(), dmUser: vi.fn() }));

const prismaModule = await import("../lib/prisma.js");
const { runRetentionJob } = await import("../jobs/dataRetention.js");

const old = new Date(Date.now() - 60 * 86_400_000);
const recent = new Date(Date.now() - 5 * 86_400_000);

beforeEach(() => {
  db.servers = [];
  db.deleted = [];
  db.auditCreated = [];
  db.snapshotCutoff = null;
  db.ticketUpdates = [];
  db.serverUpdates = [];
});

// Безплатният план: „съобщенията и транскриптът се трият 30 дни след затварянето“.
// Редът на тикета остава (номер, създател, статус, оценка) — но свободният текст по него
// (причината за затваряне и коментарът към оценката) е съдържание и си отива с останалото
// (ревю на Кодаджията 16.12.2026: преди оставаше безсрочно).
describe("Безплатен план — 30 дни след затварянето", () => {
  it("анонимизацията маха и причината за затваряне, и коментара към оценката", async () => {
    const { prisma } = await import("../lib/prisma.js");
    prisma.ticket.findMany.mockImplementationOnce(() => [{ id: "t1", serverId: "s1" }]);
    await runRetentionJob();
    const upd = db.ticketUpdates.find((u) => u.id === "t1");
    expect(upd).toBeTruthy();
    expect(upd.data.archiveHtml).toMatch(/^<!-- anonymized/);
    expect(upd.data).toMatchObject({ closeReason: null, feedbackComment: null });
  });
});

describe("retention 3б — изчистване на сървъри без бот", () => {
  it("НЕ трие реда Server (иначе PaymentLog пада по каскада — 7-годишно задължение)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted.map((d) => d.table)).not.toContain("server");
    expect(db.deleted.map((d) => d.table)).not.toContain("paymentLog");
  });

  it("трие личните данни на изоставения сървър", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    const tables = db.deleted.filter((d) => d.serverId === "s1").map((d) => d.table);
    expect(tables).toEqual(
      expect.arrayContaining(["ticket", "application", "form", "panel", "verificationPanel", "reactionRoleMessage", "kbArticle", "serverMember"]),
    );
  });

  it("Р8.2 (3.17.0): трие и снимките на ролите на сървъра (memberRoleSnapshot по serverId)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    const tables = db.deleted.filter((d) => d.serverId === "s1").map((d) => d.table);
    expect(tables).toContain("memberRoleSnapshot");
  });

  // PR1 (финално ревю, Правния): списъкът за round-robin (Discord ID-та на екипа) живее на
  // реда Server, който нарочно оцелява — затова чистката го изпразва изрично.
  it("PR1: изпразва списъка с хора за round-robin (roundRobinStaffIds)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    expect(db.serverUpdates).toContainEqual({ id: "s1", data: expect.objectContaining({ roundRobinStaffIds: [] }) });
  });

  it("оставя следа SERVER_DATA_PURGED (дедуп + доказателство)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    expect(db.auditCreated).toContainEqual({ serverId: "s1", action: "SERVER_DATA_PURGED" });
  });

  it("НЕ пипа сървър с жив платен абонамент — може да е махнат бот по погрешка", async () => {
    for (const status of ACTIVE_PAID) {
      db.servers = [{ id: `paid-${status}`, botRemovedAt: old, stripeStatus: status }];
      db.deleted = [];
      await runRetentionJob();
      expect(db.deleted, `статус ${status}`).toHaveLength(0);
    }
  });

  it.each(["unpaid", "incomplete", "canceled"])("Д14.1 (3.19.0): „%s“ не е платен — данните се чистят", async (stripeStatus) => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus });
    await runRetentionJob();
    expect(db.auditCreated).toContainEqual({ serverId: "s1", action: "SERVER_DATA_PURGED" });
  });

  it("Д14.2 (3.19.0): изчистен след последното махане → не се пипа пак; върнал се и пак махнат → чисти се", async () => {
    db.servers.push({ id: "s-done", botRemovedAt: old, purgedAt: new Date(old.getTime() + 30 * 86_400_000) });
    db.servers.push({ id: "s-again", botRemovedAt: old, purgedAt: new Date(old.getTime() - 86_400_000) });
    await runRetentionJob();
    expect(db.deleted.some((d) => d.serverId === "s-done")).toBe(false);
    expect(db.deleted.some((d) => d.serverId === "s-again")).toBe(true);
  });

  it("НЕ пипа наскоро махнат бот (30-дневният гратис за повторна покана)", async () => {
    db.servers.push({ id: "s-recent", botRemovedAt: recent, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toHaveLength(0);
  });

  it("НЕ пипа сървър с активен бот (botRemovedAt е null)", async () => {
    db.servers.push({ id: "s-live", botRemovedAt: null, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toHaveLength(0);
  });
});

describe("retention 2 — какво НЕ се трие от одитния дневник", () => {
  it("SERVER_DATA_PURGED е защитен от 2-годишното чистене", async () => {
    const { prisma } = await import("../lib/prisma.js");
    await runRetentionJob();
    const call = prisma.auditLog.deleteMany.mock.calls.find((c) => c[0]?.where?.action?.notIn);
    expect(call?.[0].where.action.notIn).toContain("SERVER_DATA_PURGED");
  });
});

// ─── Формата на заявката (а не пресметнат в JS резултат) ─────────────────────
// Кодаджията показа защо това е нужно: първата версия на секцията ползваше
// `NOT: { stripeStatus: { in: [...] } }`, което в SQL е `NOT (col IN (...))` и
// при col IS NULL дава NULL → редът отпада. Тоест БЕЗПЛАТНИТЕ сървъри (най-
// честият случай) никога не се чистеха, а тестът беше зелен, защото имитираше
// филтъра с JS `includes`. Тук асертираме самата заявка.
describe("формата на заявката за кандидати", () => {
  beforeEach(() => { db.lastWhere = null; });

  it("не ползва NOT { in } — NULL статусът трябва да минава", async () => {
    await runRetentionJob();
    expect(JSON.stringify(db.lastWhere)).not.toContain('"NOT"');
  });

  it("има изричен клон за stripeStatus === null", async () => {
    await runRetentionJob();
    const clause = db.lastWhere.AND.find((c) => Array.isArray(c.OR) && c.OR.some((o) => "stripeStatus" in o));
    expect(clause, "липсва OR клон по stripeStatus").toBeTruthy();
    expect(clause.OR).toEqual(
      expect.arrayContaining([{ stripeStatus: null }, { stripeStatus: { notIn: expect.any(Array) } }]),
    );
  });

  it("изключва покритите по друг път (безплатен грант / активен trial)", async () => {
    await runRetentionJob();
    const flat = JSON.stringify(db.lastWhere);
    expect(flat).toContain("trialEndsAt");   // от effectiveFreeWhere
    expect(flat).toContain("grantPlan");     // 3.18.0 — грантът
    expect(flat).not.toContain("agency");
  });

});

describe("таблици БЕЗ външен ключ към Server (одит 07.08.2026)", () => {
  // `serverId` е гол низ в седем модела — нито релация, нито каскада. Затова
  // нито тази секция ги достигаше (не бяха изброени), нито изтриване на реда
  // Server (той нарочно оцелява). Гласове в анкети и участия в томболи носят
  // Discord user ID = лични данни.
  const ORPHANS = [
    "poll", "giveaway", "scheduledMessage", "stickyMessage",
    "cannedResponse", "webhook", "dailyMetric",
  ];

  it.each(ORPHANS)("%s се чисти при изчистване на сървър без бот", async (table) => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toContainEqual({ table, serverId: "s1" });
  });

  it("НЕ пипа нищо от тях за сървър с ЖИВ платен абонамент", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: "active" });
    await runRetentionJob();
    expect(db.deleted).toEqual([]);
  });

  it("НЕ пипа нищо от тях за скоро махнат бот (под 30 дни)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: recent, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toEqual([]);
  });
});

describe("retention 2в — временни роли, които не могат да паднат (v72)", () => {
  it("трие записи, чийто срок е минал преди повече от 30 дни, и не логва провал", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = Date.now();
    await runRetentionJob();
    const days30 = 30 * 24 * 60 * 60 * 1000;
    expect(db.tempRoleCutoff.getTime()).toBeGreaterThanOrEqual(before - days30);
    expect(db.tempRoleCutoff.getTime()).toBeLessThanOrEqual(Date.now() - days30);
    expect(err.mock.calls.flat().join(" ")).not.toMatch(/Temporary role/);
    err.mockRestore();
  });
  it("сървър без бот: записите му се чистят с останалите данни", async () => {
    db.servers.push({ id: "s1", botRemovedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000), stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toContainEqual({ table: "tempRole", serverId: "s1" });
  });
});

// Стъпка 2б — снимките на роли („лепкави роли", v45) са лични данни с обявена
// ретенция 180 дни (ROPA, дейност 13). Досега мокът нямаше `memberRoleSnapshot`,
// job-ът хващаше грешката и продължаваше: стъпката беше НЕТЕСТВАНА, а 24-те реда
// „❌ Role snapshot retention failed" в изхода минаваха за шум вместо за сигнал.
describe("retention 2б — снимки на роли", () => {
  it("трие снимки, по-стари от точно 180 дни, и НЕ логва провал", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = Date.now();
    await runRetentionJob();
    const after = Date.now();
    err.mockRestore();

    expect(db.snapshotCutoff, "стъпката изобщо не е стигнала до deleteMany").toBeInstanceOf(Date);
    const days = (before - db.snapshotCutoff.getTime()) / 86_400_000;
    // Тесен прозорец, не „около 180": ретенцията е обещание към субекта.
    expect(days).toBeGreaterThanOrEqual(179.99);
    expect((after - db.snapshotCutoff.getTime()) / 86_400_000).toBeLessThan(180.01);

    const snapshotFailures = err.mock.calls.filter((c) => String(c[0]).includes("Role snapshot"));
    expect(snapshotFailures, "стъпка 2б пак пада тихо").toEqual([]);
  });
});

// ─── v53 — битките на спътниците: 30 дни, и изчезват с изоставения сървър ────
describe("companionBattle ретенция", () => {
  it("трие битките, по-стари от точно 30 дни, и брои резултата", async () => {
    const before = Date.now();
    const r = await runRetentionJob();
    const after = Date.now();
    expect(db.battleCutoff).toBeInstanceOf(Date);
    expect((before - db.battleCutoff.getTime()) / 86_400_000).toBeGreaterThanOrEqual(29.99);
    expect((after - db.battleCutoff.getTime()) / 86_400_000).toBeLessThan(30.01);
    expect(r.companionBattlesDeleted).toBe(4);
  });

  it("изчистването на сървър без бот взима и битките му", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null });
    await runRetentionJob();
    expect(db.deleted).toContainEqual({ table: "companionBattle", serverId: "s1" });
  });
});

// ─── v3.4 — опитите за верификация не живеят вечно (Developer Terms §5(b)) ───
describe("verificationAttempt ретенция", () => {
  it("трие опитите по-стари от 90 дни по подразбиране и брои резултата", async () => {
    delete process.env.VERIFICATION_ATTEMPT_RETENTION_DAYS;
    const before = Date.now();
    const r = await runRetentionJob();
    const cutoff = db.verificationCutoff instanceof Date ? db.verificationCutoff.getTime() : NaN;
    expect(Math.round((before - cutoff) / 86400000)).toBe(90);
    if (r && typeof r === "object") expect(r.verificationAttemptsDeleted).toBe(3);
  });
});

// ─── KB2 (ревю на 3.18.0): чистката трие белия токен, но ботът не разбираше ─────────────────────
// Белият клиент оставаше логнат с изтрития токен до метлата на бота (6 ч). След commit на чистката:
// reconcileWhitelabel(serverId) — само за сървър, който е имал бял токен (проверено В транзакцията),
// без чакане, със същия помощник като jobs/dunning.js.
describe("KB2 — чистка на сървър без бот казва на бота да свали белия клиент", () => {
  const purgedTx = () => {
    const { prisma } = prismaModule;
    return prisma.$transaction.mock.calls.map((c) => c[0]).filter(Array.isArray);
  };

  beforeEach(() => {
    reconcileWhitelabel.mockReset();
    reconcileWhitelabel.mockResolvedValue(null);
    db.events = [];
  });

  it("сървър с бял токен → reconcileWhitelabel(serverId) след транзакцията", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null, customBotToken: "шифротекст" });
    const { prisma } = prismaModule;
    const tx = prisma.$transaction.getMockImplementation();
    prisma.$transaction.mockImplementation(async function (ops) { const r = await tx.call(this, ops); db.events.push("commit"); return r; });
    reconcileWhitelabel.mockImplementation(async (id) => { db.events.push(`reconcile:${id}`); return null; });
    try {
      await runRetentionJob();
    } finally {
      prisma.$transaction.mockImplementation(tx);
    }
    expect(reconcileWhitelabel.mock.calls.map((c) => c[0])).toEqual(["s1"]);
    expect(db.events.indexOf("reconcile:s1")).toBeGreaterThan(db.events.indexOf("commit"));
  });

  it("проверката за токена е В масива на транзакцията (findFirst по id и customBotToken != null)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null, customBotToken: "шифротекст" });
    await runRetentionJob();
    const ops = purgedTx().at(-1);
    expect(ops.some((op) => op?.__probe === "s1"), "findFirst не е част от транзакцията").toBe(true);
    const { prisma } = prismaModule;
    expect(prisma.server.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s1", customBotToken: { not: null } } }));
  });

  it("сървър без бял токен → ботът не се вика", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null, customBotToken: null });
    await runRetentionJob();
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("провалена транзакция → ботът не се вика (токенът си е в базата)", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null, customBotToken: "шифротекст" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { prisma } = prismaModule;
    const tx = prisma.$transaction.getMockImplementation();
    // Само масивната форма (чистката на сървъра); интерактивните транзакции на другите секции минават.
    prisma.$transaction.mockImplementation(async function (ops) {
      if (Array.isArray(ops)) throw new Error("deadlock");
      return tx.call(this, ops);
    });
    try {
      await runRetentionJob();
    } finally {
      prisma.$transaction.mockImplementation(tx);
      err.mockRestore();
    }
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("увиснал или отхвърлен reconcile не задържа и не проваля чистката", async () => {
    db.servers.push({ id: "s1", botRemovedAt: old, stripeStatus: null, customBotToken: "x" });
    db.servers.push({ id: "s2", botRemovedAt: old, stripeStatus: null, customBotToken: "y" });
    reconcileWhitelabel.mockImplementationOnce(() => new Promise(() => {})).mockRejectedValueOnce(new Error("bot down"));
    const r = await runRetentionJob();
    expect(r.removedServersPurged).toBe(2);
    expect(r.errors.filter((e) => e.type === "removedServers")).toEqual([]);
  });
});
