/**
 * Caratteristiche и метрите от пода (SPEC инв. 86). Затворен списък, еднакъв за офиса, вноса и телефона; метрите
 * се пазят в десети (цяло число, без float).
 */

export const STOP_NEEDS = [
  'TAIL_LIFT',
  'PALLET_JACK',
  'CRANE',
  'FORKLIFT',
  'REFRIGERATED',
] as const;
export type StopNeed = (typeof STOP_NEEDS)[number];

/** 13,6 m — най-дългото полуремарке. */
export const MAX_LOADING_DM = 136;

/** Имената във файла: италиански, английски и често срещаните изписвания. */
const ALIASES: Record<string, StopNeed> = {
  sponda: 'TAIL_LIFT',
  sponda_idraulica: 'TAIL_LIFT',
  tail_lift: 'TAIL_LIFT',
  transpallet: 'PALLET_JACK',
  trespallet: 'PALLET_JACK',
  pallet_jack: 'PALLET_JACK',
  gru: 'CRANE',
  crane: 'CRANE',
  muletto: 'FORKLIFT',
  carrello_elevatore: 'FORKLIFT',
  forklift: 'FORKLIFT',
  frigo: 'REFRIGERATED',
  temperatura_controllata: 'REFRIGERATED',
  refrigerated: 'REFRIGERATED',
};

const key = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/** В реда на списъка, без повторения — един запис за едно и също нещо. */
export function normalizeNeeds(needs: readonly StopNeed[]): StopNeed[] {
  const set = new Set(needs);
  return STOP_NEEDS.filter((n) => set.has(n));
}

/** „sponda, trespallet“ (запетая или „;“) → стойностите; непознато име → null. */
export function parseNeeds(text: string): StopNeed[] | null {
  const out: StopNeed[] = [];
  for (const part of text.split(/[,;]/)) {
    if (!part.trim()) continue;
    const need = ALIASES[key(part)];
    if (!need) return null;
    out.push(need);
  }
  return normalizeNeeds(out);
}

/** „6“, „6,5“, „6.5“ → десети от метъра (1–136); иначе null. */
export function loadingDmOf(text: string): number | null {
  const m = /^(\d{1,2})(?:[.,](\d))?$/.exec(text.trim());
  if (!m) return null;
  const dm = Number(m[1]) * 10 + Number(m[2] ?? '0');
  return dm >= 1 && dm <= MAX_LOADING_DM ? dm : null;
}
