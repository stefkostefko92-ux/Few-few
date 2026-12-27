// bot/src/__tests__/channelPatchQueue.test.js
// 3.24.1 — затваряне, повторно отваряне, ескалация и местене не чакат лимита за ПРЕИМЕНУВАНЕ.
//
// Discord пуска малко преименувания на канал за кратко време. discord.js праща във всяка редакция на канал
// ключовете `name` и `topic`, макар и празни, а опашката на @discordjs/rest съди по наличието на ключа —
// затова редакция без ново име стоеше зад чакащото преименуване (до края на лимита).
// Тук участва ИСТИНСКАТА опашка: подменя се само HTTP-то (`makeRequest`), не `client.rest.patch`.
import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "discord.js";
import { sendOnlyChangedFields } from "../utils/channelPatch.js";

vi.mock("../utils/api.js", () => ({ api: { get: vi.fn(), post: vi.fn(async () => ({ data: {} })) } }));

const G = "333333333333333333", CH = "700000000000000001", OPEN = "700000000000000010", CLOSED = "700000000000000020";
const RETRY_S = 1.2;

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function setup({ wrap = true } = {}) {
  const calls = [];
  let limited = false, parent = OPEN;
  const makeRequest = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, body, at: Date.now() });
    if (body?.name && !limited) {
      limited = true;
      return json(429, { retry_after: RETRY_S, global: false }, {
        "retry-after": String(RETRY_S), "x-ratelimit-limit": "5", "x-ratelimit-remaining": "4", "x-ratelimit-reset-after": "1",
      });
    }
    parent = body?.parent_id ?? parent;
    return json(200, { id: CH, type: 0, guild_id: G, name: "t", position: 0, parent_id: parent, permission_overwrites: body?.permission_overwrites ?? [] });
  };
  const client = new Client({ intents: [], rest: { makeRequest } });
  client.rest.setToken("x");
  if (wrap) sendOnlyChangedFields(client);
  const guild = client.guilds._add({
    id: G, name: "G", owner_id: "1", features: [], emojis: [], stickers: [], members: [],
    roles: [{ id: G, name: "@everyone", permissions: "0", position: 0 }],
    channels: [
      { id: OPEN, type: 4, name: "open", position: 0 }, { id: CLOSED, type: 4, name: "closed", position: 1 },
      { id: CH, type: 0, name: "t", position: 0, parent_id: OPEN, permission_overwrites: [] },
    ],
  });
  return { client, guild, channel: guild.channels.cache.get(CH), calls };
}

const clients = [];
const track = (s) => { clients.push(s.client); return s; };
afterEach(async () => { while (clients.length) await clients.pop().destroy(); });

/** Пуска преименуване, което удря лимита, и мери колко чака `action` след него. */
async function waitBehindRename(s, action) {
  const rename = s.channel.setName("third-rename");
  await vi.waitFor(() => expect(s.calls).toHaveLength(1));
  await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  await action(s);
  const waited = Date.now() - t0;
  await rename;
  return waited;
}

describe("редакция на канал зад чакащо преименуване", () => {
  it("местене в категория (затваряне, отваряне, ескалация) минава веднага", async () => {
    const s = track(setup());
    expect(await waitBehindRename(s, ({ channel }) => channel.setParent(CLOSED, { lockPermissions: false }))).toBeLessThan(500);
    expect(s.channel.parentId).toBe(CLOSED);
  });

  it("местене с права (/ticket move) минава веднага", async () => {
    const s = track(setup());
    const waited = await waitBehindRename(s, ({ guild, channel }) => guild.channels.edit(channel, {
      parent: CLOSED, lockPermissions: false, permissionOverwrites: [{ id: G, type: 0, allow: 0n, deny: 1024n }],
    }));
    expect(waited).toBeLessThan(500);
    expect(s.calls.find((c) => c.body?.parent_id === CLOSED).body).toEqual({
      parent_id: CLOSED, lock_permissions: false, permission_overwrites: [{ id: G, type: 0, allow: "0", deny: "1024" }],
    });
  });

  it("самото преименуване си чака лимита и накрая влиза", async () => {
    const s = track(setup());
    await waitBehindRename(s, ({ channel }) => channel.setParent(CLOSED, { lockPermissions: false }));
    const renames = s.calls.filter((c) => c.body?.name === "third-rename");
    expect(renames).toHaveLength(2);
    expect(renames[1].at - renames[0].at).toBeGreaterThanOrEqual(RETRY_S * 1000 - 50);
  });

  it("без поправката местенето чака — тестът наистина мери опашката", async () => {
    const s = track(setup({ wrap: false }));
    expect(await waitBehindRename(s, ({ channel }) => channel.setParent(CLOSED, { lockPermissions: false }))).toBeGreaterThan(800);
  });
});

describe("sendOnlyChangedFields пипа само празните ключове", () => {
  const sent = async (options) => {
    const patch = vi.fn(async () => "ok");
    const client = { rest: { patch } };
    sendOnlyChangedFields(client);
    expect(await client.rest.patch("/channels/1", options)).toBe("ok");
    return patch.mock.calls[0];
  };
  it("null, false, 0 и празен низ остават — те са стойности", async () => {
    expect(await sent({ body: { parent_id: null, archived: false, rate_limit_per_user: 0, topic: "", name: undefined }, reason: "r" }))
      .toEqual(["/channels/1", { body: { parent_id: null, archived: false, rate_limit_per_user: 0, topic: "" }, reason: "r" }]);
  });
  it("масив, липсващо тяло и липсващи опции минават непроменени", async () => {
    const list = [{ id: "1", position: undefined }];
    expect((await sent({ body: list }))[1].body).toBe(list);
    expect(await sent({ reason: "r" })).toEqual(["/channels/1", { reason: "r" }]);
    expect(await sent(undefined)).toEqual(["/channels/1", undefined]);
  });
});

it("всеки клиент на бота (основният и White-label) минава през поправката", () => {
  const root = new URL("..", import.meta.url).pathname;
  const files = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".js") && !f.includes("__tests__"));
  const creators = files.filter((f) => /new Client\(/.test(readFileSync(join(root, f), "utf8")));
  expect(creators.sort()).toEqual(["index.js", "services/clientManager.js"]);
  for (const f of creators) expect(readFileSync(join(root, f), "utf8"), f).toMatch(/sendOnlyChangedFields\(client\)/);
});
