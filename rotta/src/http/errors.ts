import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { ZodError, type ZodType } from 'zod';
import { isUniqueViolation } from '../db-errors.js';
import { safeIssues } from '../logger.js';

/** Грешка към клиента: HTTP статус + машинен код. Текстът за човек се превежда в клиента. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Машинни подробности към отговора (напр. списък с липсващи полета) — никога лични данни. */
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export const notFound = (): HttpError => new HttpError(404, 'NOT_FOUND');
export const forbidden = (): HttpError => new HttpError(403, 'FORBIDDEN');
export const unauthorized = (code = 'UNAUTHORIZED'): HttpError => new HttpError(401, code);
export const conflict = (code: string): HttpError => new HttpError(409, code);
export const badRequest = (code: string): HttpError => new HttpError(400, code);
/** Грешен имейл, парола или код — един и същ отговор, за да не се познава кое не е вярно. */
export const invalidCredentials = (): HttpError => unauthorized('INVALID_CREDENTIALS');

/** За `.catch`: уникалното ограничение в базата → 409 с кода; всяка друга грешка продължава нагоре. */
export const conflictOnUnique =
  (code: string) =>
  (e: unknown): never => {
    if (isUniqueViolation(e)) throw conflict(code);
    throw e;
  };

/** zod на всеки външен вход; грешката носи само пътища и кодове (H6). */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  return schema.parse(data);
}

export const uuidParam = (req: Request, name = 'id'): string => {
  const v = req.params[name];
  if (typeof v !== 'string' || !/^[0-9a-f-]{36}$/i.test(v)) throw notFound();
  return v;
};

export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof ZodError) {
      const issues = safeIssues(err).map((i) => `${i.path}:${i.code}`);
      logger.info({ route: req.route?.path, issues }, 'невалиден вход');
      res.status(400).json({ error: 'VALIDATION', issues });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ ...err.details, error: err.code });
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    if (status === 413) {
      res.status(413).json({ error: 'TOO_LARGE' });
      return;
    }
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: 'BAD_REQUEST' });
      return;
    }
    // Без съобщението на грешката в лога — може да носи данни; само вида и маршрута.
    const kind = err instanceof Error ? err.name : typeof err;
    logger.error({ kind, route: req.route?.path, method: req.method }, 'вътрешна грешка');
    res.status(500).json({ error: 'INTERNAL' });
  };
}
