// bot/src/__tests__/privacyCommand.test.js
// /privacy — лесно достъпният път за изтриване на данни за ВСЕКИ Discord
// потребител (Discord Developer Terms §5(b)). Гейтва: командата съществува с
// двата подкоманди, каталогът (и трите копия) я обявява, локализацията я има,
// ботът има вътрешния endpoint за ръчна реконсилиация, а `delete` не трие без
// потвърждение и праща самообслужването към /bot/dsr/erase.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const apiPost = vi.fn();
const apiGet = vi.fn();
vi.mock("../utils/api.js", () => ({ default: { post: (...a) => apiPost(...a), get: (...a) => apiGet(...a) } }));

const privacy = (await import("../commands/privacy.js")).default;
const { COMMAND_CATALOG } = await import("../utils/commandsCatalog.js");
const { CMD_DESC_L10N } = await import("../utils/commandLocalizations.js");
const HERE = dirname(fileURLToPath(import.meta.url));

beforeEach(() => vi.clearAllMocks());

describe("дефиниция", () => {
  it("/privacy има подкоманди info и delete и локализирано описание", () => {
    const json = privacy.data.toJSON();
    expect(json.name).toBe("privacy");
    expect(json.options.map((o) => o.name).sort()).toEqual(["delete", "info"]);
    expect(Object.keys(CMD_DESC_L10N.privacy).sort()).toEqual(["bg", "de", "es-ES", "fr", "it", "nl", "pl"]);
    expect(json.description_localizations.bg).toContain("данни");
  });

  it("каталогът обявява /privacy info и /privacy delete (и трите копия са еднакви)", () => {
    const all = COMMAND_CATALOG.flatMap((c) => c.commands.map((x) => x.name));
    expect(all).toContain("/privacy info");
    expect(all).toContain("/privacy delete");
    const bot = readFileSync(join(HERE, "../utils/commandsCatalog.js"), "utf8");
    expect(readFileSync(join(HERE, "../../../backend/src/data/commandsCatalog.js"), "utf8")).toBe(bot);
    expect(readFileSync(join(HERE, "../../../frontend/src/data/commandsCatalog.js"), "utf8")).toBe(bot);
  });

  it("slash командите се синхронизират САМИ при старт (ready.js) — иначе /privacy не съществува след деплой", () => {
    const ready = readFileSync(join(HERE, "../events/ready.js"), "utf8");
    expect(ready).toContain("Routes.applicationCommands(");
    expect(ready).toMatch(/createHash\("sha256"\)/); // само при промяна на дефинициите
  });

  it("ботът има вътрешен endpoint за ръчна entitlement реконсилиация", () => {
    const src = readFileSync(join(HERE, "../index.js"), "utf8");
    expect(src).toContain('app.post("/internal/entitlement-reconcile"');
  });
});

function fakeInteraction(sub, { click, clicker } = {}) {
  const i = {
    id: "int1",
    guildId: "g1",
    user: { id: "123456789012345678" },
    options: { getSubcommand: () => sub },
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => ({
      awaitMessageComponent: vi.fn(async ({ filter }) => {
        if (!click) throw new Error("timeout");
        const btn = { user: clicker || i.user, customId: click(i), update: vi.fn(async (b) => b), deferUpdate: vi.fn(async () => {}) };
        if (!filter(btn)) throw new Error("filtered");
        return btn;
      }),
    })),
  };
  return i;
}

