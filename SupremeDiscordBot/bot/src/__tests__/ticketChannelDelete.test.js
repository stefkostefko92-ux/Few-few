// RB3 (финално ревю на 3.17.0, Разбивача): триенето на затворен тикет от таблото
// трие и канала в Discord. Бекендът вече е изтрил реда (условно) и вика
// /internal/ticket-channel-delete. Тук: само канал от СЪЩИЯ сървър, white-label
// клиентът пръв, изчезналият канал е успех, липсващото право е честен провал.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const { deleteTicketChannel, channelDeleteStatus } = await import("../internal/ticketChannelDelete.js");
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

  it("каналът вече го няма (10003) → успех, gone: true, кешът се чисти", async () => {
    const g = fakeGuild(async () => { throw apiError(10003); });
    ticketChannelCache.set(CID, { ticketId: "t1", expiresAt: Date.now() + 60_000 });
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: true, gone: true });
    expect(ticketChannelCache.has(CID)).toBe(false);
  });

  it("изчезна между fetch и delete (10003 при delete) → успех, gone: true, кешът се чисти", async () => {
    const ch = fakeChannel({ delete: vi.fn(async () => { throw apiError(10003); }) });
    const g = fakeGuild(async () => ch);
    ticketChannelCache.set(CID, { ticketId: "t1", expiresAt: Date.now() + 60_000 });
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: true, gone: true });
    expect(ticketChannelCache.has(CID)).toBe(false);
  });

  it("няма право (50013) → честен провал MISSING_PERMISSIONS", async () => {
    const ch = fakeChannel({ delete: vi.fn(async () => { throw apiError(50013); }) });
    const g = fakeGuild(async () => ch);
    expect(await deleteTicketChannel([fakeClient({ guild: g })], { serverId: SID, channelId: CID })).toEqual({ ok: false, code: "MISSING_PERMISSIONS" });
  });

  it("ботът не е в сървъра → GUILD_NOT_FOUND", async () => {
    expect(await deleteTicketChannel([fakeClient()], { serverId: SID, channelId: CID })).toEqual({ ok: false, code: "GUILD_NOT_FOUND" });
  });

  it("DC3: white-label клиентът няма право (50013), главният е в сървъра с право → трие главният", async () => {
    const denied = fakeChannel({ delete: vi.fn(async () => { throw apiError(50013); }) });
    const allowed = fakeChannel();
    const brand = fakeClient({ guild: fakeGuild(async () => denied) });
    const main = fakeClient({ guild: fakeGuild(async () => allowed) });
    expect(await deleteTicketChannel([brand, main], { serverId: SID, channelId: CID })).toEqual({ ok: true });
    expect(denied.delete).toHaveBeenCalledTimes(1);
    expect(allowed.delete).toHaveBeenCalledTimes(1);
  });

  it("DC3: и двата клиента нямат право → MISSING_PERMISSIONS (последният отказ)", async () => {
    const mk = () => fakeClient({ guild: fakeGuild(async () => fakeChannel({ delete: vi.fn(async () => { throw apiError(50013); }) })) });
    expect(await deleteTicketChannel([mk(), mk()], { serverId: SID, channelId: CID })).toEqual({ ok: false, code: "MISSING_PERMISSIONS" });
  });

  it("DC3: чужд канал при първия клиент → спира веднага, вторият не опитва", async () => {
    const foreign = fakeChannel({ guildId: "999999999999999999" });
    const other = fakeChannel();
    const r = await deleteTicketChannel([fakeClient({ guild: fakeGuild(async () => foreign) }), fakeClient({ guild: fakeGuild(async () => other) })], { serverId: SID, channelId: CID });
    expect(r).toEqual({ ok: false, code: "FOREIGN_CHANNEL" });
    expect(other.delete).not.toHaveBeenCalled();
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
    expect(route).toMatch(/deleteTicketChannel\(clientsFor\(serverId, client\)/); // редът: whitelabelScope319.test.js
    expect(route).toContain("deleteTicketChannel(");
  });

  it("статусът идва от channelDeleteStatus (проверен поведенчески долу)", () => {
    expect(route).toMatch(/res\.status\(channelDeleteStatus\(r\)\)\.json\(/);
  });

  it("channelDeleteStatus: успех 200, лоша заявка 400, провал в Discord 502", () => {
    expect(channelDeleteStatus({ ok: true })).toBe(200);
    expect(channelDeleteStatus({ ok: true, gone: true })).toBe(200);
    expect(channelDeleteStatus({ ok: false, code: "BAD_REQUEST" })).toBe(400);
    for (const code of ["GUILD_NOT_FOUND", "FOREIGN_CHANNEL", "MISSING_PERMISSIONS", "DELETE_FAILED", "FETCH_FAILED"]) {
      expect(channelDeleteStatus({ ok: false, code })).toBe(502);
    }
  });
});
