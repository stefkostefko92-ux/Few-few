// bot/src/__tests__/formDmStart.test.js
// 3.18.2 — DM формулярът не стартираше ИЗОБЩО (снимка от собственика, 17.12.2026: „I couldn't send you a
// DM. Please enable DMs…“ при отворени ЛС). Първопричина: `sendQuestion` ползва `color: INFO`, а
// импортът от colors.js беше само `{ SUCCESS, DANGER }` (от 1f8bdbd22d, 13.11.2026) → ReferenceError
// при ПЪРВИЯ въпрос → общият catch го казваше като „затворени ЛС“. Никой тест не минаваше през
// `runFormSession`, затова грешката живя месец.
//
// Тук: (1) стартът наистина праща първия въпрос в ЛС; (2) „затворени ЛС“ се казва САМО при кода на
// Discord за това (50007), всяка друга грешка → честно „не можа да започне“, без да обвинява човека.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../utils/api.js", () => ({
  submitApplication: vi.fn(),
  updateApplicationReviewMessage: vi.fn(),
  getServer: vi.fn(async () => null),
}));

const { runFormSession } = await import("../utils/formSession.js");
const { INFO } = await import("../utils/colors.js");
const { t } = await import("../i18n/index.js");

let n = 0;
function setup({ dmError } = {}) {
  const userId = `10000000000000000${++n}`;
  const dm = {
    send: vi.fn(async () => {
      if (dmError) throw dmError;
      return { id: "m1" };
    }),
    createMessageCollector: vi.fn(() => ({ on: vi.fn() })),
    createMessageComponentCollector: vi.fn(() => ({ on: vi.fn() })),
  };
  const interaction = {
    locale: "en-US",
    guildId: "200000000000000001",
    channelId: "300000000000000001",
    client: { guilds: { cache: new Map() }, users: { cache: new Map() }, channels: { cache: new Map() } },
    user: { id: userId, createDM: vi.fn(async () => dm) },
    editReply: vi.fn(async () => {}),
  };
  return { dm, interaction };
}

const form = (type = "TEXT") => ({
  id: `form-${type}-${n}`,
  name: "Staff application",
  isApplication: true,
  questions: [{ id: "q1", label: "Why do you want to join?", type, order: 0, required: true, choices: ["Yes", "No"] }],
});

describe("DM формулярът стартира (3.18.2)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("текстов въпрос: първият въпрос стига до ЛС, без „затворени ЛС“", async () => {
    const { dm, interaction } = setup();
    await runFormSession(interaction, form("TEXT"), { id: null });
    expect(dm.send).toHaveBeenCalled();
    const first = dm.send.mock.calls[0][0];
    expect(first.embeds[0].description).toContain("Why do you want to join?");
    expect(first.embeds[0].color).toBe(INFO);
    expect(dm.createMessageCollector).toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it("въпрос с избор: въпросът и падащото меню стигат до ЛС", async () => {
    const { dm, interaction } = setup();
    await runFormSession(interaction, form("SELECT"), { id: null });
    expect(dm.send).toHaveBeenCalledTimes(2);
    expect(dm.send.mock.calls[1][0].components).toHaveLength(1);
    expect(dm.createMessageComponentCollector).toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it("затворени ЛС (Discord 50007) → „разреши ЛС“", async () => {
    const err = Object.assign(new Error("Cannot send messages to this user"), { code: 50007 });
    const { interaction } = setup({ dmError: err });
    await runFormSession(interaction, form("TEXT"), { id: null });
    expect(interaction.editReply).toHaveBeenCalledWith(t("form.dmFailed", "en"));
  });

  it("друга грешка → „не можа да започне“, НЕ „разреши ЛС“ (не обвинява човека)", async () => {
    const { interaction } = setup({ dmError: new TypeError("boom") });
    await runFormSession(interaction, form("TEXT"), { id: null });
    expect(interaction.editReply).toHaveBeenCalledWith(t("form.startFailed", "en"));
    expect(interaction.editReply).not.toHaveBeenCalledWith(t("form.dmFailed", "en"));
  });

  it("след неуспешен старт човекът не остава заключен („вече е активна“)", async () => {
    const { dm, interaction } = setup({ dmError: new TypeError("boom") });
    const f = form("TEXT");
    await runFormSession(interaction, f, { id: null });
    dm.send.mockImplementation(async () => ({ id: "m2" }));
    interaction.editReply.mockClear();
    await runFormSession(interaction, f, { id: null });
    expect(dm.send.mock.calls.at(-1)[0].embeds[0].description).toContain("Why do you want to join?");
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  // Ревю 3.18.2 (Дискорджията + Кодаджията): Discord има ДВА кода за „не мога да пиша на този човек“ —
  // discord-api-types изнася CannotSendMessagesToThisUserErrorCodes = [50007, 50278] (50278 = няма общ сървър).
  it("няма общ сървър (Discord 50278) → също „разреши ЛС“, не „грешката е при нас“", async () => {
    const err = Object.assign(new Error("Cannot send messages to this user"), { code: 50278 });
    const { interaction } = setup({ dmError: err });
    await runFormSession(interaction, form("TEXT"), { id: null });
    expect(interaction.editReply).toHaveBeenCalledWith(t("form.dmFailed", "en"));
  });

  it("isDmClosedError: точно двата кода на Discord, нищо друго", async () => {
    const { isDmClosedError, DM_CLOSED_CODES } = await import("../utils/discordErrors.js");
    expect([...DM_CLOSED_CODES]).toEqual([50007, 50278]);
    for (const code of [50007, 50278, "50007"]) expect(isDmClosedError({ code })).toBe(true);
    for (const code of [10013, 50001, 20001, "ECONNRESET", undefined]) expect(isDmClosedError({ code })).toBe(false);
    expect(isDmClosedError(null)).toBe(false);
  });

  // Ревю 3.18.2 (Дискорджията): при вече активна сесия ЛС-то „вече имаш активен формуляр“ се пращаше в
  // гол `catch {}` — ако не стигне, човекът вижда само „провери ЛС“ и нищо в ЛС. Сега го вижда в отговора.
  it("вече активна сесия и ЛС не стига → съобщението идва в отговора, грешката се логва", async () => {
    const { dm, interaction } = setup();
    const f = form("TEXT");
    await runFormSession(interaction, f, { id: null }); // заключва човека — сесията тече
    dm.send.mockImplementation(async () => { throw Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }); });
    interaction.editReply.mockClear();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runFormSession(interaction, f, { id: null });
    expect(interaction.editReply).toHaveBeenCalledWith(t("form.alreadyActive", "en"));
    expect(warn.mock.calls.flat().join(" ")).toMatch(/50007/);
    warn.mockRestore();
  });

  it("ключът form.startFailed съществува и не е същият текст като dmFailed", () => {
    expect(t("form.startFailed", "en")).not.toBe("form.startFailed");
    expect(t("form.startFailed", "en")).not.toBe(t("form.dmFailed", "en"));
  });
});
