// bot/src/__tests__/ticketWelcome.test.js
// Собственикът, 15.12.2026 (снимка на тикет с две съобщения — „Ticket #0003“ и „📋 Form
// Submission“): „I want these two to be in 1 embed in every ticket.“
//
// Договорът:
//  1. Без отговори — приветствието е същото като преди: едно съобщение, един embed.
//  2. С отговори, които се побират — ЕДИН embed: приветствието, после заглавието на формата и
//     отговорите. Заглавието, бутоните, полето за приоритет и долният ред остават.
//  3. Дълги отговори — нито един знак не се губи (старият код рязаше на 4096). Всеки embed е
//     ≤ 4096 знака описание, всяко съобщение ≤ 6000 знака общо и ≤ 10 embed-а (лимитите на
//     Discord). Продължението е в същото съобщение, докато се побира, после в следващото.
//  4. Пътят в бота: createTicketFromPanel праща приветствието през помощника и вече няма
//     отделно съобщение „📋 Form Submission“. И модалът, и формата в лични съобщения минават
//     оттам (formSession.js → createTicketFromPanel).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildTicketWelcomeMessages,
  formAnswersText,
  EMBED_DESC_MAX,
  MESSAGE_EMBEDS_TOTAL_MAX,
  MESSAGE_EMBEDS_MAX,
} from "../utils/ticketWelcome.js";

const base = {
  title: "Ticket #0003",
  welcome: "Hello <@1>, welcome to your ticket! Support will be with you shortly.\n\nWhen you're done, press the **Close** button below.",
  color: 0x00e5ff,
  fields: undefined,
  footer: { text: "Test · Ticket ID: cmxp49nk" },
  timestamp: "2026-12-15T21:50:00.000Z",
  answersTitle: "📋 Form Submission",
};

const embedChars = (e) =>
  (e.title?.length || 0) + (e.description?.length || 0) + (e.footer?.text?.length || 0) +
  (e.fields || []).reduce((n, f) => n + f.name.length + f.value.length, 0);
const noWs = (s) => s.replace(/\s+/g, "");