describe("изпълнение", () => {
  it("info чете обобщението и НЕ показва имейл/съдържание", async () => {
    apiGet.mockResolvedValue({ data: { registered: true, counts: { tickets: 2, messages: 5, applications: 0, roleSnapshots: 1, verificationAttempts: 0 } } });
    const i = fakeInteraction("info");
    await privacy.execute(i);
    expect(apiGet).toHaveBeenCalledWith("/bot/dsr/123456789012345678");
    const body = i.editReply.mock.calls[0][0];
    expect(JSON.stringify(body)).toContain("/privacy");
    expect(JSON.stringify(body)).toContain("info@carbonstealth.eu");
  });

  // Финално ревю на 3.17.0: KD1 (Дискорджията) — броенето чете споменаването в канала за
  // броене, затова „текстът никога не се чете“ беше невярно. PR9 (Правния) — таблото трие
  // само профила (identity); двата бутона са в /privacy delete; пълното копие е експортът.
  it("info казва истината: обикновените съобщения не се четат, споменаването в канала за броене — да", async () => {
    apiGet.mockResolvedValue({ data: { registered: false, counts: {} } });
    const i = fakeInteraction("info");
    await privacy.execute(i);
    const text = JSON.stringify(i.editReply.mock.calls[0][0]);
    expect(text).not.toMatch(/Message text is never read/);
    expect(text).toMatch(/Ordinary messages are never read for the game/);
    expect(text).toMatch(/mentions the bot in the counting channel/);
  });

  it("info не приписва двата бутона на таблото и сочи експорта за пълно копие", async () => {
    apiGet.mockResolvedValue({ data: { registered: true, counts: {} } });
    const i = fakeInteraction("info");
    await privacy.execute(i);
    const text = JSON.stringify(i.editReply.mock.calls[0][0]);
    expect(text).not.toMatch(/dashboard \(Privacy settings\)\. It offers two buttons/);
    expect(text).toMatch(/`\/privacy delete` here offers two buttons/);
    expect(text).toMatch(/identity only/);
    expect(text).toMatch(/Export your data/);
  });

  // LG1 (финално ревю на 3.17.0, Правния): списъкът за разпределяне по ред се трие при
  // /privacy delete — затова info го показва и го назовава в описанието.
  it("info показва в колко списъка за разпределяне по ред е човекът", async () => {
    apiGet.mockResolvedValue({ data: { registered: true, counts: { roundRobinLists: 2 } } });
    const i = fakeInteraction("info");
    await privacy.execute(i);
    const embed = i.editReply.mock.calls[0][0].embeds[0].toJSON();
    const field = embed.fields.find((f) => /round-robin/i.test(f.name));
    expect(field?.value).toBe("2");
    expect(embed.description).toMatch(/round-robin/i);
    expect(embed.description.length).toBeLessThanOrEqual(4096);
    expect(embed.fields.length).toBeLessThanOrEqual(25);
  });

  it("delete без потвърждение (timeout) не трие", async () => {
    const i = fakeInteraction("delete");
    await privacy.execute(i);
    expect(apiPost).not.toHaveBeenCalled();
    expect(JSON.stringify(i.editReply.mock.calls.at(-1)[0])).toContain("nothing was deleted");
  });

  // 3.17.1 (Изпитателят, izpitatelya-4): бутонът носи id-то на собственика в customId, затова
  // филтърът по потребител е единствената защита. Чужд клик върху същия бутон не трие нищо.
  it("delete: чужд потребител, натиснал „Yes, delete“ на собственика, не трие нищо", async () => {
    const i = fakeInteraction("delete", {
      click: (x) => `privacy:erase:${x.user.id}:${x.id}`,
      clicker: { id: "999999999999999999" },
    });
    await privacy.execute(i);
    expect(apiPost).not.toHaveBeenCalled();
    expect(JSON.stringify(i.editReply.mock.calls.at(-1)[0])).toContain("nothing was deleted");
  });

  it("cancel не трие; confirm праща identity изтриване към backend-а", async () => {
    let i = fakeInteraction("delete", { click: (x) => `privacy:cancel:${x.user.id}:${x.id}` });
    await privacy.execute(i);
    expect(apiPost).not.toHaveBeenCalled();

    apiPost.mockResolvedValue({ data: { ok: true, registered: false, counts: { messageTags: 3, roleSnapshots: 1, verificationAttempts: 0, memberships: 2 } } });
    i = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    await privacy.execute(i);
    expect(apiPost).toHaveBeenCalledWith("/bot/dsr/erase", { userId: "123456789012345678", guildId: "g1", scope: "identity" });
    expect(JSON.stringify(i.editReply.mock.calls.at(-1)[0])).toContain("✅ Done");
  });

  it("второ изтриване в рамките на 10 min → охлаждане, без повикване към backend-а", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, registered: false, counts: {} } });
    const first = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    first.user.id = "555555555555555555";
    await privacy.execute(first);
    expect(apiPost).toHaveBeenCalledTimes(1);
    const second = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    second.user.id = "555555555555555555";
    await privacy.execute(second);
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(second.editReply.mock.calls.at(-1)[0])).toContain("already erased");
  });

  it("backend 429 DSR_COOLDOWN → обяснение", async () => {
    apiPost.mockRejectedValue({ response: { status: 429, data: { code: "DSR_COOLDOWN" } } });
    const i = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    i.user.id = "666666666666666666";
    await privacy.execute(i);
    expect(JSON.stringify(i.editReply.mock.calls.at(-1)[0])).toContain("just processed");
  });

  // 3.18.0 · LG5 (финално ревю, Правния): изтриването унищожава белия бот на притежаваните
  // сървъри (dsr.js, К16.2) — таблото го казва, ботът мълчеше преди необратимото действие.
  // KD: платежните записи — дословно изречението от политиката (поне 7 години, Agency → Stripe).
  it("delete: предупреждението казва, че белият бот на притежаваните сървъри спира, и как се пазят платежните записи", async () => {
    const i = fakeInteraction("delete"); // без клик → нищо не се трие; гледаме само предупреждението
    i.user.id = "111111111111111110"; // свеж човек — 123… вече е в охлаждане от теста по-горе
    await privacy.execute(i);
    const desc = i.editReply.mock.calls[0][0].embeds[0].toJSON().description;
    expect(desc).toContain("For servers you own, it also erases the custom bot token, name and avatar — the white-label bot stops.");
    expect(desc).toContain("Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.");
    expect(desc).not.toMatch(/Payment records are kept as the law requires/);
    expect(desc.length).toBeLessThanOrEqual(4096);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("delete: отговорът показва колко бели бота са изтрити (counts.ownedCustomBots от backend-а)", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, registered: true, scope: "identity", counts: { messageTags: 0, ownedCustomBots: 2 } } });
    const i = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    i.user.id = "888888888888888888"; // друг човек — охлаждането е по потребител
    await privacy.execute(i);
    const reply = i.editReply.mock.calls.at(-1)[0];
    expect(reply.content).toMatch(/custom bots: 2\b/);
    expect(reply.content.length).toBeLessThanOrEqual(2000);
  });

  it("delete: без поле ownedCustomBots (стар backend) пише 0, не „undefined“", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, registered: false, counts: {} } });
    const i = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    i.user.id = "999999999999999990";
    await privacy.execute(i);
    const reply = i.editReply.mock.calls.at(-1)[0];
    expect(reply.content).toMatch(/custom bots: 0\b/);
    expect(reply.content).not.toMatch(/undefined/);
  });

  // 3.25.1 (ТС1): активният абонамент вече не е отказ — данните са изтрити, а човекът научава, че плащането върви.
  it("активен абонамент → изтрито, с указание къде се спира", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, registered: true, counts: {}, subscriptions: { servers: 1 } } });
    const i = fakeInteraction("delete", { click: (x) => `privacy:erase:${x.user.id}:${x.id}` });
    i.user.id = "777777777777777777"; // друг човек — охлаждането е по потребител
    await privacy.execute(i);
    const { content } = i.editReply.mock.calls.at(-1)[0];
    expect(content).toContain("✅ Done.");
    expect(content).toMatch(/1 server you own still has a paid plan/);
  });
});
