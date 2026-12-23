import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../auth/guards.js';

/**
 * Твърде много опити: преведената страница за грешка (src/server.ts), не английският ред на
 * express-rate-limit. Форма със свой отговор (връща грешката на място) подава собствен `handler`.
 */
export function tooMany(_req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(429));
}
