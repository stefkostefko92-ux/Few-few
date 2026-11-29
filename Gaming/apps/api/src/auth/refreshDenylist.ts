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

export async function revokeRefreshToken(token: string, expSec: number | undefined): Promise<void> {
  const ttl = Math.max(1, (expSec ?? Math.floor(Date.now() / 1000) + 30 * 86_400) - Math.floor(Date.now() / 1000));
  try {
    await redis.set(key(token), "1", "EX", ttl);
  } catch (err) {
    logger.warn({ err }, "revokeRefreshToken failed");
  }
}

/**
 * Отменен ли е токенът. При недостъпен Redis — в продукция „да“ (fail
 * closed: по-добре нов вход, отколкото подновяване с отменен токен).
 */
export async function isRefreshRevoked(token: string): Promise<boolean> {
  try {
    return (await redis.exists(key(token))) > 0;
  } catch (err) {
    logger.warn({ err }, "refresh denylist unavailable");
    return env.isProd;
  }
}
