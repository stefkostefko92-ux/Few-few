import pino, { type Logger } from 'pino';
import type { DestinationStream } from 'pino';
import type { ZodError } from 'zod';

/**
 * Структурирани логове без лични данни (SPEC инв. 21): без координати, имейли, токени, пароли, бисквитки.
 * Пътищата покриват и вложени обекти до два нива (`*.lat`, `*.*.lat`).
 */
const SENSITIVE = [
  'lat',
  'lng',
  'latitude',
  'longitude',
  'email',
  'password',
  'currentPassword',
  'newPassword',
  'accessToken',
  'refreshToken',
  'token',
  'code',
  'challenge',
  'totpCode',
  'pushToken',
  'phone',
  // Ключът на Invoicetronic и съдържанието на фактурите (SPEC инв. 106).
  'apiKey',
  'authorization',
  'payload',
  'xml',
];

const paths = [
  ...SENSITIVE,
  ...SENSITIVE.map((k) => `*.${k}`),
  ...SENSITIVE.map((k) => `*.*.${k}`),
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
];

export function createLogger(destination?: DestinationStream): Logger {
  const options = {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: { paths, censor: '[скрито]' },
  };
  return destination ? pino(options, destination) : pino(options);
}

/** Грешка на валидацията за лога: само път и код — никога стойността, която я е предизвикала (H6). */
export function safeIssues(error: ZodError): { path: string; code: string }[] {
  return error.issues.map((i) => ({ path: i.path.map(String).join('.'), code: i.code }));
}
