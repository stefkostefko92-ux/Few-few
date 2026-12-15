/** Лентата на курса в плана по часове (SPEC инв. 85): от началото до сметнатия край, отрязана в 24:00. */

export const DAY_MIN = 24 * 60;

export interface Block {
  start: number;
  end: number;
  /** Курсът продължава след полунощ. */
  clipped: boolean;
}

export function blockOf(t: { startMinute?: number | null; durationS?: number }): Block | null {
  if (t.startMinute === null || t.startMinute === undefined) return null;
  const end = t.startMinute + Math.ceil((t.durationS ?? 3600) / 60);
  return { start: t.startMinute, end: Math.min(end, DAY_MIN), clipped: end > DAY_MIN };
}

/** Застъпените ленти отиват една под друга: всяка в първия ред, който вече е свободен. */
export function lanesOf(items: readonly { id: string; block: Block }[]): {
  lane: Map<string, number>;
  count: number;
} {
  const ends: number[] = [];
  const lane = new Map<string, number>();
  const sorted = [...items].sort((a, b) => a.block.start - b.block.start);
  for (const { id, block } of sorted) {
    let i = ends.findIndex((end) => end <= block.start);
    if (i < 0) i = ends.push(0) - 1;
    ends[i] = block.end;
    lane.set(id, i);
  }
  return { lane, count: ends.length };
}
