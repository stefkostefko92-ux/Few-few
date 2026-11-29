import { createHash } from "node:crypto";
import { redis } from "../redis.js";
import { env } from "../env.js";
import { logger } from "../logger.js";

/**
 * Изход = край на ТОЗИ refresh токен. Без това изходът само чистеше
 * бисквитките, а откраднат (копиран) refresh токен важеше още до 30 дни.
 * Пази се хешът на токена (не самият токен) до изтичането му.
 */
const key = (token: string) => `rt-revoked:${createHash("sha256").update(token).digest("hex")}`;

/**
 * При подновяване (ротация) старият токен важи още толкова — два таба, които
 * подновяват едновременно със същата бисквитка, не бива да изхвърлят играча.
 */
export const ROTATION_GRACE_SEC = 30;

const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Отменя токена до изтичането му. `reason: "logout"` — веднага;
 * `"rotated"` — след ROTATION_GRACE_SEC (токенът е заменен с нов при /refresh,
 * така че откраднато по-старо копие спира да подновява).
 */
export async function revokeRefreshToken(
  token: string,
  expSec: number | undefined,
  reason: "logout" | "rotated" = "logout",
): Promise<void> {
  const ttl = Math.max(1, (expSec ?? nowSec() + 30 * 86_400) - nowSec());
  try {
    await redis.set(key(token), reason === "logout" ? "logout" : `rotated:${nowSec()}`, "EX", ttl);
  } catch (err) {
    logger.error({ err }, "revokeRefreshToken failed — the token stays valid until it expires");
  }
}

/**
 * Отменен ли е токенът. При недостъпен Redis — в продукция „да“ (fail
 * closed: по-добре нов вход, отколкото подновяване с отменен токен).
 */
export async function isRefreshRevoked(token: string): Promise<boolean> {
  try {
    const v = await redis.get(key(token));
    if (v === null) return false;
    if (v.startsWith("rotated:")) return nowSec() - Number(v.slice("rotated:".length)) > ROTATION_GRACE_SEC;
    return true; // logout (или стара стойност)
  } catch (err) {
    logger.warn({ err }, "refresh denylist unavailable");
    return env.isProd;
  }
}
