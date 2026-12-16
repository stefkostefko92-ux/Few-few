// premiumSync.test.js — syncServerPaidFlag / syncAgencyServersPaidFlag.
// Money-critical: agency seat НЕ сетва Server.isPremium, а безброй четци
// ползват суровата колона (bot config, dashboard, panel функции). Ако
// синхронизацията сгреши, платена функция мълчи (agency клиент без premium)
// или обратно — free сървър остава premium след край на агенцията.
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = { server: new Map() };
const prismaMock = {
  server: {
    findUnique: vi.fn(async ({ where }) => store.server.get(where.id) ?? null),
    findMany: vi.fn(async ({ where }) =>
      [...store.server.values()].filter((s) => s.agencyId === where.agencyId).map((s) => ({ id: s.id }))),
    update: vi.fn(async ({ where, data }) => {
      const s = store.server.get(where.id);
      Object.assign(s, data);
      return s;
    }),
  },
};
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const { syncServerPaidFlag, syncAgencyServersPaidFlag } = await import("../lib/premium.js");

function seed(rows) {
  store.server.clear();
  for (const r of rows) store.server.set(r.id, { agency: null, ...r });
}
beforeEach(() => vi.clearAllMocks());

describe("syncServerPaidFlag — колоната = платено състояние (не trial)", () => {
  it("agency-покрит сървър става isPremium=true", async () => {
    seed([{ id: "s1", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } }]);
    expect(await syncServerPaidFlag("s1")).toBe(true);
    expect(store.server.get("s1").isPremium).toBe(true);
  });

  // K2 (решение на собственика 16.12.2026, „Keep chosen period“): преходът към платено НЕ пипа
  // срока — от 3.17.0 операторът го избира (Free 7/14/30), а „без срок“ е избор в таблото.
  it("преход към платено (агенция) със срок 30 дни пази 30 (изборът на оператора)", async () => {
    seed([{ id: "r1", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true }, archiveRetentionDays: 30 }]);
    expect(await syncServerPaidFlag("r1")).toBe(true);
    expect(store.server.get("r1").archiveRetentionDays).toBe(30);
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });

  it("преход към платено със срок 7 пази 7", async () => {
    seed([{ id: "r1b", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true }, archiveRetentionDays: 7 }]);
    await syncServerPaidFlag("r1b");
    expect(store.server.get("r1b").archiveRetentionDays).toBe(7);
  });

  it("premium.js вече не изнася paidRetentionPatch (никой път не прави 30 → безсрочно)", async () => {
    const mod = await import("../lib/premium.js");
    expect(mod.paidRetentionPatch).toBeUndefined();
  });

  it("вече платен сървър със срок 30 не се пипа (не е преход — може да е избор на оператора)", async () => {
    seed([{ id: "r2", isPremium: true, plan: "premium", agencyId: null, archiveRetentionDays: 30 }]);
    await syncServerPaidFlag("r2");
    expect(store.server.get("r2").archiveRetentionDays).toBe(30);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("преход към платено с друг срок (напр. 90) не се пипа", async () => {
    seed([{ id: "r3", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true }, archiveRetentionDays: 90 }]);
    await syncServerPaidFlag("r3");
    expect(store.server.get("r3").archiveRetentionDays).toBe(90);
  });

  it("собствен платен план → true, дори без агенция", async () => {
    seed([{ id: "s2", isPremium: false, plan: "whitelabel", agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("s2")).toBe(true);
  });

  it("неактивна агенция НЕ дава premium", async () => {
    seed([{ id: "s3", isPremium: true, plan: "free", agencyId: "ag1", agency: { active: false } }]);
    expect(await syncServerPaidFlag("s3")).toBe(false);
    expect(store.server.get("s3").isPremium).toBe(false);
  });

  it("разкачен сървър със собствен план ОСТАВА premium", async () => {
    seed([{ id: "s4", isPremium: true, plan: "premium", agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("s4")).toBe(true);
  });

  it("идемпотентно — не пише, ако колоната вече е вярна", async () => {
    seed([{ id: "s5", isPremium: true, plan: "free", agencyId: "ag1", agency: { active: true } }]);
    await syncServerPaidFlag("s5");
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("липсващ сървър → тихо false, без ъпдейт", async () => {
    seed([]);
    expect(await syncServerPaidFlag("nope")).toBe(false);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  // ─── FAIL-CLOSED: пазим достъп само при ПОЛОЖИТЕЛНО доказателство ─────────
  // Червеният екип (07.08.2026) обърна политиката от denylist на allowlist.
  // Старата версия пазеше isPremium, ако статусът НЕ е „прекратен“ — fail-OPEN:
  // всеки непредвиден статус (paused/incomplete/празен) минаваше за „още плаща“,
  // а закачането на agency seat вдига isPremium → attach→detach резурекция.
  // Сега: жив статус ИЛИ жив гратис ИЛИ собствен план ИЛИ активна агенция.
  it("собствен абонамент с ЖИВ статус (active), но незаписан plan → остава платен", async () => {
    // Out-of-order webhook: subscription.updated дойде ПРЕДИ checkout.completed.
    seed([{ id: "g1", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_123", stripeStatus: "active",
            accessUntil: null, agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("g1")).toBe(true);
    expect(store.server.get("g1").isPremium).toBe(true);
  });

  it("past_due (дунинг гратис) остава платен — дунингът сваля отделно след 14 дни", async () => {
    seed([{ id: "gp", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_x", stripeStatus: "past_due",
            accessUntil: null, agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("gp")).toBe(true);
  });

  it("голи маркери БЕЗ жив статус (subscriptionId + planSource, статус празен) → СВАЛЯ (fail-closed)", async () => {
    // Точно резурекционната дупка: празен/непознат статус вече НЕ пази достъп.
    seed([{ id: "g2", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_dead", stripeStatus: "",
            accessUntil: null, agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("g2")).toBe(false);
    expect(store.server.get("g2").isPremium).toBe(false);
  });

  it("жив гратис (accessUntil в бъдещето) е платено състояние (v40)", async () => {
    seed([{ id: "gg", isPremium: false, plan: "free", planSource: null,
            stripeSubscriptionId: null, stripeStatus: "canceled",
            accessUntil: new Date(Date.now() + 10 * 864e5), agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("gg")).toBe(true);
  });

  it("истински free сървър (без следа от абонамент) СЕ сваля", async () => {
    seed([{ id: "g3", isPremium: true, plan: "free", planSource: null,
            stripeSubscriptionId: null, stripeStatus: null,
            accessUntil: null, agencyId: null, agency: null }]);
    expect(await syncServerPaidFlag("g3")).toBe(false);
    expect(store.server.get("g3").isPremium).toBe(false);
  });
});

describe("syncAgencyServersPaidFlag — всички покрити наведнъж", () => {
  it("активация вдига isPremium на всичките покрити сървъри", async () => {
    seed([
      { id: "a", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } },
      { id: "b", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } },
      { id: "c", isPremium: false, plan: "free", agencyId: "ag2", agency: { active: true } }, // друга агенция
    ]);
    const r = await syncAgencyServersPaidFlag("ag1");
    expect(r).toMatchObject({ total: 2, synced: 2, failed: [] });
    expect(store.server.get("a").isPremium).toBe(true);
    expect(store.server.get("b").isPremium).toBe(true);
    expect(store.server.get("c").isPremium).toBe(false); // недокосната
  });

  // Кръстосано въздействие: проблем по ЕДИН сървър не бива да остави ДРУГИТЕ
  // на същата агенция със стар флаг. Голият `for … await` прекъсваше цикъла, а
  // всичките повиквания са `.catch(() => {})` → тихо и частично. (Одит 07.08.2026)
  it("провал по ЕДИН сървър НЕ спира синхрона на останалите", async () => {
    seed([
      { id: "ok1", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } },
      { id: "boom", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } },
      { id: "ok2", isPremium: false, plan: "free", agencyId: "ag1", agency: { active: true } },
    ]);
    const realUpdate = prismaMock.server.update.getMockImplementation();
    prismaMock.server.update.mockImplementation(async (args) => {
      if (args.where.id === "boom") throw new Error("P2025: ред изчезна");
      return realUpdate(args);
    });

    const r = await syncAgencyServersPaidFlag("ag1");

    expect(r.total).toBe(3);
    expect(r.synced).toBe(2);
    expect(r.failed).toEqual([{ serverId: "boom", error: "P2025: ред изчезна" }]);
    // Ключовото: СЛЕДВАЩИЯТ след счупения пак е синхронизиран.
    expect(store.server.get("ok1").isPremium).toBe(true);
    expect(store.server.get("ok2").isPremium).toBe(true);
  });
});

// ─── Изтичане на приходи през grandfather гарда (червен екип, 07.08.2026) ─────
// Гардът беше добавен, за да НЕ сваля заварени абонати (isPremium=true при
// plan="free"). Но условието му беше „има stripeSubscriptionId ИЛИ planSource“,
// а прекратеният абонамент оставя и двете. Понеже самият sync вдига isPremium
// при закачане на agency seat, се получаваше самозахранващ се цикъл:
//   закачаш сървър с МЪРТЪВ абонамент на агенция → isPremium=true
//   сваляш seat-а → гардът вижда „isPremium + subscription id“ → остава платен
// завинаги, безплатно. Разбивача го доказа с PoC; тук го заковаваме.
describe("grandfather гардът не възкресява прекратен абонамент", () => {
  const TERMINATED = ["canceled", "cancelled", "incomplete_expired", "disputed", "unpaid"];

  for (const status of TERMINATED) {
    it(`статус „${status}“ → сваляне от agency seat връща сървъра на безплатен`, async () => {
      seed([{
        id: "victim", isPremium: false, plan: "free",
        planSource: "stripe", stripeSubscriptionId: "sub_dead", stripeStatus: status,
        agencyId: null, agency: null,
      }]);
      const s = store.server.get("victim");

      s.agencyId = "ag1"; s.agency = { active: true };
      expect(await syncServerPaidFlag("victim")).toBe(true);

      s.agencyId = null; s.agency = null;
      expect(await syncServerPaidFlag("victim")).toBe(false);
      expect(store.server.get("victim").isPremium).toBe(false);
    });
  }

  it("ЖИВ абонамент в дунинг (past_due) НЕ се сваля — гратисът е нарочен", async () => {
    seed([{
      id: "grace", isPremium: true, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_live", stripeStatus: "past_due",
      agencyId: null, agency: null,
    }]);
    expect(await syncServerPaidFlag("grace")).toBe(true);
  });

  it("ред БЕЗ жив статус (null) + голи маркери → СВАЛЯ (fail-closed, червен екип R1)", async () => {
    // Обръщане на политиката: празен/липсващ статус вече НЕ е доказателство за
    // жив абонамент. Само `active`/`trialing`/`past_due` или жив accessUntil пазят
    // достъп. Пре-launch няма реални заварени редове; резурекционната дупка е
    // по-скъпа от хипотетичния legacy абонат.
    seed([{
      id: "legacy", isPremium: true, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_old", stripeStatus: null,
      accessUntil: null, agencyId: null, agency: null,
    }]);
    expect(await syncServerPaidFlag("legacy")).toBe(false);
  });
});

// Двата пътя, оцелели след първата поправка (червен екип, втори кръг).
describe("grandfather гардът — остатъчните статуси след отнемане", () => {
  it("„refunded“ (пълно възстановяване) не възкресява достъпа", async () => {
    seed([{
      id: "ref", isPremium: false, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_x", stripeStatus: "refunded",
      agencyId: null, agency: null,
    }]);
    const s = store.server.get("ref");
    s.agencyId = "ag1"; s.agency = { active: true };
    expect(await syncServerPaidFlag("ref")).toBe(true);
    s.agencyId = null; s.agency = null;
    expect(await syncServerPaidFlag("ref")).toBe(false);
  });

  it("„unpaid“ след изчерпан дунинг гратис не възкресява достъпа", async () => {
    seed([{
      id: "dun", isPremium: false, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_y", stripeStatus: "unpaid",
      agencyId: null, agency: null,
    }]);
    const s = store.server.get("dun");
    s.agencyId = "ag1"; s.agency = { active: true };
    await syncServerPaidFlag("dun");
    s.agencyId = null; s.agency = null;
    expect(await syncServerPaidFlag("dun")).toBe(false);
  });
});
