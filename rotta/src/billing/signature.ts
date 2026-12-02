import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Подписът на известията на Revolut (SPEC инв. 66; както в rilievi): HMAC-SHA256 с тайната на webhook-а над
 * `v1.<Revolut-Request-Timestamp>.<суровото тяло>`, hex, в `Revolut-Signature` като `v1=<hex>` (при смяна на
 * тайната — няколко, със запетая; стига един). Времето е в милисекунди (или секунди), до 5 минути разлика.
 * Сравнение в постоянно време. Схемата е за проверка с истински webhook в Sandbox (справката, т. 3).
 */
export const TOLERANCE_MS = 5 * 60_000;

const HEX = /^v1=([0-9a-f]{64})$/;

export function signatureValid(
  raw: Buffer,
  timestamp: string | undefined,
  header: string | undefined,
  secret: string | null,
  now = Date.now(),
): boolean {
  if (!secret || !timestamp || !/^\d{10,13}$/.test(timestamp) || !header) return false;
  const ms = timestamp.length <= 10 ? Number(timestamp) * 1000 : Number(timestamp);
  if (Math.abs(now - ms) > TOLERANCE_MS) return false;
  const expected = createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`v1.${timestamp}.`, 'utf8'), raw]))
    .digest();
  return header.split(',').some((part) => {
    const m = HEX.exec(part.trim());
    return m ? timingSafeEqual(expected, Buffer.from(m[1]!, 'hex')) : false;
  });
}
