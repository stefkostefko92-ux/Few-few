/**
 * „Rientro in sede“ (SPEC инв. 89) — чистите правила: коя е спирката, къде трябва да стои и какво не я вижда.
 * Входът е подреден по `seq`, както идва от базата.
 */

export const isReturn = (s: { kind: string }): boolean => s.kind === 'RETURN';

/** Спирките с товар — без Rientro, в същия ред. */
export function cargoStops<T extends { kind: string }>(stops: readonly T[]): T[] {
  return stops.filter((s) => !isReturn(s));
}

/** Новото `seq` на Rientro, ако не е последна; `null`, ако е последна или я няма. */
export function returnMove(
  stops: readonly { id: string; kind: string; seq: number }[],
): { id: string; seq: number } | null {
  const home = stops.find(isReturn);
  if (!home) return null;
  const max = Math.max(0, ...stops.filter((s) => s.id !== home.id).map((s) => s.seq));
  return home.seq > max ? null : { id: home.id, seq: max + 1 };
}

/** Маршрутът в описанието на фактурата: „ Sassuolo → Modena“ — първата → последната спирка с товар. */
export function routeLabel(
  stops: readonly { kind: string; city: string | null; name: string }[],
): string {
  const cargo = cargoStops(stops);
  const first = cargo[0];
  const last = cargo.at(-1);
  return first && last ? ` ${first.city ?? first.name} → ${last.city ?? last.name}` : '';
}
