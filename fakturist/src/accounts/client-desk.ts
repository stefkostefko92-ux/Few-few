import type { MandateStatus, VerificationStatus } from '@prisma/client';
import { PAGE_SIZE, pageOf, type Cursor, type Page } from '../http/pagination.js';

/**
 * Работният панел на кантората (началната страница): какво чака всяка фирма-клиент. Смята се само от
 * пълномощното, проверката и собственика, които началната страница и без това чете.
 */
export const DESK_GROUPS = ['todo', 'wait', 'ready', 'off'] as const;
export type DeskGroup = (typeof DESK_GROUPS)[number];
export type DeskStep =
  | 'upload'
  | 'invite'
  | 'awaitOwner'
  | 'awaitInvite'
  | 'awaitReview'
  | 'awaitDocs'
  | 'inReview'
  | 'ready'
  | 'off';

export type DeskFacts = {
  status: MandateStatus;
  /** Кантората е добавила фирмата и този човек е неин собственик/администратор. */
  manages: boolean;
  hasOwner: boolean;
  invited: boolean;
  terminated: boolean;
  /** Проверката на фирмата, когато пречи на издаването; иначе null. */
  verification: VerificationStatus | null;
};

export function deskStep(f: DeskFacts): { step: DeskStep; group: DeskGroup } {
  const at = (step: DeskStep, group: DeskGroup) => ({ step, group });
  if (f.status === 'REVOKED' || f.terminated || f.verification === 'REJECTED') {
    return at('off', 'off');
  }
  if (f.manages && f.verification === 'REQUIRED') return at('upload', 'todo');
  if (f.manages && !f.hasOwner && !f.invited) return at('invite', 'todo');
  if (f.status === 'PENDING') {
    if (f.hasOwner) return at('awaitOwner', 'wait');
    return at(f.invited ? 'awaitInvite' : 'awaitReview', 'wait');
  }
  // Документите още не са подадени, а подаването не е на кантората.
  if (f.verification === 'REQUIRED') return at('awaitDocs', 'wait');
  if (f.verification) return at('inReview', 'wait');
  return at('ready', 'ready');
}

type DeskRow = { id: string; name: string; eik: string; group: DeskGroup };

/**
 * Редът: първо чакащите вас, после чакащите другиго, готовите и оттеглените; вътре — по име. Ключът влиза в
 * курсора, а той отказва управляващи знаци — разделителят е видим знак.
 */
const sortKey = (r: DeskRow) => `${DESK_GROUPS.indexOf(r.group)}:${r.name.toLowerCase()}`;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function deskPage<R extends DeskRow>(
  rows: readonly R[],
  options: { query: string; group: DeskGroup | null; cursor: Cursor | null; size?: number },
): Page<R> & { counts: Record<DeskGroup, number>; matched: number } {
  const needle = options.query.trim().toLowerCase();
  const found = needle
    ? rows.filter((r) => r.name.toLowerCase().includes(needle) || r.eik.includes(needle))
    : rows;
  const counts: Record<DeskGroup, number> = { todo: 0, wait: 0, ready: 0, off: 0 };
  for (const r of found) counts[r.group] += 1;
  const { group, cursor } = options;
  const shown = (group ? found.filter((r) => r.group === group) : [...found]).sort(
    (a, b) => compare(sortKey(a), sortKey(b)) || compare(a.id, b.id),
  );
  const after = cursor
    ? shown.filter((r) => (compare(sortKey(r), cursor.key) || compare(r.id, cursor.id)) > 0)
    : shown;
  return { ...pageOf(after, options.size ?? PAGE_SIZE, sortKey), counts, matched: shown.length };
}
