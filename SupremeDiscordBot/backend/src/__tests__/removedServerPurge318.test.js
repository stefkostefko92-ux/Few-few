// backend/src/__tests__/removedServerPurge318.test.js
// 3.18.0, К16.1 и К1.7 (docs/AGENCY_REMOVAL_SPEC.md) — чистката на махнат и неплатен сървър
// (секция 3б на jobs/dataRetention.js). Преди: оставаха ApiKey редовете (userId/createdBy = Discord ID),
// шифрованият бял токен, името и аватарът на белия бот и текстовете за посрещане.
// Писани ПРЕДИ кода; съседният dataRetention.test.js пази стария договор (roundRobinStaffIds).
//
//   К16.1 — трие apiKey по serverId и зачиства customBotToken/Name/Avatar, roundRobinStaffIds,
//           welcomerMessage, welcomerDmMessage; платен, пробен и сървър в прозореца за износ не се пипат.
//   К1.7  — зачиства и петте customBot* колони (вкл. customBotPausedAt и customBotIdleSince).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const { effectiveFreeWhere, exportWindowClosedWhere } = await import("../lib/premium.js");
const { runRetentionJob } = await import("../jobs/dataRetention.js");

const SID = "300000000000000001";

// Какво е писано „в транзакцията“: масивната форма — изразите са оценени, докато се строи масивът,
// затова всяка мокната операция връща маркер, който $transaction вижда; функционалната форма —
// докато върви обратното извикване.
const state = { candidates: [], inTx: new Set(), txOpen: false, candidateWheres: [] };

function marker(name) {
  return (...args) => {
    const m = { __op: name, args };
    if (state.txOpen) state.inTx.add(name);
    return m;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.candidates = [{ id: SID }];
  state.inTx = new Set();
  state.txOpen = false;
  state.candidateWheres = [];

  prismaMock.server.findMany.mockImplementation(async (args = {}) => {
    // Секция 3б е единствената, която търси сървъри по AND от условия за махнат бот.
    if (Array.isArray(args.where?.AND)) { state.candidateWheres.push(args.where); return state.candidates; }
    return [];
  });
  prismaMock.server.update.mockImplementation(marker("server.update"));
  prismaMock.apiKey.deleteMany.mockImplementation(marker("apiKey.deleteMany"));
  for (const model of ["ticket", "application", "form", "panel", "auditLog"]) {
    prismaMock[model].findMany.mockResolvedValue([]);
  }
  prismaMock.ticket.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.$transaction.mockImplementation(async (arg) => {
    if (Array.isArray(arg)) {
      for (const item of arg) if (item?.__op) state.inTx.add(item.__op);
      return arg;
    }
    state.txOpen = true;
    try { return await arg(prismaMock); } finally { state.txOpen = false; }
  });
});

const serverWrites = () => prismaMock.server.update.mock.calls.map((c) => c[0]).filter((q) => q.where?.id === SID);
const mergedServerData = () => Object.assign({}, ...serverWrites().map((q) => q.data));
const silence = () => ["log", "info", "warn", "error"].map((k) => vi.spyOn(console, k).mockImplementation(() => {}));

describe("К16.1 — чистката на махнат и неплатен сървър", () => {
  it("трие и apiKey редовете на сървъра (по serverId), в същата транзакция", async () => {
    silence();
    await runRetentionJob();
    expect(prismaMock.apiKey.deleteMany).toHaveBeenCalledWith({ where: { serverId: SID } });
    expect(state.inTx.has("apiKey.deleteMany"), "apiKey.deleteMany е извън транзакцията на чистката").toBe(true);
  });

  it("зачиства белия токен, името и аватара (null) — в същата транзакция", async () => {
    silence();
    await runRetentionJob();
    expect(mergedServerData()).toMatchObject({ customBotToken: null, customBotName: null, customBotAvatar: null });
    expect(state.inTx.has("server.update")).toBe(true);
  });

  it("зачиства roundRobinStaffIds ([]) и текстовете за посрещане (null)", async () => {
    silence();
    await runRetentionJob();
    expect(mergedServerData()).toMatchObject({ roundRobinStaffIds: [], welcomerMessage: null, welcomerDmMessage: null });
  });

  it("обвивката на Server оцелява: редът не се трие, одитът SERVER_DATA_PURGED се пише", async () => {
    silence();
    await runRetentionJob();
    expect(prismaMock.server.delete).not.toHaveBeenCalled();
    expect(prismaMock.server.deleteMany).not.toHaveBeenCalled();
    const actions = prismaMock.auditLog.create.mock.calls.map((c) => c[0].data.action);
    expect(actions).toContain("SERVER_DATA_PURGED");
  });

  it("без кандидат (платен, пробен, в прозореца за износ, без махнат бот) нищо от това не се пипа", async () => {
    silence();
    state.candidates = [];
    await runRetentionJob();
    expect(prismaMock.apiKey.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("филтърът за кандидатите пази платените, пробните и прозореца за износ (без регресия)", async () => {
    silence();
    // Двата помощника смятат „сега“ вътре в себе си — часовникът се замразява, за да са сравними.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-03-10T12:00:00.000Z"));
      await runRetentionJob();
      expect(state.candidateWheres).toHaveLength(1);
      const and = state.candidateWheres[0].AND;
      expect(and).toContainEqual(effectiveFreeWhere());
      expect(and).toContainEqual(exportWindowClosedWhere());
      expect(JSON.stringify(and)).toContain("botRemovedAt");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("К1.7 — метлата за махнат бот зачиства и петте customBot* колони", () => {
  it("customBotToken/Name/Avatar/PausedAt/IdleSince са null след чистката", async () => {
    silence();
    await runRetentionJob();
    expect(mergedServerData()).toMatchObject({
      customBotToken: null, customBotName: null, customBotAvatar: null,
      customBotPausedAt: null, customBotIdleSince: null,
    });
  });
});
