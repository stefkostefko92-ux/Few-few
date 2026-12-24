// bot/src/__tests__/interactionFallback.test.js
// Регресии за ТИХИТЕ пътища в диспечера на взаимодействия (одит 07.08.2026).
//
// interactionCreate.js е верига от startsWith проверки по customId. Modal submit
// имаше резервен клон; бутоните и select менютата — НЕ. Непознат customId просто
// излизаше от try-а без никакъв отговор: Discord показва „This interaction
// failed“ след 3 секунди, а в логовете няма нищо. Случва се в реалния живот —
// панел, публикуван преди месеци и после изтрит или преконфигуриран, оставя живи
// бутони, чийто customId вече не се разпознава.
//
// Тестът гледа ИЗХОДНИЯ КОД, не поведението: файлът е 1800 реда с десетки
// зависимости, а инвариантът, който пазим, е структурен („веригата завършва с
// клон за компоненти, преди да падне в catch-а“).
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../events/interactionCreate.js"),
  "utf-8",
);

describe("диспечерът на взаимодействия не мълчи", () => {
  it("има резервен клон за непознат бутон/select (isMessageComponent)", () => {
    expect(SRC).toContain("interaction.isMessageComponent()");
  });

  it("резервният клон отговаря с преведен низ, не с мълчание", () => {
    const idx = SRC.indexOf("interaction.isMessageComponent()");
    expect(idx).toBeGreaterThan(-1);
    const block = SRC.slice(idx, idx + 700);
    expect(block).toContain("error.componentExpired");
    expect(block).toContain("MessageFlags.Ephemeral");
  });

  it("резервният клон оставя следа в лога (иначе дефектът е невидим)", () => {
    const idx = SRC.indexOf("interaction.isMessageComponent()");
    const block = SRC.slice(idx, idx + 700);
    expect(block).toMatch(/console\.(warn|error)/);
  });

  it("резервният клон стои СЛЕД modal клона и ПРЕДИ catch-а", () => {
    const modal = SRC.indexOf("interaction.isModalSubmit()");
    const component = SRC.indexOf("interaction.isMessageComponent()");
    const katch = SRC.indexOf("} catch (err) {");
    expect(modal).toBeGreaterThan(-1);
    expect(component).toBeGreaterThan(modal);
    expect(component).toBeLessThan(katch);
  });
});

describe("създаването на тикет не оставя осиротели канали", () => {
  it("createTicket е обвит в try/catch", () => {
    const idx = SRC.indexOf("ticketResult = await createTicket(");
    expect(idx, "createTicket не се присвоява в try блок").toBeGreaterThan(-1);
    // Търсим `try {` в непосредствено предхождащия текст.
    expect(SRC.slice(Math.max(0, idx - 200), idx)).toContain("try {");
  });

  it("при провал каналът се трие — иначе виси празен завинаги", () => {
    const idx = SRC.indexOf("ticketResult = await createTicket(");
    const block = SRC.slice(idx, idx + 900);
    expect(block).toContain("channel.delete()");
  });

  it("и провалилото се ЧИСТЕНЕ оставя следа, не мълчи", () => {
    const idx = SRC.indexOf("ticketResult = await createTicket(");
    const block = SRC.slice(idx, idx + 900);
    // `.catch(() => {})` тук би значело осиротял канал без никакъв сигнал.
    expect(block).toMatch(/осиротял|console\.error/);
  });
});

describe("обратната връзка за тикет ack-ва винаги", () => {
  it("невалидна оценка не излиза с гол return (нула ack = „interaction failed“)", () => {
    const idx = SRC.indexOf("async function handleFeedback(");
    expect(idx).toBeGreaterThan(-1);
    const block = SRC.slice(idx, idx + 800);
    expect(block).not.toMatch(/rating\s*<\s*1\s*\|\|\s*rating\s*>\s*5\)\s*return;/);
    expect(block).toContain("deferUpdate");
  });
});

