// premiumSync.test.js — syncServerPaidFlag.
// Money-critical: безплатният White-label грант (3.18.0, `grantPlan`/`grantUntil`)
// НЕ пише в `plan`, а безброй четци ползват суровата `isPremium` колона (bot config,
// dashboard, panel функции). Ако синхронизацията сгреши, платена функция мълчи
// (сървър с грант без premium) или обратно — free сървър остава premium след края
// на гранта.
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = { server: new Map() };
const prismaMock = {
  server: {
    findUnique: vi.fn(async ({ where }) => store.server.get(where.id) ?? null),
    update: vi.fn(async ({ where, data }) => {
      const s = store.server.get(where.id);
      Object.assign(s, data);
      return s;
    }),
  },
};
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const premiumMod = await import("../lib/premium.js");
const { syncServerPaidFlag } = premiumMod;

const DAY = 864e5;
// Активен грант (В): план + бъдеща крайна дата.
const GRANT = () => ({ grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 30 * DAY) });
// Изтекъл и изчистен от метлата (Г1): grantPlan NULL, grantUntil остава като история.
const NO_GRANT = () => ({ grantPlan: null, grantUntil: null });

function seed(rows) {
  store.server.clear();
  for (const r of rows) store.server.set(r.id, { grantPlan: null, grantUntil: null, ...r });
}
beforeEach(() => vi.clearAllMocks());

