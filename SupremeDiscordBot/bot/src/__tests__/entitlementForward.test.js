// bot/src/__tests__/entitlementForward.test.js
// Одит за готовност (14.12.2026): покупка в Discord при кратък срив на бекенда само се
// логваше — правата идваха чак с reconcile-а (на 6 ч). Сега препращането опитва пак при
// мрежова грешка или 5xx (бекендът е идемпотентен), но НЕ при 4xx (лош payload не се оправя).
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { forwardEntitlement, ENTITLEMENT_RETRY_DELAYS_MS, markEntitlementDeleted, _resetDeleted } from "../utils/entitlementForward.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENT = { id: "e1", skuId: "sku", guildId: "g1" };
const net = () => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
const http = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { error: "x" } } });

describe("препращане на entitlement с повторни опити", () => {
  it("мрежова грешка → опитва пак и успява", async () => {
    const send = vi.fn().mockRejectedValueOnce(net()).mockResolvedValueOnce({ ok: true, granted: true });
    const sleep = vi.fn().mockResolvedValue();
    const r = await forwardEntitlement("create", ENT, { send, sleep });
    expect(r).toMatchObject({ ok: true, granted: true });
    expect(send).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(ENTITLEMENT_RETRY_DELAYS_MS[0]);
  });
  it("5xx → опитва пак", async () => {
    const send = vi.fn().mockRejectedValueOnce(http(503)).mockResolvedValueOnce({ ok: true });
    expect(await forwardEntitlement("update", ENT, { send, sleep: async () => {} })).toMatchObject({ ok: true });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("4xx → без повторен опит (лош payload не се оправя)", async () => {
    const send = vi.fn().mockRejectedValue(http(400));
    await expect(forwardEntitlement("create", ENT, { send, sleep: async () => {} })).rejects.toThrow("HTTP 400");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("всички опити пропадат → хвърля последната грешка (reconcile-ът остава мрежата отдолу)", async () => {
    const send = vi.fn().mockRejectedValue(net());
    await expect(forwardEntitlement("delete", ENT, { send, sleep: async () => {} })).rejects.toThrow("ECONNREFUSED");
    expect(send).toHaveBeenCalledTimes(ENTITLEMENT_RETRY_DELAYS_MS.length + 1);
  });
  // Червен екип F2 (14.12.2026): create 503 → delete минава → повторът на create даваше
  // White-label без валиден entitlement до следващия reconcile (6 ч).
  it("delete по време на чакането → повторът на create НЕ се праща", async () => {
    _resetDeleted();
    const send = vi.fn().mockRejectedValueOnce(http(503));
    const sleep = vi.fn(async () => { markEntitlementDeleted("e1"); });
    const r = await forwardEntitlement("create", ENT, { send, sleep });
    expect(send).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ignored: "deleted meanwhile" });
  });
  it("delete и update с deleted:true се помнят; самият delete винаги се праща", async () => {
    _resetDeleted();
    const send = vi.fn().mockResolvedValue({ ok: true });
    await forwardEntitlement("delete", ENT, { send, sleep: async () => {} });
    expect(await forwardEntitlement("create", ENT, { send, sleep: async () => {} })).toMatchObject({ ignored: "deleted meanwhile" });
    _resetDeleted();
    await forwardEntitlement("update", { ...ENT, id: "e2", deleted: true }, { send, sleep: async () => {} });
    expect(await forwardEntitlement("create", { ...ENT, id: "e2" }, { send, sleep: async () => {} })).toMatchObject({ ignored: "deleted meanwhile" });
  });
  it("и трите събития минават през forwardEntitlement", () => {
    for (const f of ["entitlementCreate.js", "entitlementUpdate.js", "entitlementDelete.js"]) {
      expect(readFileSync(join(SRC, "events", f), "utf8"), f).toMatch(/forwardEntitlement\(/);
    }
  });
});
