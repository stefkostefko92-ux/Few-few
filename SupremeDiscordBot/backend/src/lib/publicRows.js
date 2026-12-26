// backend/src/lib/publicRows.js
// Какво от един ред излиза в отговор на API (3.19.0, docs/AUDIT_319_SPEC.md, Д1).
//
// Редът в `users` носи имейл, тайната на втория фактор, бележката и причината за черния списък. Едно
// `creator: true` в `include` ги пращаше на всеки администратор, който отвори тикет на този човек.
// Затова потребител в отговор се избира САМО оттук. Гейт: `__tests__/audit319Gates.test.js`.
import { Prisma } from "@prisma/client";

/** Човек, показан в таблото: името и снимката му. */
export const PUBLIC_USER = { select: { id: true, username: true, avatar: true } };

/** Човек във вътрешна заявка (транскрипт, ЛС, съобщение към бота): само името. */
export const USER_NAME = { select: { id: true, username: true } };

// Транскриптът се сервира само от своята врата (routes/archive.js) срещу токена в `archiveUrl`.
// `archiveHtml` е и голям: списъкът го четеше от базата за всеки ред.
const TICKET_HIDDEN = new Set(["archiveHtml", "archiveToken", "archiveTokenExpiresAt"]);

/** `select` с всички колони на тикета без транскрипта и токена му. */
export const TICKET_COLUMNS = Object.freeze(Object.fromEntries(
  Object.keys(Prisma.TicketScalarFieldEnum).filter((k) => !TICKET_HIDDEN.has(k)).map((k) => [k, true]),
));

/** Копие на тикета без транскрипта и токена му — за ред, който вече е прочетен цял. */
export function publicTicket(ticket) {
  if (!ticket || typeof ticket !== "object") return ticket;
  return Object.fromEntries(Object.entries(ticket).filter(([k]) => !TICKET_HIDDEN.has(k)));
}
