import { describe, expect, it } from "vitest";
import { consumeInvite, INVITE_TTL_SEC, rememberInvite, socketOriginAllowed, type InviteStore } from "./invites.js";

function memStore(): InviteStore & { ttl: Map<string, number> } {
  const data = new Map<string, string>();
  const ttl = new Map<string, number>();
  return {
    ttl,
    async set(key, value, _mode, seconds) {
      data.set(key, value);
      ttl.set(key, seconds);
      return "OK";
    },
    async getdel(key) {
      const v = data.get(key) ?? null;
      data.delete(key);
      return v;
    },
  };
}

describe("покани — приема се само изпратена покана", () => {
  it("без изпратена покана приемането не прави нищо", async () => {
    const s = memStore();
    expect(await consumeInvite(s, "A", "B", "CHESS")).toBe(false);
  });

  it("изпратената покана се приема веднъж, с живот INVITE_TTL_SEC", async () => {
    const s = memStore();
    await rememberInvite(s, "A", "B", "CHESS");
    expect([...s.ttl.values()]).toEqual([INVITE_TTL_SEC]);
    expect(await consumeInvite(s, "A", "B", "CHESS")).toBe(true);
    expect(await consumeInvite(s, "A", "B", "CHESS")).toBe(false);
  });

  it("поканата е за точно тази игра и в тази посока", async () => {
    const s = memStore();
    await rememberInvite(s, "A", "B", "CHESS");
    expect(await consumeInvite(s, "A", "B", "BELOTE")).toBe(false);
    expect(await consumeInvite(s, "B", "A", "CHESS")).toBe(false);
    expect(await consumeInvite(s, "A", "B", "CHESS")).toBe(true);
  });
});

describe("socketOriginAllowed — WebSocket от чужд сайт се отказва", () => {
  const allowed = ["https://gaming.carbonstealth.eu"];
  it("нашият произход минава", () => expect(socketOriginAllowed("https://gaming.carbonstealth.eu", allowed)).toBe(true));
  it("друг поддомейн (same-site) не минава", () =>
    expect(socketOriginAllowed("https://evil.carbonstealth.eu", allowed)).toBe(false));
  it("`null` не минава", () => expect(socketOriginAllowed("null", allowed)).toBe(false));
  it("без Origin (не-браузър, same-origin polling) минава", () => expect(socketOriginAllowed(undefined, allowed)).toBe(true));
});
