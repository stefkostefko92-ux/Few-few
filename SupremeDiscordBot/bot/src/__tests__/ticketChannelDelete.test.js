// RB3 (финално ревю на 3.17.0, Разбивача): триенето на затворен тикет от таблото
// трие и канала в Discord. Бекендът вече е изтрил реда (условно) и вика
// /internal/ticket-channel-delete. Тук: само канал от СЪЩИЯ сървър, white-label
// клиентът пръв, изчезналият канал е успех, липсващото право е честен провал.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const { deleteTicketChannel } = await import("../internal/ticketChannelDelete.js");
const { ticketChannelCache } = await import("../utils/ticketCaches.js");

const SID = "222222222222222222";
const CID = "333333333333333333";
const apiError = (code) => Object.assign(new Error(`api ${code}`), { code });

function fakeChannel(over = {}) {
  return { id: CID, guildId: SID, delete: vi.fn(async () => {}), ...over };
}
function fakeClient({ guild = null } = {}) {
  return {
    guilds: {
      cache: new Map(guild ? [[SID, guild]] : []),
      fetch: vi.fn(async () => { if (!guild) throw apiError(10004); return guild; }),
    },
  };
}
function fakeGuild(fetchImpl) {
  return { id: SID, channels: { cache: new Map(), fetch: vi.fn(fetchImpl) } };
}

describe("deleteTicketChannel", () => {
  it("невалидни ID-та → BAD_REQUEST, нищо не се търси", async () => {
    const c = fakeClient();
    expect(await deleteTicketChannel([c], { serverId: "x", channelId: CID })).toEqual({ ok: false, code: "BAD_REQUEST" });
    expect(await deleteTicketChannel([c], { serverId: SID, channelId: "1; drop" })).toEqual({ ok: false, code: "BAD_REQUEST" });
    expect(c.guilds.fetch).not.toHaveBeenCalled();
  });

  it("каналът е от същия сървър → трие се с причина и кешът „канал → тикет“ се чисти", async () => {
    const ch = fakeChannel();
    const g = fakeGuild(async () => ch);
    ticketChannelCache.set(CID, { ticketId: "t1", expiresAt: Date.now() + 60_000 });
    const r = await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID });
    expect(r).toEqual({ ok: true });
    expect(ch.delete).toHaveBeenCalledTimes(1);
    expect(String(ch.delete.mock.calls[0][0])).toMatch(/dashboard/i);
    expect(ticketChannelCache.has(CID)).toBe(false);
  });

  it("канал от ДРУГ сървър → FOREIGN_CHANNEL и НЕ се трие", async () => {
    const ch = fakeChannel({ guildId: "999999999999999999" });
    const g = fakeGuild(async () => ch);
    const r = await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID });
    expect(r).toEqual({ ok: false, code: "FOREIGN_CHANNEL" });
    expect(ch.delete).not.toHaveBeenCalled();
  });

  it("каналът вече го няма (10003) → успех, gone: true", async () => {
    const g = fakeGuild(async () => { throw apiError(10003); });
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: true, gone: true });
  });

  it("изчезна между fetch и delete (10003 при delete) → успех, gone: true", async () => {
    const ch = fakeChannel({ delete: vi.fn(async () => { throw apiError(10003); }) });
    const g = fakeGuild(async () => ch);
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: true, gone: true });
  });

  it("няма право (50013) → честен провал MISSING_PERMISSIONS", async () => {
    const ch = fakeChannel({ delete: vi.fn(async () => { throw apiError(50013); }) });
    const g = fakeGuild(async () => ch);
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: false, code: "MISSING_PERMISSIONS" });
  });

  it("ботът не е в сървъра → GUILD_NOT_FOUND", async () => {
    expect(await deleteTicketChannel([fakeClient()], { serverId: SID, channelId: CID })).toEqual({ ok: false, code: "GUILD_NOT_FOUND" });
  });

  it("white-label: първият клиент няма сървъра, вторият го има → трие вторият", async () => {
    const ch = fakeChannel();
    const g = fakeGuild(async () => ch);
    const r = await deleteTicketChannel([fakeClient(), fakeClient({ guild: g })], { serverId: SID, channelId: CID });
    expect(r).toEqual({ ok: true });
    expect(ch.delete).toHaveBeenCalledTimes(1);
  });
});

describe("маршрутът /internal/ticket-channel-delete", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf8");
  const route = src.slice(src.indexOf('app.post("/internal/ticket-channel-delete"'), src.indexOf('app.post("/internal/ticket-channel-delete"') + 900);

  it("съществува и минава през white-label клиента, после главния", () => {
    expect(src).toContain('app.post("/internal/ticket-channel-delete"');
    expect(route).toMatch(/getClientForGuild\([^)]*\),\s*client\]/);
    expect(route).toContain("deleteTicketChannel(");
  });

  it("връща честен статус: 400 за лоша заявка, 502 за провал в Discord", () => {
    expect(route).toMatch(/BAD_REQUEST[\s\S]*400/);
    expect(route).toMatch(/502/);
  });
});
