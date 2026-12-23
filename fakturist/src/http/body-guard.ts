import type { NextFunction, Request, Response } from 'express';

/**
 * Знаците, които PostgreSQL отказва в TEXT/JSONB (0x00) и които нямат място в документ (управляващите
 * без табулация и нови редове). Браузърна форма не ги праща — заявка с тях е 400, не 500 от базата.
 */
// И несдвоен сурогат („\ud800“ в JSON): няма UTF-8 запис — базата и XML-ът го отказват.
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]|\p{Surrogate}/u;

export function hasForbiddenChars(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (typeof value === 'string') return FORBIDDEN.test(value);
  if (Array.isArray(value)) return value.some((item) => hasForbiddenChars(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.entries(value).some(
      ([key, item]) => FORBIDDEN.test(key) || hasForbiddenChars(item, depth + 1),
    );
  }
  return false;
}

/** Адресът — пътят и параметрите: „%00“ в тях стига до базата също като полето на форма. */
function hasForbiddenUrl(req: Request): boolean {
  try {
    if (FORBIDDEN.test(decodeURIComponent(req.path))) return true;
  } catch {
    // Адрес, който URL не разчита („//%zz“), остава за рутера — 404.
    return false;
  }
  return hasForbiddenChars(req.query);
}

export function rejectControlCharsInUrl(
  onBad: (req: Request, res: Response, next: NextFunction) => void,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (hasForbiddenUrl(req)) return onBad(req, res, next);
    next();
  };
}

/** След разчитането на тялото (форма или JSON): управляващ знак → `onBad` (400 по пътя). */
export function rejectControlChars(
  onBad: (req: Request, res: Response, next: NextFunction) => void,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (hasForbiddenChars(req.body)) return onBad(req, res, next);
    next();
  };
}
