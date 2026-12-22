// Чистата част на unpublish-drafts.ts — за теста seo-directory.test.ts.
//
// 22.12.2026: 9 чернови от сийда („Чернова. Попълнете липсващите данни…“, „(пример)“)
// бяха публикувани на живо и влизаха в sitemap-а и в справочника. Скрива се само
// запис БЕЗ истински телефон: попълненият е на човек и не се пипа.
export const DRAFT_MARK = "Чернова. Попълнете липсващите данни";
export const EXAMPLE_MARK = "(пример)";

export function isDraftRecord(r: { name: string; description: string; phone: string }): boolean {
  const digits = r.phone.replace(/\D/g, "");
  if (digits && !/^0+$/.test(digits)) return false;
  return r.description.includes(DRAFT_MARK) || r.name.includes(EXAMPLE_MARK);
}