describe("syncServerPaidFlag — колоната = платено състояние (не trial)", () => {
  it("сървър с активен грант става isPremium=true", async () => {
    seed([{ id: "s1", isPremium: false, plan: "free", ...GRANT() }]);
    expect(await syncServerPaidFlag("s1")).toBe(true);
    expect(store.server.get("s1").isPremium).toBe(true);
  });

  // K2 (решение на собственика 16.12.2026, „Keep chosen period“): преходът към платено НЕ пипа
  // срока — от 3.17.0 операторът го избира (Free 7/14/30), а „без срок“ е избор в таблото.
  it("преход към платено (грант) със срок 30 дни пази 30 (изборът на оператора)", async () => {
    seed([{ id: "r1", isPremium: false, plan: "free", ...GRANT(), archiveRetentionDays: 30 }]);
    expect(await syncServerPaidFlag("r1")).toBe(true);
    expect(store.server.get("r1").archiveRetentionDays).toBe(30);
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });

  it("преход към платено със срок 7 пази 7", async () => {
    seed([{ id: "r1b", isPremium: false, plan: "free", ...GRANT(), archiveRetentionDays: 7 }]);
    await syncServerPaidFlag("r1b");
    expect(store.server.get("r1b").archiveRetentionDays).toBe(7);
  });

  it("premium.js вече не изнася paidRetentionPatch (никой път не прави 30 → безсрочно)", async () => {
    const mod = await import("../lib/premium.js");
    expect(mod.paidRetentionPatch).toBeUndefined();
  });

  it("вече платен сървър със срок 30 не се пипа (не е преход — може да е избор на оператора)", async () => {
    seed([{ id: "r2", isPremium: true, plan: "premium", archiveRetentionDays: 30 }]);
    await syncServerPaidFlag("r2");
    expect(store.server.get("r2").archiveRetentionDays).toBe(30);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("преход към платено с друг срок (напр. 90) не се пипа", async () => {
    seed([{ id: "r3", isPremium: false, plan: "free", ...GRANT(), archiveRetentionDays: 90 }]);
    await syncServerPaidFlag("r3");
    expect(store.server.get("r3").archiveRetentionDays).toBe(90);
  });

  it("собствен платен план → true, дори без грант", async () => {
    seed([{ id: "s2", isPremium: false, plan: "whitelabel", ...NO_GRANT() }]);
    expect(await syncServerPaidFlag("s2")).toBe(true);
  });

  it("изтекъл грант (grantUntil в миналото) НЕ дава premium", async () => {
    seed([{ id: "s3", isPremium: true, plan: "free", grantPlan: "whitelabel", grantUntil: new Date(Date.now() - DAY) }]);
    expect(await syncServerPaidFlag("s3")).toBe(false);
    expect(store.server.get("s3").isPremium).toBe(false);
  });

  it("сървър със собствен план и изчистен грант ОСТАВА premium", async () => {
    seed([{ id: "s4", isPremium: true, plan: "premium", grantPlan: null, grantUntil: new Date(Date.now() - DAY) }]);
    expect(await syncServerPaidFlag("s4")).toBe(true);
  });

  it("идемпотентно — не пише, ако колоната вече е вярна", async () => {
    seed([{ id: "s5", isPremium: true, plan: "free", ...GRANT() }]);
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
  // а щом нещо външно вдигне isPremium → резурекция без плащане.
  // Сега: жив статус ИЛИ жив гратис ИЛИ собствен план ИЛИ активен грант.
  it("собствен абонамент с ЖИВ статус (active), но незаписан plan → остава платен", async () => {
    // Out-of-order webhook: subscription.updated дойде ПРЕДИ checkout.completed.
    seed([{ id: "g1", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_123", stripeStatus: "active",
            accessUntil: null }]);
    expect(await syncServerPaidFlag("g1")).toBe(true);
    expect(store.server.get("g1").isPremium).toBe(true);
  });

  it("past_due (дунинг гратис) остава платен — дунингът сваля отделно след 14 дни", async () => {
    seed([{ id: "gp", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_x", stripeStatus: "past_due",
            accessUntil: null }]);
    expect(await syncServerPaidFlag("gp")).toBe(true);
  });

  it("голи маркери БЕЗ жив статус (subscriptionId + planSource, статус празен) → СВАЛЯ (fail-closed)", async () => {
    // Точно резурекционната дупка: празен/непознат статус вече НЕ пази достъп.
    seed([{ id: "g2", isPremium: true, plan: "free", planSource: "stripe",
            stripeSubscriptionId: "sub_dead", stripeStatus: "",
            accessUntil: null }]);
    expect(await syncServerPaidFlag("g2")).toBe(false);
    expect(store.server.get("g2").isPremium).toBe(false);
  });

  it("жив гратис (accessUntil в бъдещето) е платено състояние (v40)", async () => {
    seed([{ id: "gg", isPremium: false, plan: "free", planSource: null,
            stripeSubscriptionId: null, stripeStatus: "canceled",
            accessUntil: new Date(Date.now() + 10 * 864e5) }]);
    expect(await syncServerPaidFlag("gg")).toBe(true);
  });

  it("истински free сървър (без следа от абонамент) СЕ сваля", async () => {
    seed([{ id: "g3", isPremium: true, plan: "free", planSource: null,
            stripeSubscriptionId: null, stripeStatus: null,
            accessUntil: null }]);
    expect(await syncServerPaidFlag("g3")).toBe(false);
    expect(store.server.get("g3").isPremium).toBe(false);
  });
});

describe("3.18.0 — многосървърният синхрон го няма", () => {
  it("premium.js не изнася syncAgencyServersPaidFlag и AGENCY_PLANS", () => {
    expect(premiumMod.syncAgencyServersPaidFlag).toBeUndefined();
    expect(premiumMod.AGENCY_PLANS).toBeUndefined();
  });
});

// ─── Изтичане на приходи през grandfather гарда (червен екип, 07.08.2026) ─────
// Гардът беше добавен, за да НЕ сваля заварени абонати (isPremium=true при
// plan="free"). Но условието му беше „има stripeSubscriptionId ИЛИ planSource“,
// а прекратеният абонамент оставя и двете. Понеже самият sync вдига isPremium
// при друг източник на права, се получаваше самозахранващ се цикъл:
//   сървър с МЪРТЪВ абонамент получава друг източник → isPremium=true
//   източникът свършва → гардът вижда „isPremium + subscription id“ → остава платен
// завинаги, безплатно. Разбивача го доказа с PoC; тук го заковаваме върху гранта
// (3.18.0): активен грант → платен; изчистен грант → обратно на безплатен.
describe("grandfather гардът не възкресява прекратен абонамент", () => {
  const TERMINATED = ["canceled", "cancelled", "incomplete_expired", "disputed", "unpaid"];

  for (const status of TERMINATED) {
    it(`статус „${status}“ → края на гранта връща сървъра на безплатен`, async () => {
      seed([{
        id: "victim", isPremium: false, plan: "free",
        planSource: "stripe", stripeSubscriptionId: "sub_dead", stripeStatus: status,
      }]);
      const s = store.server.get("victim");

      Object.assign(s, GRANT());
      expect(await syncServerPaidFlag("victim")).toBe(true);

      Object.assign(s, { grantPlan: null });
      expect(await syncServerPaidFlag("victim")).toBe(false);
      expect(store.server.get("victim").isPremium).toBe(false);
    });
  }

  it("ЖИВ абонамент в дунинг (past_due) НЕ се сваля — гратисът е нарочен", async () => {
    seed([{
      id: "grace", isPremium: true, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_live", stripeStatus: "past_due",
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
      accessUntil: null,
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
    }]);
    const s = store.server.get("ref");
    Object.assign(s, GRANT());
    expect(await syncServerPaidFlag("ref")).toBe(true);
    Object.assign(s, { grantPlan: null });
    expect(await syncServerPaidFlag("ref")).toBe(false);
  });

  it("„unpaid“ след изчерпан дунинг гратис не възкресява достъпа", async () => {
    seed([{
      id: "dun", isPremium: false, plan: "free",
      planSource: "stripe", stripeSubscriptionId: "sub_y", stripeStatus: "unpaid",
    }]);
    const s = store.server.get("dun");
    Object.assign(s, GRANT());
    await syncServerPaidFlag("dun");
    Object.assign(s, { grantPlan: null });
    expect(await syncServerPaidFlag("dun")).toBe(false);
  });
});
