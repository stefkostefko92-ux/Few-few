import { pino } from "pino";
import { env } from "./env.js";

/**
 * Structured logging (pino). Never log PII / secrets / cards (S14).
 * Pretty transport only in dev; JSON in prod.
 */
/**
 * What never reaches a log line. pino-http logs the request AND the response
 * headers, so the session cookies the API sets (`set-cookie`: the 30-day
 * refresh token) and the service secret the realtime server sends must go too.
 */
export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-internal-secret"]',
  'req.headers["stripe-signature"]',
  'res.headers["set-cookie"]',
  // IP адресът е лични данни, които не ни трябват в журнала след заявката
  // (лимитите за честота пазят своя ключ отделно и за минути).
  "req.remoteAddress",
  "req.remotePort",
  'req.headers["x-forwarded-for"]',
  'req.headers["x-real-ip"]',
  "*.password",
  "*.passwordHash",
];

export const logger = pino({
  level: env.isProd ? "info" : "debug",
  redact: { paths: LOG_REDACT_PATHS, remove: true },
  transport: env.isProd
    ? undefined
    : {
        target: "pino-pretty",
        options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" },
      },
});
