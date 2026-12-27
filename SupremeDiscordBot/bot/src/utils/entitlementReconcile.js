// bot/src/utils/entitlementReconcile.js
// Startup entitlement reconciliation for native Discord monetization.
//
// Discord does NOT redeliver entitlement gateway events after a disconnect, and
// a subscription's natural end arrives only as ENTITLEMENT_UPDATE with a past
// ends_at — miss that one event and the server keeps Premium forever. The docs'
// prescribed model is to treat the entitlement LIST as the source of truth, so
// on every boot we fetch all active entitlements for the application and let
// the backend converge (grant missed ones, revoke vanished ones).
import { reconcileEntitlements } from "./api.js";

const PAGE_SIZE = 100; // Discord's max per page

/** Над сбора на повторите в entitlementForward.js: новото право на смяната на план да е дошло преди проверката. */
export const RECONCILE_SOON_MS = 60_000;
let mainClient = null; // само главният бот вижда нашите права
let soon = null;

/**
 * Право беше отнето → пълната проверка идва след минута, не след до 6 часа: сървър с второ, по-ниско платено право
 * си го връща, а собственик, останал без план, научава (3.24.1). Ново събитие отлага проверката.
 */
export function reconcileSoon() {
  if (!mainClient) return; // проверката при старт тепърва предстои
  clearTimeout(soon);
  soon = setTimeout(() => runEntitlementReconcile(mainClient), RECONCILE_SOON_MS);
  soon.unref?.();
}

/**
 * Fetch ALL active entitlements for the application (paginated) and POST them
 * to the backend reconcile endpoint. Never throws — a failed reconcile logs
 * and leaves the previous state; the next boot (or live events) will catch up.
 * @param {import("discord.js").Client} client  The MAIN client, after ready.
 */
export async function runEntitlementReconcile(client) {
  mainClient = client;
  try {
    const listedAt = Date.now(); // преди първата страница: купеното след този миг може да липсва в списъка
    const all = [];
    let after;
    // Page forward until a short page. Cap the loop defensively (100 pages =
    // 10k entitlements — far beyond anything real).
    for (let page = 0; page < 100; page++) {
      const batch = await client.application.entitlements.fetch({
        limit: PAGE_SIZE,
        excludeEnded: true,
        excludeDeleted: true,
        cache: false,
        ...(after && { after }),
      });
      if (!batch.size) break;
      all.push(...batch.values());
      if (batch.size < PAGE_SIZE) break;
      // Cursor = MAX snowflake от страницата, не lastKey(): List Entitlements
      // е недокументиран за ред (общността докладва reversed при `after`), а
      // lastKey() при обърнат ред връща най-малкото id → цикълът не мърда и
      // тихо пропуска entitlements → reconcile би ги revoke-нал погрешно.
      // Max-ът гарантира forward progress независимо от реда на отговора.
      after = [...batch.keys()].reduce((m, id) => (BigInt(id) > BigInt(m) ? id : m));
    }

    const result = await reconcileEntitlements(all, listedAt);
    console.log(
      `🔄 Entitlement reconcile: ${all.length} active → granted=${result.granted} revoked=${result.revoked}`
    );
    return { ok: true, fetched: all.length, ...result };
  } catch (err) {
    // Non-fatal: 404/permission errors just mean monetization isn't enabled for
    // this application yet; network errors will be retried on the next boot.
    const reason = err?.response?.data?.error || err.message;
    console.warn("Entitlement reconcile skipped:", reason);
    return { ok: false, skipped: true, reason };
  }
}
