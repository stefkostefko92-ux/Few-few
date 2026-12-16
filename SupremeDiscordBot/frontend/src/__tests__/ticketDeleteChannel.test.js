// RB3 (финално ревю на 3.17.0): триенето от таблото трие и канала в Discord.
// Таблото казва истината: текстът не обещава „каналът не се пипа“, а когато ботът
// не успее (`channelDeleted: false`), администраторът вижда предупреждение.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const LANGS = ["bg", "de", "en", "es", "fr", "it", "nl", "pl"];

describe("RB3 — таблото и каналът в Discord", () => {
  it("TicketsPage показва предупреждението от channelLeftWarning (поведението — долу)", () => {
    const page = src("../pages/TicketsPage.jsx");
    expect(page).toMatch(/const warn = channelLeftWarning\(data\);\s*if \(warn\) toast\.error\(t\(warn\)\);/);
  });

  it("channelLeftWarning: само изрично false предупреждава; true, null (тикет без канал) и стар отговор — не", async () => {
    const { channelLeftWarning } = await import("../lib/ticketDelete.js");
    expect(channelLeftWarning({ ok: true, channelDeleted: false })).toBe("tickets.delete.channelLeft");
    expect(channelLeftWarning({ ok: true, channelDeleted: true })).toBeNull();
    expect(channelLeftWarning({ ok: true, channelDeleted: null })).toBeNull();
    expect(channelLeftWarning({ ok: true })).toBeNull();
    expect(channelLeftWarning(undefined)).toBeNull();
  });

  it.each(LANGS)("%s: channelLeft назовава и двете права (канал и нишка)", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    expect(dict["tickets.delete.channelLeft"], lang).toContain("Manage Channels");
    expect(dict["tickets.delete.channelLeft"], lang).toContain("Manage Threads");
  });

  it.each(LANGS)("%s: ключът channelLeft го има, текстовете не обещават, че каналът остава", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    expect(dict["tickets.delete.channelLeft"], lang).toBeTruthy();
    expect(dict["tickets.delete.body"], lang).toBeTruthy();
    expect(dict["help.tickets.delete"], lang).toBeTruthy();
  });

  it("en: тялото казва, че и каналът се трие", async () => {
    const en = (await import("../i18n/dashboard/en.js")).default;
    expect(en["tickets.delete.body"]).not.toMatch(/not touched/i);
    expect(en["tickets.delete.body"]).toMatch(/Discord channel/i);
    expect(en["help.tickets.delete"]).toMatch(/channel/i);
  });

  it("bg: тялото казва, че и каналът се трие", async () => {
    const bg = (await import("../i18n/dashboard/bg.js")).default;
    expect(bg["tickets.delete.body"]).not.toMatch(/не се пипа/);
    expect(bg["tickets.delete.body"]).toMatch(/канал/);
  });

  it.each(["de", "es", "fr", "it", "nl", "pl"])("%s: старото „каналът не се пипа“ го няма", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    const old = { de: /bleibt unberührt/, es: /no se toca/, fr: /n'est pas touché/, it: /non viene toccato/, nl: /blijft ongemoeid/, pl: /pozostaje bez zmian/ }[lang];
    expect(dict["tickets.delete.body"]).not.toMatch(old);
  });
});
