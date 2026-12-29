// backend/src/__tests__/ticketMovePriority.test.js
// Чистите правила на 3.24.0 (docs/TICKET_MOVE_PRIORITY_SPEC.md): роля → приоритет, приоритет → таг,
// екип след местене. Живите пътища са в integration/ticketMove.integration.test.js.
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));

const {
  TICKET_SETTING_KEYS, TICKET_SETTING_DEFAULTS, TICKET_SETTINGS_PREMIUM_FIELDS, ticketSettingsSchema,
  normalizeTicketSettings, prepareFormTicketSettings, priorityForRoles, priorityPingRoleIds, priorityCategoryId,
} = await import("../lib/ticketSettings.js");
const { movedTeam } = await import("../lib/ticketMove.js");
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

const id = (n) => String(500000000000000000n + BigInt(n));
const [A, B, C, D, GUILD] = [1, 2, 3, 4, 9].map(id);
const PRIORITY_KEYS = ["Low", "Normal", "High", "Urgent"].flatMap((p) => [`autoPriority${p}RoleIds`, `priorityPing${p}RoleIds`]);

describe("П1 — осемте ключа", () => {
  it("по два на приоритет, празни по подразбиране, без Premium (самият приоритет е безплатен)", () => {
    for (const k of PRIORITY_KEYS) {
      expect(TICKET_SETTING_KEYS, k).toContain(k);
      expect(TICKET_SETTING_DEFAULTS[k], k).toEqual([]);
      expect(TICKET_SETTINGS_PREMIUM_FIELDS, k).not.toHaveProperty(k);
    }
  });
  it("схемата приема до 25 роли и отказва всичко, което не е ID на роля", () => {
    for (const k of PRIORITY_KEYS) {
      expect(ticketSettingsSchema.safeParse({ [k]: Array.from({ length: 25 }, (_, i) => id(100 + i)) }).success, k).toBe(true);
      expect(ticketSettingsSchema.safeParse({ [k]: Array.from({ length: 26 }, (_, i) => id(100 + i)) }).success, k).toBe(false);
      expect(ticketSettingsSchema.safeParse({ [k]: ["@everyone"] }).success, k).toBe(false);
    }
  });
  it("повреден запис се чете без грешка: само валидни роли, без дубли, до 25", () => {
    const many = Array.from({ length: 40 }, (_, i) => id(100 + i));
    const s = normalizeTicketSettings({ autoPriorityHighRoleIds: [A, "x", A, 7, B], priorityPingUrgentRoleIds: many, autoPriorityLowRoleIds: "A" });
    expect(s.autoPriorityHighRoleIds).toEqual([A, B]);
    expect(s.priorityPingUrgentRoleIds).toHaveLength(25);
    expect(s.autoPriorityLowRoleIds).toEqual([]);
  });
  it("същите ключове в бота и в таблото, в същия ред", () => {
    const keysOf = (text) => [...text.match(/TICKET_SETTING_KEYS = Object\.freeze\(\[([\s\S]*?)\]\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    const bot = keysOf(src("../../../bot/src/utils/ticketSettings.js"));
    expect([...bot].sort()).toEqual([...TICKET_SETTING_KEYS].sort());
    expect(keysOf(src("../../../frontend/src/components/ticketSettings.js"))).toEqual(bot);
  });
});

describe("П2 — priorityForRoles", () => {
  const s = normalizeTicketSettings({ autoPriorityUrgentRoleIds: [A], autoPriorityHighRoleIds: [B], autoPriorityLowRoleIds: [C], defaultPriority: "NORMAL" });
  it.each([
    ["роля от URGENT", [A], "URGENT"],
    ["HIGH и LOW → по-високият", [C, B], "HIGH"],
    ["само LOW → LOW, дори да е под подразбирането", [C], "LOW"],
    ["без съвпадение", [D], "NORMAL"],
    ["без роли", [], "NORMAL"],
    ["липсващи роли", undefined, "NORMAL"],
    ["не е списък", "A", "NORMAL"],
    ["боклук в списъка", [null, 5, {}, "x"], "NORMAL"],
  ])("%s", (_n, roles, expected) => expect(priorityForRoles(s, roles)).toBe(expected));
  it("подразбирането на формата важи, когато няма съвпадение", () => {
    expect(priorityForRoles({ ...s, defaultPriority: "HIGH" }, [D])).toBe("HIGH");
  });
  it("панел без тези ключове (бутон без форма) → приоритетът на панела", () => {
    expect(priorityForRoles({ defaultPriority: "LOW" }, [A])).toBe("LOW");
    expect(priorityForRoles(null, [A])).toBe("NORMAL");
  });
});

describe("П6 — priorityPingRoleIds", () => {
  it("ролите на приоритета; без настройка или непознат приоритет → празно", () => {
    const s = normalizeTicketSettings({ priorityPingUrgentRoleIds: [A, B] });
    expect(priorityPingRoleIds(s, "URGENT")).toEqual([A, B]);
    for (const [cfg, p] of [[s, "HIGH"], [s, "SUPER"], [null, "URGENT"], [{}, "URGENT"]]) expect(priorityPingRoleIds(cfg, p)).toEqual([]);
  });
});

describe("П9/П10 — категория на приоритета (3.25.0)", () => {
  const CATEGORY_KEYS = ["Urgent", "High", "Normal", "Low"].map((p) => `priorityCategory${p}Id`);
  it("четири ключа, празни по подразбиране; ID на категория или празно, нищо друго", () => {
    for (const k of CATEGORY_KEYS) {
      expect(TICKET_SETTING_KEYS, k).toContain(k);
      expect(TICKET_SETTING_DEFAULTS[k], k).toBeNull();
      expect(ticketSettingsSchema.parse({ [k]: A }), k).toEqual({ [k]: A });
      for (const empty of ["", null]) expect(ticketSettingsSchema.parse({ [k]: empty }), k).toEqual({ [k]: null });
      for (const bad of ["vip", 5, [A], "1".repeat(21)]) expect(ticketSettingsSchema.safeParse({ [k]: bad }).success, `${k} ${bad}`).toBe(false);
    }
    expect(TICKET_SETTING_KEYS).toHaveLength(42);
  });
  it("повреден запис се чете като празно", () => {
    expect(normalizeTicketSettings({ priorityCategoryHighId: "vip", priorityCategoryLowId: [A], priorityCategoryUrgentId: B }))
      .toMatchObject({ priorityCategoryHighId: null, priorityCategoryLowId: null, priorityCategoryUrgentId: B });
  });
  it("Premium, под същото право като /ticket move; Free не ги получава, останалото от приоритета — да", () => {
    for (const k of CATEGORY_KEYS) expect(TICKET_SETTINGS_PREMIUM_FIELDS[k], k).toBe("ticket.escalate");
    const raw = { ...Object.fromEntries(CATEGORY_KEYS.map((k) => [k, A])), autoPriorityUrgentRoleIds: [B], priorityPingUrgentRoleIds: [C] };
    const free = prepareFormTicketSettings(raw, { plan: "free" });
    for (const k of CATEGORY_KEYS) expect(free[k], k).toBeNull();
    expect(free).toMatchObject({ autoPriorityUrgentRoleIds: [B], priorityPingUrgentRoleIds: [C] });
    for (const plan of ["premium", "whitelabel"]) expect(prepareFormTicketSettings(raw, { plan }).priorityCategoryUrgentId, plan).toBe(A);
  });
  it("priorityCategoryId: категорията на приоритета; без настройка, панел без тях или непознат приоритет → null", () => {
    const s = normalizeTicketSettings({ priorityCategoryUrgentId: A });
    expect(priorityCategoryId(s, "URGENT")).toBe(A);
    for (const [cfg, p] of [[s, "HIGH"], [s, "SUPER"], [null, "URGENT"], [{}, "URGENT"]]) expect(priorityCategoryId(cfg, p)).toBeNull();
  });
});

describe("М22 — екипът на преместения тикет", () => {
  const team = (o) => movedTeam({ serverId: GUILD, roleIds: [], modRoleIds: [], currentTeam: [], serverTeams: [], ...o });
  it("роля с достъп: „Управление на съобщения“, екип на друга форма или вече екип на тикета", () => {
    expect(team({ roleIds: [A, B, C, D], modRoleIds: [A], serverTeams: [B], currentTeam: [C] })).toEqual([A, B, C]);
  });
  it("роля без достъп никога не влиза, дори да е екип или да може да управлява съобщения", () => {
    expect(team({ roleIds: [D], modRoleIds: [A], serverTeams: [B], currentTeam: [C] })).toEqual([]);
  });
  it("@everyone и повторенията отпадат", () => {
    expect(team({ roleIds: [GUILD, A, A], modRoleIds: [GUILD, A] })).toEqual([A]);
  });
});

describe("М20 — миграция v73", () => {
  const dir = readdirSync(new URL("../../prisma/migrations", import.meta.url)).find((d) => /_v73_ticket_move$/.test(d));
  it("само добавя двете колони", () => {
    expect(dir).toBeTruthy();
    const sql = src(`../../prisma/migrations/${dir}/migration.sql`).replace(/--.*$/gm, "");
    expect(sql).toMatch(/ADD COLUMN\s+"movedCategoryId" TEXT/);
    expect(sql).toMatch(/ADD COLUMN\s+"teamRoleIds" TEXT\[\] DEFAULT ARRAY\[\]::TEXT\[\]/);
    expect(sql).not.toMatch(/\b(DROP|UPDATE|DELETE|TRUNCATE|RENAME|ALTER COLUMN)\b/i);
  });
});