// ─── Cross-tenant гард по вътрешните маршрути (Кодаджията, 07.08.2026) ───────
// `client.channels.fetch(id)` търси през ВСИЧКИ guild-ове, в които е ботът —
// това е споделен бот, значи чужди сървъри. Маршрутите приемаха `serverId`
// именно за да го сверят, но го подминаваха: админ на сървър A можеше да зададе
// channelId от сървър B и съобщенията ни отиваха там.
describe("вътрешните маршрути резолвват канали В РАМКИТЕ на guild-а", () => {
  const RAW = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../index.js"),
    "utf-8",
  );
  // Коментарите се махат: обяснението на самия гард СПОМЕНАВА забранения
  // шаблон, а тест, който брои споменавания в проза, е тест за правописа.
  const INDEX = RAW.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  it("има помощник guildChannel, който минава през guild.channels", () => {
    expect(INDEX).toContain("async function guildChannel(");
    const SCOPE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../services/guildScope.js"), "utf-8")
      .split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    expect(SCOPE).toContain("guild.channels");
    expect(SCOPE).not.toMatch(/\.channels\.fetch\((?!channelId\))/);
    expect(SCOPE).not.toMatch(/\bc(lient)?\.channels\b/);
  });

  it("НИТО един маршрут със serverId не резолвва глобално", () => {
    const routes = [...INDEX.matchAll(/app\.(post|get)\("(\/[^"]+)"/g)]
      .map((m) => ({ at: m.index, name: m[2] }));
    routes.push({ at: INDEX.length, name: "<край>" });
    const offenders = [];
    for (let i = 0; i < routes.length - 1; i++) {
      const block = INDEX.slice(routes[i].at, routes[i + 1].at);
      if (/\bserverId\b/.test(block) && block.includes("client.channels.fetch")) {
        offenders.push(routes[i].name);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("всеки, който вика guildChannel(serverId, …), реално приема serverId", () => {
    const routes = [...INDEX.matchAll(/app\.post\("(\/internal\/[^"]+)"/g)]
      .map((m) => ({ at: m.index, name: m[1] }));
    routes.push({ at: INDEX.length, name: "<край>" });
    const broken = [];
    for (let i = 0; i < routes.length - 1; i++) {
      const block = INDEX.slice(routes[i].at, routes[i + 1].at);
      if (block.includes("guildChannel(serverId") &&
          !/const \{[^}]*\bserverId\b[^}]*\} = req\.body/.test(block)) {
        broken.push(routes[i].name);
      }
    }
    // ReferenceError по време на работа — синтактичната проверка не го хваща.
    expect(broken).toEqual([]);
  });
});

describe("резултатът от кандидатурата казва истината", () => {
  const INDEX = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../index.js"),
    "utf-8",
  );
  const BLOCK = INDEX.slice(INDEX.indexOf('app.post("/internal/application-apply-outcome"'), INDEX.indexOf('// ── Poll closed'));

  it("не връща твърдо ok:true — отчита дали ролите реално са раздадени", () => {
    expect(BLOCK).not.toContain("ok: true, ...result");
    expect(BLOCK).toContain("result.ok =");
  });

  it("съобщава дали guild-ът и членът са намерени", () => {
    expect(BLOCK).toContain("guildFound");
    expect(BLOCK).toContain("memberFound");
  });

  it("напусналият кандидат оставя следа в лога", () => {
    expect(BLOCK).toMatch(/console\.warn/);
  });

  it("провалено МАХАНЕ на роля вече не изчезва", () => {
    expect(BLOCK).toContain("rolesRemoveFailed");
  });
});

// ─── White-label: обвързване, ключалка, смяна на токен ──────────────────────
// H1 (решение на собственика 07.08.2026): клиентът обслужва САМО сървъра, за
// който е платено. Плюс трите дефекта на Качествения в същия файл.
describe("white-label клиентът е обвързан и се управлява коректно", () => {
  const CM = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../services/clientManager.js"),
    "utf-8",
  );

  it("event handler-ите се сверяват с обвързания сървър", () => {
    expect(CM).toContain("guildIdFromArgs");
    expect(CM).toContain("boundServerId");
    const i = CM.indexOf("const fn = (...args) =>");
    const block = CM.slice(i, i + 700);
    expect(block).toContain("boundServerId");
  });

  it("createConfiguredClient получава сървъра, за който е платено", () => {
    expect(CM).toContain("createConfiguredClient(mainClient, boundServerId)");
    expect(CM).toContain("createConfiguredClient(mainClient, serverId)");
  });

  it("рестартът форсира нов login — иначе смяната на токен е no-op", () => {
    expect(CM).toContain("{ force: true }");
    const i = CM.indexOf("if (!force && existing?.isReady())");
    expect(i, "reuse кратът не уважава force").toBeGreaterThan(-1);
  });

  it("има ключалка срещу два едновременни boot-а за един сървър", () => {
    expect(CM).toContain("bootLocks");
    const i = CM.indexOf("const inFlight = bootLocks.get(serverId)");
    expect(i).toBeGreaterThan(-1);
  });

  it("липсващ токен сваля работещия клиент, не само пропуска", () => {
    const i = CM.indexOf("if (!data?.token)");
    const block = CM.slice(i, i + 600);
    expect(block).toContain("shutdownCustomClient");
  });
});

describe("реакциите не бият Discord преди кеша", () => {
  for (const f of ["messageReactionAdd.js", "messageReactionRemove.js"]) {
    it(`${f}: справката в кеша е ПРЕДИ reaction.fetch()`, () => {
      const src = readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), `../events/${f}`),
        "utf-8",
      ).split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
      const lookup = src.indexOf("getRrmForMessage(");
      const fetch = src.indexOf("reaction.fetch()");
      expect(lookup).toBeGreaterThan(-1);
      expect(fetch).toBeGreaterThan(-1);
      expect(lookup, "REST заявката се прави преди кеша").toBeLessThan(fetch);
    });
  }
});

// Тестер (15.12.2026): отговор от таблото → „ботът е недостъпен“, а ботът е жив
// и просто не може да пише. Отказът трябва да носи причината от Discord.
describe("отговорът от таблото казва защо не е доставен", () => {
  const INDEX = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../index.js"),
    "utf-8",
  );
  const BLOCK = INDEX.slice(INDEX.indexOf('app.post("/internal/ticket-reply"'), INDEX.indexOf("// ─── Резервни копия"));

  it("провалът на channel.send връща съобщението на Discord, не общ текст", () => {
    expect(BLOCK).toMatch(/sendError = err/);
    expect(BLOCK).toMatch(/reason: `Discord refused the message: \$\{/);
    expect(BLOCK).not.toContain('reason: "Failed to send the reply to Discord"');
  });
});
