// bot/src/__tests__/tos3251.test.js
// 3.25.1 — правилата на Discord и нашите документи (docs/TOS_3251_SPEC.md). Номерът на критерия е в името на теста.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const apiPost = vi.fn();
const apiGet = vi.fn();
vi.mock("../utils/api.js", () => ({ default: { post: (...a) => apiPost(...a), get: (...a) => apiGet(...a) } }));

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const privacy = (await import("../commands/privacy.js")).default;
const { COMMAND_CATALOG } = await import("../utils/commandsCatalog.js");

const COMMANDS = {};
for (const f of readdirSync(join(HERE, "../commands")).filter((x) => x.endsWith(".js"))) {
  const m = await import(`../commands/${f}`);
  for (const e of Object.values(m)) if (e?.data?.toJSON) { const j = e.data.toJSON(); COMMANDS[j.name] = j; }
}

function interaction(sub, userId, button) {
  const i = {
    id: "int1", guildId: "g1", user: { id: userId },
    options: { getSubcommand: () => sub },
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => ({
      awaitMessageComponent: async () => ({ customId: `privacy:${button}:${userId}:int1`, user: { id: userId }, deferUpdate: async () => {}, update: async () => {} }),
    })),
  };
  return i;
}
const said = (i, n) => JSON.stringify(i.editReply.mock.calls.at(n)[0]);

beforeEach(() => vi.clearAllMocks());

describe("ТС1 — изтриването не чака края на абонамента", () => {
  it("ТС1.5/ТС1.7: преди потвърждението се казва за абонамента, белия бот и какво още се губи", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, registered: true, counts: {}, subscriptions: { servers: 0 } } });
    const i = interaction("delete", "100000000000000011", "erase");
    await privacy.execute(i);
    const before = said(i, 0);
    expect(before).toMatch(/does not cancel a paid subscription/);
    expect(before).toMatch(/User Settings → Subscriptions/);
    expect(before).toMatch(/white-label bot stops/);
    expect(before).not.toMatch(/must be cancelled first/);
    for (const re of [/game progress/, /poll votes/, /giveaway entries/, /round-robin/, /feedback comments/, /close reasons/, /review notes/]) expect(before, String(re)).toMatch(re);
    // Описанието на embed е до 4096 знака.
    expect(i.editReply.mock.calls[0][0].embeds[0].data.description.length).toBeLessThanOrEqual(4096);
  });

  it("ТС1.6 (ревю): паднало броене → „не успяхме да проверим“, не мълчание; без план — нищо", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, scope: "identity", registered: true, counts: {}, subscriptions: { servers: null } } });
    const i = interaction("delete", "100000000000000013", "erase");
    await privacy.execute(i);
    const { content } = i.editReply.mock.calls.at(-1)[0];
    expect(content).toMatch(/could not check whether a server you own has a paid plan/);
    expect(content).toMatch(/User Settings → Subscriptions/);
    apiPost.mockResolvedValue({ data: { ok: true, scope: "identity", registered: true, counts: {}, subscriptions: { servers: 0 } } });
    const j = interaction("delete", "100000000000000014", "erase");
    await privacy.execute(j);
    expect(j.editReply.mock.calls.at(-1)[0].content).not.toMatch(/paid plan/);
  });

  it("ТС1.6: след изтриване с платен план отговорът казва, че таксуването продължава, в лимита от 2000 знака", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, scope: "full", registered: true, counts: { tempRoleRevokeFailed: 1 }, subscriptions: { servers: 2 } } });
    const i = interaction("delete", "100000000000000012", "erasefull");
    await privacy.execute(i);
    const { content } = i.editReply.mock.calls.at(-1)[0];
    expect(content).toMatch(/2 servers you own still have a paid plan/);
    expect(content).toMatch(/User Settings → Subscriptions/);
    expect(content.length).toBeLessThanOrEqual(2000);
  });

  it("ТС1.6 (ревю): отговор без поле за абонамента (стар backend) е „не е проверено“, не мълчание", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, scope: "identity", registered: true, counts: {} } });
    const i = interaction("delete", "100000000000000015", "erase"); // ново ID: охлаждането от 10 мин. е по човек
    await privacy.execute(i);
    expect(i.editReply.mock.calls.at(-1)[0].content).toMatch(/could not check whether a server you own has a paid plan/);
  });
});

describe("ТС2.1 — /privacy info", () => {
  it("показва гласовете, участията и броячите на форми", async () => {
    apiGet.mockResolvedValue({ data: { registered: true, counts: { pollVotes: 4, giveawayEntries: 3, formCooldowns: 2 } } });
    const i = interaction("info", "100000000000000016");
    await privacy.execute(i);
    const embed = i.editReply.mock.calls.at(-1)[0].embeds[0].data;
    expect(embed.description).toMatch(/poll votes/i);
    expect(embed.fields.find((f) => /polls/i.test(f.name) && /giveaways/i.test(f.name) && /forms/i.test(f.name))?.value).toBe("4 · 3 · 2");
  });
});

describe("ТС3 — токен не се пише в команда", () => {
  it("ТС3.3: аргументите в каталога съвпадат с опциите на командата", () => {
    const bad = [];
    for (const c of COMMAND_CATALOG.flatMap((x) => x.commands)) {
      if (!c.name.startsWith("/")) continue; // менютата с десен бутон нямат аргументи
      let node = COMMANDS[c.name.slice(1).split(" ")[0]];
      for (const part of c.name.split(" ").slice(1)) node = node?.options?.find((o) => o.name === part);
      if (!node) { bad.push(`${c.name}: няма такава команда`); continue; }
      const real = (node.options || []).filter((o) => o.type > 2).map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`));
      const shown = c.signature.match(/[<[][^>\]]+[>\]]/g) || [];
      if (real.join(" ") !== shown.join(" ")) bad.push(`${c.signature} ≠ ${real.join(" ") || "(без аргументи)"}`);
    }
    expect(bad).toEqual([]);
  });

  it("ТС3.1/ТС3.2: нито каталогът, нито преводите му карат човека да пише токен", () => {
    const L = readdirSync(join(HERE, "../utils/commandsCatalogL10n")).filter((f) => f.endsWith(".js"));
    const files = ["bot/src/utils/commandsCatalog.js", "backend/src/data/commandsCatalog.js", "frontend/src/data/commandsCatalog.js",
      ...L.flatMap((f) => [`bot/src/utils/commandsCatalogL10n/${f}`, `frontend/src/i18n/commandsCatalog/${f}`])];
    for (const f of files) {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src, f).not.toMatch(/<token>/);
      const at = src.indexOf('"/premium custombot"');
      if (at > -1) expect(src.slice(at, src.indexOf("\n", src.indexOf("White-label", at))), f).not.toMatch(/token|токен|jeton/i);
    }
  });
});

describe("ТС4.1 — /bait setup dm", () => {
  it("описанието казва каквото е в кода: изключено по подразбиране", () => {
    const dm = COMMANDS.bait.options.find((o) => o.name === "setup").options.find((o) => o.name === "dm");
    expect(dm.description).toMatch(/default: off/);
    expect(readFileSync(join(ROOT, "backend/src/lib/honeypot.js"), "utf8")).toMatch(/dmUser: false/);
  });
});
