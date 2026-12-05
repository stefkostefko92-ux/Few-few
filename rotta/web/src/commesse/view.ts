import type { Commessa, CommessaState } from '@/api/commesse';

/** Малките изгледи на commessa-та, общи за списъка, редактора и курса (SPEC инв. 84). */

export const STATE_TONE: Record<CommessaState, 'live' | 'ok' | 'danger' | 'muted' | 'sky'> = {
  DA_PIANIFICARE: 'sky',
  PIANIFICATA: 'muted',
  IN_CORSO: 'live',
  CHIUSA: 'ok',
  ANNULLATA: 'danger',
};

type RouteStop = Pick<Commessa['stops'][number], 'kind' | 'city' | 'name'>;

/** „Sassuolo → Milano“: първото вземане и последната доставка (градът, иначе името). */
export function routeOf(stops: readonly RouteStop[]): string {
  const from = stops.find((s) => s.kind === 'PICKUP') ?? stops[0];
  const to = [...stops].reverse().find((s) => s.kind === 'DELIVERY') ?? stops.at(-1);
  const label = (s: RouteStop | undefined) => (s ? (s.city ?? s.name) : '—');
  return from === to ? label(from) : `${label(from)} → ${label(to)}`;
}

/** Датата без час: сървърът праща полунощ UTC, показва се в UTC, за да не се мести денят. */
export const dateOf = (iso: string, tag: string): string =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(tag, { timeZone: 'UTC' });

/** Изборът за нов курс: най-ранното товарене първо, после по номер. */
export function tripLink(picked: readonly Commessa[]): string {
  const sorted = [...picked].sort(
    (a, b) => a.loadDate.localeCompare(b.loadDate) || a.year - b.year || a.number - b.number,
  );
  const ids = sorted.map((c) => c.id).join(',');
  return `/viaggi/nuovo?commesse=${ids}&d=${sorted[0]?.loadDate.slice(0, 10) ?? ''}`;
}

/**
 * Предложението за възложителя и цената на курса (SPEC инв. 84): клиентът — само ако е един за всички,
 * цената — сборът, само ако всички имат цена.
 */
export function prefillOf(list: readonly { customerId: string; priceCents: number | null }[]): {
  customerId: string | null;
  priceCents: number | null;
} {
  const customers = new Set(list.map((c) => c.customerId));
  const prices = list.map((c) => c.priceCents);
  return {
    customerId: customers.size === 1 ? [...customers][0]! : null,
    priceCents:
      list.length > 0 && prices.every((p) => p !== null)
        ? prices.reduce<number>((a, p) => a + (p ?? 0), 0)
        : null,
  };
}
