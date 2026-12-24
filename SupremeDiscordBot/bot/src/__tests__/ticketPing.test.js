// bot/src/__tests__/ticketPing.test.js
// Кого тагва ботът при нов тикет (15.12.2026).
//
// Заявка на собственика: „Искам да мога да избирам коя роля да се тагва при
// отваряне на тикет“. Досега тагът беше винаги ролите за поддръжка
// (`supportRoleIds`) — нямаше избор, а при празен списък никой не научаваше.
//
// Договор (критерии за приемане):
//   • pingMode "SUPPORT" (и всичко непознато/липсващо — заварените панели) →
//     тагва supportRoleIds, точно както досега;
//   • "CUSTOM" → тагва pingRoleIds; празен списък = без таг;
//   • "NONE" → без таг;
//   • само валидни snowflake-и, само роли, които още са в сървъра, без @everyone
//     (id == guildId), без дубли, най-много 100 (лимитът на Discord за
//     allowed_mentions.roles);
//   • payload-ът позволява известие САМО за точния списък (`allowedMentions.roles`)
//     — никога `parse: ["roles"]`, който би известил и роли от свободен текст.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ticketPingRoleIds, ticketPingPayload, PING_MODES } from "../utils/ticketPing.js";

const A = "111111111111111111";
const B = "222222222222222222";
const C = "333333333333333333";
const GUILD = "999999999999999999";

describe("ticketPingRoleIds — режимите", () => {
  it("познава точно трите режима", () => {
    expect(PING_MODES).toEqual(["SUPPORT", "CUSTOM", "NONE"]);
  });

  it("SUPPORT тагва ролите за поддръжка", () => {
    expect(ticketPingRoleIds({ pingMode: "SUPPORT", supportRoleIds: [A, B], pingRoleIds: [C] })).toEqual([A, B]);
  });

  it("заварен панел без pingMode се държи както досега (SUPPORT)", () => {
    expect(ticketPingRoleIds({ supportRoleIds: [A] })).toEqual([A]);
    expect(ticketPingRoleIds({ pingMode: null, supportRoleIds: [A] })).toEqual([A]);
    expect(ticketPingRoleIds({ pingMode: "НЕЩО", supportRoleIds: [A] })).toEqual([A]);
  });

  it("CUSTOM тагва избраните роли, не тези за поддръжка", () => {
    expect(ticketPingRoleIds({ pingMode: "CUSTOM", supportRoleIds: [A], pingRoleIds: [B, C] })).toEqual([B, C]);
  });

  it("CUSTOM с празен списък — без таг (не пада обратно към поддръжката)", () => {
    expect(ticketPingRoleIds({ pingMode: "CUSTOM", supportRoleIds: [A], pingRoleIds: [] })).toEqual([]);
    expect(ticketPingRoleIds({ pingMode: "CUSTOM", supportRoleIds: [A] })).toEqual([]);
  });

  it("NONE — без таг", () => {
    expect(ticketPingRoleIds({ pingMode: "NONE", supportRoleIds: [A], pingRoleIds: [B] })).toEqual([]);
  });

  it("празен или липсващ панел не хвърля", () => {
    expect(ticketPingRoleIds(null)).toEqual([]);
    expect(ticketPingRoleIds({})).toEqual([]);
  });
});

describe("ticketPingRoleIds — филтърът", () => {
  it("маха роли, които вече не са в сървъра", () => {
    const hasRole = (id) => id !== B;
    expect(ticketPingRoleIds({ supportRoleIds: [A, B, C] }, { hasRole })).toEqual([A, C]);
  });

  it("маха @everyone (id == guildId), невалидни id-та и дубли", () => {
    const ids = [A, GUILD, "abc", "<@&1>", "", A, B];
    expect(ticketPingRoleIds({ pingMode: "CUSTOM", pingRoleIds: ids }, { guildId: GUILD })).toEqual([A, B]);
  });

  it("не тагва повече от 100 роли", () => {
    const many = Array.from({ length: 150 }, (_, i) => String(100000000000000000n + BigInt(i)));
    expect(ticketPingRoleIds({ supportRoleIds: many })).toHaveLength(100);
  });
});

describe("ticketPingRoleIds — THREAD режим (ревю 15.12.2026)", () => {
  // Таг в частна нишка може да добави хора в нея. Тагът не бива да дава достъп,
  // затова в нишка се тагват само роли, които и без това са вътре (поддръжката).
  it("restrictTo оставя само сечението с поддръжката", () => {
    const panel = { pingMode: "CUSTOM", supportRoleIds: [A], pingRoleIds: [A, B] };
    expect(ticketPingRoleIds(panel, { restrictTo: panel.supportRoleIds })).toEqual([A]);
  });
  it("restrictTo без поддръжка → без таг", () => {
    expect(ticketPingRoleIds({ pingMode: "CUSTOM", pingRoleIds: [B] }, { restrictTo: [] })).toEqual([]);
  });
  it("SUPPORT в нишка не се променя", () => {
    const panel = { supportRoleIds: [A, B] };
    expect(ticketPingRoleIds(panel, { restrictTo: panel.supportRoleIds })).toEqual([A, B]);
  });
});

describe("ticketPingPayload — съобщението", () => {
  it("тагва точно избраните роли и позволява известие само за тях", () => {
    const p = ticketPingPayload({ pingMode: "CUSTOM", pingRoleIds: [A, B] });
    expect(p.content).toBe(`<@&${A}> <@&${B}>`);
    expect(p.allowedMentions).toEqual({ roles: [A, B] });
  });

  it("без роли — без content и без известия", () => {
    const p = ticketPingPayload({ pingMode: "NONE", supportRoleIds: [A] });
    expect(p.content).toBeUndefined();
    expect(p.allowedMentions).toEqual({ parse: [] });
  });

  it("никога parse: [\"roles\"]", () => {
    for (const panel of [{ supportRoleIds: [A] }, { pingMode: "NONE" }, { pingMode: "CUSTOM", pingRoleIds: [B] }]) {
      expect(JSON.stringify(ticketPingPayload(panel))).not.toMatch(/"parse":\["roles"\]/);
    }
  });
});

describe("отварянето на тикет ползва помощника", () => {
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "events", "interactionCreate.js"),
    "utf-8",
  );
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  it("приветствието тагва през ticketPingPayload, с guildId и проверка в кеша на ролите", () => {
    expect(code).toMatch(/ticketPingPayload\(\s*panel/);
    expect(code).toMatch(/guildId:\s*guild\.id/);
    expect(code).toMatch(/roles\.cache\.has/);
  });

  it("в THREAD режим тагът е ограничен до поддръжката", () => {
    expect(code).toMatch(/restrictTo:\s*isThreadMode \? \(panel\.supportRoleIds \|\| \[\]\) : undefined/);
  });

  it("старият таг „всички роли за поддръжка + parse roles“ го няма", () => {
    expect(code).not.toMatch(/staffMention\s*=\s*\(panel\.supportRoleIds/);
    expect(code).not.toMatch(/parse:\s*\[\s*"roles"\s*\]/);
  });
});
