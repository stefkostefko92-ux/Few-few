// Чистата част на unpublish-drafts.ts — за теста seo-directory.test.ts.
//
// 22.12.2026: 9 чернови от сийда („Чернова. Попълнете липсващите данни…“, „(пример)“)
// бяха публикувани на живо и влизаха в sitemap-а и в справочника. Черновата се скрива само
// ако е ПРАЗНА: попълни ли човек телефон, адрес, работно време или имейл, записът е негов
// и не се пипа. Примерният запис има измислен адрес, затова при него решава телефонът.
export const DRAFT_MARK = "Чернова. Попълнете липсващите данни";
export const EXAMPLE_MARK = "(пример)";

export type DraftCandidate = {
  name: string;
  description: string;
  phone: string;
  phone2?: string;
  email?: string;
  address?: string;
  hours?: string;
};

const realPhone = (p = "") => /[1-9]/.test(p);

export function isDraftRecord(r: DraftCandidate): boolean {
  if (realPhone(r.phone) || realPhone(r.phone2)) return false;
  if (r.name.includes(EXAMPLE_MARK)) return true;
  return r.description.includes(DRAFT_MARK) && !r.email?.trim() && !r.address?.trim() && !r.hours?.trim();
}
