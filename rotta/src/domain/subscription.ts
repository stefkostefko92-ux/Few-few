/**
 * Абонаментът на фирмата (SPEC инв. 65). Без двете дати — без срок (фирми от CLI и демото). Иначе фирмата е
 * активна до по-късната от пробата и платеното; след това е само за четене.
 */

export type SubscriptionKind = 'unlimited' | 'trial' | 'active' | 'expired';

export interface SubscriptionDates {
  trialUntil: Date | null;
  paidUntil: Date | null;
}

export interface Subscription {
  kind: SubscriptionKind;
  until: Date | null;
}

export function subscriptionOf(c: SubscriptionDates, now: Date): Subscription {
  if (!c.trialUntil && !c.paidUntil) return { kind: 'unlimited', until: null };
  const paid = c.paidUntil && c.paidUntil > now ? c.paidUntil : null;
  const trial = c.trialUntil && c.trialUntil > now ? c.trialUntil : null;
  if (paid) return { kind: 'active', until: paid };
  if (trial) return { kind: 'trial', until: trial };
  const last = [c.trialUntil, c.paidUntil]
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0]!;
  return { kind: 'expired', until: last };
}

/** Новият край при удължаване: от по-късното от сега и досегашния край. */
export function extendedUntil(c: SubscriptionDates, days: number, now: Date): Date {
  const current = [c.trialUntil, c.paidUntil, now]
    .filter((d): d is Date => d !== null)
    .reduce((a, b) => (a > b ? a : b));
  return new Date(current.getTime() + days * 86_400_000);
}
