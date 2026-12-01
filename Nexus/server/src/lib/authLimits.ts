import rateLimit from 'express-rate-limit';

/**
 * Лимитът на входа за `/api/auth` (на IP, за минута). Таванът е админ настройка
 * (`login_rate_max_per_min`) и се чете при всяка заявка, затова промяна в панела важи веднага.
 *
 * Изходът не е удостоверяване: иска валиден токен и остава под общия `apiLimiter`, затова не
 * харчи квотата на входа. Иначе играчи зад общ IP (училище, NAT) изчерпват входа с изходи.
 * `req.path` е относителен спрямо точката на монтиране (`/api/auth`).
 */
export function makeAuthLimiter(limit: () => number) {
  return rateLimit({ windowMs: 60_000, limit, skip: (req) => req.path === '/logout' });
}
