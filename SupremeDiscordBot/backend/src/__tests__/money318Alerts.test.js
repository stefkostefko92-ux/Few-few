// backend/src/__tests__/money318Alerts.test.js
// 3.18.0, кръг 2 (KH): алармата за двойно плащане (Discord + стар Stripe) е
// познат вид в ALERT_KINDS, а дроселът на alertOwner не расте без край —
// записите, по-стари от прозореца, се чистят при всяко пращане.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.MAIN_OWNER_ID = "100000000000000001";
delete process.env.SECURITY_ALERTS_DM;

const dmUser = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ dmUser: (...a) => dmUser(...a) }));

const { alertOwner, ALERT_KINDS, _resetAlertThrottle, _alertThrottleSize } = await import("../lib/securityAlerts.js");

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const MIN = 60 * 1000;

beforeEach(() => {
  dmUser.mockReset();
  dmUser.mockResolvedValue(undefined);
  _resetAlertThrottle();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-17T10:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("KH — BILLING_DOUBLE_SOURCE е в ALERT_KINDS", () => {
  it("стойността е „billing-double-source“", () => {
    expect(ALERT_KINDS.BILLING_DOUBLE_SOURCE).toBe("billing-double-source");
  });

  it.each(["routes/stripe.js", "routes/discordEntitlements.js"])(
    "%s строи вида от константата, не от литерал",
    (rel) => {
      const src = readFileSync(join(SRC, rel), "utf8");
      expect(src).toContain("ALERT_KINDS.BILLING_DOUBLE_SOURCE}:");
      expect(src).not.toMatch(/[`"']billing-double-source/);
    },
  );
});

describe("KH — дроселът не расте без край", () => {
  it("записите, по-стари от 15 минути, се чистят при следващо пращане", async () => {
    expect(await alertOwner("billing-double-source:g1:e1", "t", "d")).toBe(true);
    expect(await alertOwner("billing-double-source:g2:e2", "t", "d")).toBe(true);
    expect(_alertThrottleSize()).toBe(2);

    vi.setSystemTime(new Date(Date.now() + 16 * MIN));
    expect(await alertOwner("billing-double-source:g3:e3", "t", "d")).toBe(true);

    expect(_alertThrottleSize()).toBe(1);
  });

  it("дроселът още работи: същият вид в прозореца не праща втори път", async () => {
    expect(await alertOwner("billing-double-source:g1:e1", "t", "d")).toBe(true);
    vi.setSystemTime(new Date(Date.now() + 5 * MIN));
    expect(await alertOwner("billing-double-source:g1:e1", "t", "d")).toBe(false);
    expect(dmUser).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(Date.now() + 11 * MIN));
    expect(await alertOwner("billing-double-source:g1:e1", "t", "d")).toBe(true);
    expect(dmUser).toHaveBeenCalledTimes(2);
  });
});
