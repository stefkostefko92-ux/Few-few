// bot/src/utils/entitlementForward.js — препращане на Discord entitlement към бекенда с
// повторни опити (одит за готовност, 14.12.2026).
//
// Покупка, направена точно когато бекендът е недостъпен (деплой, рестарт), само се
// логваше — правата идваха едва с reconcile-а (на 6 ч). Бекендът е идемпотентен (същият
// entitlement е no-op, revoke сверява точния id), затова повторът е безопасен. Опитва пак
// само при мрежова грешка или 5xx; 4xx (отхвърлен payload) не се оправя от повторение.
import { sendEntitlement } from "./api.js";

export const ENTITLEMENT_RETRY_DELAYS_MS = [2_000, 10_000, 30_000];

function retryable(err) {
  const status = err?.response?.status;
  if (status) return status >= 500;
  return true; // няма отговор → мрежа/timeout
}

/**
 * @param {"create"|"update"|"delete"} type
 * @param {object} entitlement discord.js Entitlement
 * @param {{ send?: Function, sleep?: (ms:number) => Promise<void> }} [deps] за тестове
 */
export async function forwardEntitlement(type, entitlement, deps = {}) {
  const send = deps.send || sendEntitlement;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let lastErr;
  for (let attempt = 0; attempt <= ENTITLEMENT_RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await send(type, entitlement);
    } catch (err) {
      lastErr = err;
      if (!retryable(err) || attempt === ENTITLEMENT_RETRY_DELAYS_MS.length) break;
      await sleep(ENTITLEMENT_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastErr;
}
