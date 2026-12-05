import type { Interval, PunchKind } from './types.js';

/** Отметките на смяната (SPEC инв. 91): START → (BREAK_START → BREAK_END)* → END. */

type State = 'NONE' | 'WORK' | 'BREAK';

const NEXT: Record<State, Partial<Record<PunchKind, State>>> = {
  NONE: { START: 'WORK' },
  WORK: { BREAK_START: 'BREAK', END: 'NONE' },
  BREAK: { BREAK_END: 'WORK' },
};

const stateAfter = (last: PunchKind | null): State =>
  last === null || last === 'END' ? 'NONE' : last === 'BREAK_START' ? 'BREAK' : 'WORK';

/** Кои отметки могат да дойдат след последната. */
export const nextAllowed = (last: PunchKind | null): PunchKind[] =>
  Object.keys(NEXT[stateAfter(last)]) as PunchKind[];

/** Редът е верен (незатворена смяна в края е позволена); `after` — последната отметка преди тези. */
export function validSequence(
  kinds: readonly PunchKind[],
  after: PunchKind | null = null,
): boolean {
  let s: State = stateAfter(after);
  for (const k of kinds) {
    const n: State | undefined = NEXT[s][k];
    if (!n) return false;
    s = n;
  }
  return true;
}

interface PunchIntervals {
  work: Interval[];
  breaks: Interval[];
  /** Началото на незатворения отрязък (работа или пауза), ако смяната не е затворена. */
  openFrom: Date | null;
  /** START на незатворената смяна — от него се мери таванът и в неговия ден е `OPEN_SHIFT`. */
  shiftStart: Date | null;
}

/**
 * Работа и паузи от отметките (подредени по време). Отметка, която не пасва на реда, се прескача — офисът и
 * телефонът записват само верен ред. Всичко свършва в `until`: отметките след него не се четат, а
 * незатвореният отрязък се затваря там.
 */
export function punchIntervals(
  punches: ReadonlyArray<{ kind: PunchKind; at: Date }>,
  until: Date,
): PunchIntervals & { open: boolean } {
  const work: Interval[] = [];
  const breaks: Interval[] = [];
  let s: State = 'NONE';
  let from: Date | null = null;
  let shiftStart: Date | null = null;
  for (const p of punches) {
    if (p.at > until) break;
    const n: State | undefined = NEXT[s][p.kind];
    if (!n) continue;
    if (from && p.at > from) (s === 'WORK' ? work : breaks).push({ start: from, end: p.at });
    if (p.kind === 'START') shiftStart = p.at;
    s = n;
    from = n === 'NONE' ? null : p.at;
  }
  if (from && s !== 'NONE' && until > from)
    (s === 'WORK' ? work : breaks).push({ start: from, end: until });
  const open = s !== 'NONE';
  return {
    work,
    breaks,
    openFrom: open ? from : null,
    shiftStart: open ? shiftStart : null,
    open,
  };
}