describe("Приветствие и отговори от формата в един embed", () => {
  it("без отговори — едно съобщение, един embed, както преди", () => {
    const msgs = buildTicketWelcomeMessages({ ...base, answers: null });
    expect(msgs).toHaveLength(1);
    expect(msgs[0].embeds).toHaveLength(1);
    const [e] = msgs[0].embeds;
    expect(e).toMatchObject({ title: base.title, description: base.welcome, color: base.color, footer: base.footer, timestamp: base.timestamp });
    expect(buildTicketWelcomeMessages({ ...base, answers: {} })).toEqual(msgs);
  });

  it("отговори, които се побират — ЕДИН embed с приветствието и отговорите", () => {
    const answers = {
      "Клип на ситуацията - под формата на линк": "https://example.com/clip",
      "Обяснение кое правило смятате, че е нарушено.": "Правило 4",
      "По кое време се е случило това.": "21:30",
    };
    const msgs = buildTicketWelcomeMessages({ ...base, answers, fields: [{ name: "Priority", value: "🔴 Urgent", inline: true }] });
    expect(msgs).toHaveLength(1);
    expect(msgs[0].embeds).toHaveLength(1);
    const [e] = msgs[0].embeds;
    expect(e.title).toBe(base.title);
    expect(e.footer).toEqual(base.footer);
    expect(e.fields).toEqual([{ name: "Priority", value: "🔴 Urgent", inline: true }]);
    expect(e.description.startsWith(base.welcome)).toBe(true);
    expect(e.description).toContain("**📋 Form Submission**");
    expect(e.description).toContain("**Обяснение кое правило смятате, че е нарушено.**\nПравило 4");
    expect(e.description.indexOf(base.welcome)).toBeLessThan(e.description.indexOf("📋 Form Submission"));
    expect(e.description).toBe(`${base.welcome}\n\n**📋 Form Submission**\n${formAnswersText(answers)}`);
  });

  it("празен отговор не се показва", () => {
    expect(formAnswersText({ A: "1", B: "   ", C: "" })).toBe("**A**\n1");
  });

  it("дълги отговори — нищо не се губи и лимитите на Discord се пазят", () => {
    const long = (n, w) => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");
    const answers = {
      "Кратко разяснение": long(900, "дума"),              // ~6000 знака
      "Още": "ред\n".repeat(1500),                           // много редове
      "Без интервали": "х".repeat(5000),                     // принудително рязане
      "Последен въпрос": "край",
    };
    const msgs = buildTicketWelcomeMessages({ ...base, answers });
    expect(msgs.length).toBeGreaterThan(1);
    const embeds = msgs.flatMap((m) => m.embeds);
    for (const e of embeds) expect(e.description.length).toBeLessThanOrEqual(EMBED_DESC_MAX);
    for (const m of msgs) {
      expect(m.embeds.length).toBeLessThanOrEqual(MESSAGE_EMBEDS_MAX);
      expect(m.embeds.reduce((n, e) => n + embedChars(e), 0)).toBeLessThanOrEqual(MESSAGE_EMBEDS_TOTAL_MAX);
    }
    // Заглавието и долният ред са само на първия embed; продълженията са в същия цвят.
    expect(embeds[0].title).toBe(base.title);
    expect(embeds[0].description.startsWith(base.welcome)).toBe(true);
    for (const e of embeds.slice(1)) { expect(e.title).toBeUndefined(); expect(e.color).toBe(base.color); }
    // Нито един знак не е изгубен (интервалите на местата на рязане не се броят).
    const full = `${base.welcome}\n\n**📋 Form Submission**\n${formAnswersText(answers)}`;
    expect(noWs(embeds.map((e) => e.description).join(""))).toBe(noWs(full));
    expect(embeds.at(-1).description.endsWith("**Последен въпрос**\nкрай")).toBe(true);
    // Първото съобщение е напълнено до лимита, преди да започне второ.
    expect(msgs[0].embeds.length).toBeGreaterThan(1);
  });

  it("рязането предпочита празен ред пред средата на отговор", () => {
    const answers = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`Въпрос ${i}`, "а".repeat(150)]));
    const msgs = buildTicketWelcomeMessages({ ...base, answers });
    const embeds = msgs.flatMap((m) => m.embeds);
    expect(embeds.length).toBeGreaterThan(1);
    // Всяко продължение започва с цял въпрос, не с парче от отговор.
    for (const e of embeds.slice(1)) expect(e.description).toMatch(/^\*\*Въпрос \d+\*\*\n/);
  });

  it("ботът праща приветствието през помощника и вече няма отделно „Form Submission“", () => {
    const src = readFileSync(new URL("../events/interactionCreate.js", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("async function createTicketFromPanel"));
    const body = fn.slice(0, fn.indexOf("\nasync function ", 10) > 0 ? fn.indexOf("\nasync function ", 10) : undefined);
    expect(body).toMatch(/buildTicketWelcomeMessages\(\{/);
    expect(body).toMatch(/answers: formAnswers/);
    expect(body).toMatch(/answersTitle: t\("tkt\.formSubmission", guildLang\)/);
    // Старото второ съобщение (embed със заглавие tkt.formSubmission и рязане на 4096) го няма.
    expect(body).not.toMatch(/title: t\("tkt\.formSubmission"/);
    expect(body).not.toMatch(/transcript\.slice\(0, 4096\)/);
    // Модалът и формата в лични съобщения стигат до същата функция с отговорите.
    const session = readFileSync(new URL("../utils/formSession.js", import.meta.url), "utf8");
    expect(session).toMatch(/createTicketFromPanel\(interactionLike, session\.panel, formAnswers\)/);
  });
});
