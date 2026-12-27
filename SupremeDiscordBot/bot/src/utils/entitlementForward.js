// bot/src/utils/entitlementForward.js — препращане на Discord entitlement към бекенда с
// повторни опити (одит за готовност, 14.12.2026).
//
// Покупка, направена точно когато бекендът е недостъпен (деплой, рестарт), само се
// логваше — правата идваха едва с reconcile-а (на 6 ч). Бекендът е идемпотентен (същият
// entitlement е no-op, revoke сверява точния id), затова повторът е безопасен. Опитва пак
// само при мрежова грешка или 5xx; 4xx (отхвърлен payload) не се оправя от повторение.
//
// Червен екип F2 (14.12.2026): create 503 → delete минава → повторът на create даваше права
// по вече изтрит entitlement (до следващия reconcile). Затова изтритите id-та се помнят
// (DELETED_TTL_MS) и повтор на create/update за тях спира; самият delete винаги се праща.
import { sendEntitlement } from "./api.js";
import { reconcileSoon } from "./entitlementReconcile.js";

export const ENTITLEMENT_RETRY_DELAYS_MS = [2_000, 10_000, 30_000];
/** Колко дълго помним изтрит entitlement — с запас над сбора на отлаганията. */
const DELETED_TTL_MS = 10 * 60 * 1000;

/** entitlementId → кога сме видели delete / deleted:true */
const deleted = new Map();

export function markEntitlementDeleted(id, now = Date.now()) {
  if (!id) return;
  deleted.set(id, now);
  for (const [k, at] of deleted) if (now - at > DELETED_TTL_MS) deleted.delete(k);
}

function isDeleted(id, now = Date.now()) {
  const at = deleted.get(id);
  return at != null && now - at <= DELETED_TTL_MS;
}

/** Само за тестове. */
export function _resetDeleted() { deleted.clear(); }

function retryable(err) {
  const status = err?.response?.status;
  if (status) return status >= 500;
  return true; // няма отговор → мрежа/timeout
}

/**
 * @param {"create"|"update"|"delete"} type
 * @param {object} entitlement discord.js Entitlement
 * @param {{ send?: Function, sleep?: (ms:number) => Promise<void>, onRevoked?: Function }} [deps] за тестове
 */
export async function forwardEntitlement(type, entitlement, deps = {}) {
  const send = deps.send || sendEntitlement;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const onRevoked = deps.onRevoked || reconcileSoon;
  const granting = type !== "delete";
  if (!granting || entitlement?.deleted === true) markEntitlementDeleted(entitlement?.id);
  let lastErr;
  for (let attempt = 0; attempt <= ENTITLEMENT_RETRY_DELAYS_MS.length; attempt++) {
    // create/update за entitlement, изтрит междувременно (или преди това) — не се праща.
    if (granting && entitlement?.deleted !== true && isDeleted(entitlement?.id)) {
      return { ignored: "deleted meanwhile" };
    }
    try {
      const answer = await send(type, entitlement);
      if (answer?.revoked) onRevoked();
      return answer;
    } catch (err) {
      lastErr = err;
      if (!retryable(err) || attempt === ENTITLEMENT_RETRY_DELAYS_MS.length) break;
      await sleep(ENTITLEMENT_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastErr;
}
