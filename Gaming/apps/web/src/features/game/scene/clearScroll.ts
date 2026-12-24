/** Правоъгълник в координати на екрана (подмножество на DOMRect). */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const GAP = 8;

/**
 * С колко да се превърти страницата, за да не покрива прозорецът за решение нито една
 * от `parts` (всичко, по което се решава: ръка, знак на партньора, талон…).
 *
 * Избира най-малкото превъртане, след което ВСИЧКИ части са чисти и страницата може да го
 * направи. Преди се гледаше само една част — знакът беше чист, а прозорецът стоеше върху
 * индексите на ръката. Ако няма такова (тесен екран: частите са по-високи от мястото),
 * остава първата част — тя е най-важната. 0 = нищо не е покрито.
 */
export function clearScroll({
  popup: p,
  parts,
  scrollY,
  maxScroll,
  side = "auto",
}: {
  popup: Box;
  parts: Box[];
  scrollY: number;
  maxScroll: number;
  /** „below“: ако не може да се изчистят всички, първата част отива под прозореца. */
  side?: "auto" | "below";
}): number {
  const beside = (r: Box) => r.right <= p.left || r.left >= p.right;
  const covered = (r: Box, by: number) => !beside(r) && r.bottom - by > p.top && r.top - by < p.bottom;
  if (!parts.some((r) => covered(r, 0))) return 0;

  const fits = (by: number) => scrollY + by >= 0 && scrollY + by <= maxScroll;
  const above = (r: Box) => r.bottom - (p.top - GAP);
  const below = (r: Box) => r.top - (p.bottom + GAP);
  const all = parts
    .filter((r) => !beside(r))
    .flatMap((r) => [above(r), below(r)])
    .filter((by) => fits(by) && !parts.some((r) => covered(r, by)))
    .sort((a, b) => Math.abs(a) - Math.abs(b));
  if (all.length > 0) return all[0]!;

  const r = parts.find((x) => covered(x, 0))!;
  if (side === "below") return below(r);
  const near = (r.top + r.bottom) / 2 < (p.top + p.bottom) / 2 ? above(r) : below(r);
  const far = near === above(r) ? below(r) : above(r);
  return fits(near) || !fits(far) ? near : far;
}
