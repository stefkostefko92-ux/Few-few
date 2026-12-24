// Чистата част на seed-ai.ts (без база) — за теста deploy-content.test.ts.
//
// Белегът пази КОИ уроци са добавяни, не кога: така при деплой влиза само новият
// (13-и) урок, а урок, изтрит от админа, не се връща — адресът му вече е в белега.
export function freshLessons<T extends { slug: string }>(
  lessons: readonly T[],
  mark: string | null,
): { fresh: T[]; mark: string } {
  const seen = new Set((mark ?? "").split(",").filter(Boolean));
  const fresh = lessons.filter((l) => !seen.has(l.slug));
  return { fresh, mark: [...new Set([...seen, ...lessons.map((l) => l.slug)])].join(",") };
}
