// bot/src/__tests__/premiumGrant.test.js
// 3.18.0 · Е7 — /premium status след махането на Agency (docs/AGENCY_REMOVAL_SPEC.md).
// Сървър с безплатен White-label грант (grantPlan/grantUntil/grantReason от GET /bot/server/:id)
// вижда честен ред с датата; „Agency seat“ не съществува никъде в отговора.
//
// Ключът за новия низ (договор с реализацията): "premium.grantFreeUntil", с {{date}} (синтаксисът
// на бота — виж i18n/index.js). В en: „Free White-label until {{date}} — the Agency plan has ended.“
import { describe, it, expect, vi, beforeEach } from "vitest";
import en from "../i18n/en.js";
import bg from "../i18n/bg.js";
import de from "../i18n/de.js";
import es from "../i18n/es.js";
import fr from "../i18n/fr.js";
import it_ from "../i18n/it.js";
import nl from "../i18n/nl.js";
import pl from "../i18n/pl.js";

process.env.API_SECRET = "test-secret";
const apiGet = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => apiGet(...a), post: vi.fn(), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const premium = (await import("../commands/premium.js")).default;

const GRANT_KEY = "premium.grantFreeUntil";
// Фиксирана дата далеч в бъдещето — няма нужда от fake timers.
const GRANT_UNTIL_ISO = "2099-01-01T00:00:00.000Z";
const GRANT_UNTIL_UNIX = Date.parse(GRANT_UNTIL_ISO) / 1000;
const PAST_UNTIL_ISO = "2020-01-01T00:00:00.000Z";

// Отговор на backend-а за преместен сървър: грант, без собствен абонамент.
function grantOnlyServer(extra = {}) {
  return {
    id: "g1",
    isPremium: true,
    plan: "whitelabel",
    planSource: null,
    premiumSince: "2026-12-17T00:00:00.000Z",
    grantPlan: "whitelabel",
    grantUntil: GRANT_UNTIL_ISO,
    grantReason: "agency_ended",
    ...extra,
  };
}

function interaction(locale) {
  return {
    client: {}, guildId: "g1", id: "i1", locale,
    member: { permissions: { has: () => true } },
    options: { getSubcommand: () => "status", getString: () => null },
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
  };
}

// Целият видим текст на отговора (низове от content/embeds/fields), без значение как е подреден.
function allText(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(allText).join("\n");
  if (value && typeof value === "object") return Object.values(value).map(allText).join("\n");
  return "";
}

async function statusReply(server, locale) {
  apiGet.mockResolvedValue({ data: server });
  const i = interaction(locale);
  await premium.execute(i);
  expect(i.editReply).toHaveBeenCalledTimes(1);
  return allText(i.editReply.mock.calls[0][0]);
}

beforeEach(() => { vi.clearAllMocks(); });

describe("Е7 — /premium status с безплатен White-label грант", () => {
  it("Е7: сървър само с грант вижда реда „Free White-label until <дата> — the Agency plan has ended“", async () => {
    const text = await statusReply(grantOnlyServer());
    expect(text).toMatch(/Free White-label until/i);
    expect(text).toMatch(/the Agency plan has ended/i);
  });

  it("Е7: датата в реда е датата на гранта (grantUntil), не друга", async () => {
    const text = await statusReply(grantOnlyServer());
    // Съществуващият стил на командата е Discord timestamp <t:unix:D>; приемаме и ISO дата.
    const discordStamp = new RegExp(`<t:${GRANT_UNTIL_UNIX}:[a-zA-Z]>`);
    const isoDay = /2099-01-01/;
    expect(discordStamp.test(text) || isoDay.test(text)).toBe(true);
  });

  it("Е7: отговорът не казва „Agency seat“, нито когато в payload-а още има легаси agencyId", async () => {
    const text = await statusReply(grantOnlyServer({ agencyId: "agency-legacy-1" }));
    expect(text).not.toMatch(/Agency seat/i);
  });

  it("Е7: легаси agencyId без грант и без собствен абонамент пак не води до „Agency seat“", async () => {
    const text = await statusReply({
      id: "g1", isPremium: true, plan: "premium", planSource: null,
      premiumSince: "2026-12-17T00:00:00.000Z", agencyId: "agency-legacy-1",
    });
    expect(text).not.toMatch(/Agency seat/i);
  });

  it("Е7: сървър със собствен Discord абонамент И активен грант показва и двете — абонаментът не се скрива", async () => {
    const text = await statusReply(grantOnlyServer({
      plan: "whitelabel", planSource: "discord", discordSubscriptionStatus: 0,
      discordCurrentPeriodEnd: "2099-02-01T00:00:00.000Z",
    }));
    expect(text).toMatch(/Discord subscription/);
    expect(text).toMatch(/Free White-label until/i);
  });

  it("Е7: изтекъл грант (grantUntil в миналото) не показва ред „Free White-label until“", async () => {
    const text = await statusReply(grantOnlyServer({
      plan: "premium", planSource: "discord", discordSubscriptionStatus: 0,
      grantUntil: PAST_UNTIL_ISO,
    }));
    expect(text).not.toMatch(/Free White-label until/i);
  });

  it("Е7: езикът на отговора следва Discord локала — bg потребител получава българския низ с датата", async () => {
    const template = bg[GRANT_KEY];
    expect(template, `липсва ключ ${GRANT_KEY} в bg.js`).toBeTypeOf("string");
    const text = await statusReply(grantOnlyServer(), "bg");
    const [before, after] = template.split(/\{\{\s*date\s*\}\}/);
    expect(text).toContain(before.trim());
    expect(text).toContain(after.trim());
    expect(text).not.toMatch(/\{\{\s*date\s*\}\}/);
  });
});

describe("Е7 — низът за гранта съществува на 8-те езика на бота", () => {
  const LOCALES = { en, bg, de, es, fr, it: it_, nl, pl };

  for (const [lang, locale] of Object.entries(LOCALES)) {
    it(`Е7: ${lang} има ключ ${GRANT_KEY} с {{date}}`, () => {
      expect(locale[GRANT_KEY], `липсва ключ ${GRANT_KEY}`).toBeTypeOf("string");
      expect(locale[GRANT_KEY]).toMatch(/\{\{\s*date\s*\}\}/);
      expect(locale[GRANT_KEY]).not.toMatch(/Agency seat/i);
    });
  }

  for (const [lang, locale] of Object.entries(LOCALES)) {
    if (lang === "en") continue;
    it(`Е7: ${lang} е преведен, а не копие на английския текст`, () => {
      expect(locale[GRANT_KEY], `липсва ключ ${GRANT_KEY}`).toBeTypeOf("string");
      expect(locale[GRANT_KEY]).not.toBe(en[GRANT_KEY]);
    });
  }
});
