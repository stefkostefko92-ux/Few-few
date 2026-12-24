/** Изискванията на мястото — същият затворен списък като на сървъра (SPEC инв. 86). */
export const STOP_NEEDS = [
  'TAIL_LIFT',
  'PALLET_JACK',
  'CRANE',
  'FORKLIFT',
  'REFRIGERATED',
] as const;
export type StopNeed = (typeof STOP_NEEDS)[number];

export const isStopNeed = (v: unknown): v is StopNeed =>
  typeof v === 'string' && (STOP_NEEDS as readonly string[]).includes(v);

/** Само познатите, в реда на списъка и без повторения — както ги пази сървърът. */
export const needsOf = (values: readonly unknown[]): StopNeed[] =>
  STOP_NEEDS.filter((n) => values.includes(n));
