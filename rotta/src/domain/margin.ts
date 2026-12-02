/**
 * Разходите и маржът по курс (SPEC инв. 72). Чиста логика: цели евроцентове, без float; процентът е в
 * промили (726 = 72,6 %), на км — центове, закръглени половината нагоре.
 */
export const COST_KINDS = ['FUEL', 'TOLL', 'SUBCONTRACT', 'DRIVER', 'OTHER'] as const;
export type CostKind = (typeof COST_KINDS)[number];

export interface MarginTrip {
  id: string;
  date: string;
  reference: string | null;
  status: string;
  customer: { id: string; name: string } | null;
  priceCents: number | null;
  /** Изминатите км по таблото, иначе планираният маршрут; null — неизвестни. */
  km: number | null;
  costs: { kind: CostKind; amountCents: number }[];
}

export interface MarginRow {
  id: string;
  date: string;
  reference: string | null;
  customer: { id: string; name: string } | null;
  priceCents: number | null;
  km: number | null;
  costsCents: Record<CostKind, number>;
  totalCostCents: number;
  marginCents: number | null;
  marginPermille: number | null;
  revenuePerKmCents: number | null;
  costPerKmCents: number | null;
}

/** a / b, закръглено половината нагоре (b > 0), за цели числа със знак. */
function divRound(a: number, b: number): number {
  const sign = a < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(a) * 2 + b) / (2 * b));
}

export function marginReport(trips: MarginTrip[]) {
  const rows: MarginRow[] = trips
    .filter((t) => !(t.status === 'CANCELLED' && t.priceCents === null && !t.costs.length))
    .map((t) => {
      const costsCents = Object.fromEntries(COST_KINDS.map((k) => [k, 0])) as Record<
        CostKind,
        number
      >;
      for (const c of t.costs) costsCents[c.kind] += c.amountCents;
      const totalCostCents = t.costs.reduce((n, c) => n + c.amountCents, 0);
      const marginCents = t.priceCents === null ? null : t.priceCents - totalCostCents;
      const km = t.km !== null && t.km > 0 ? Math.round(t.km) : null;
      return {
        id: t.id,
        date: t.date,
        reference: t.reference,
        customer: t.customer,
        priceCents: t.priceCents,
        km: t.km,
        costsCents,
        totalCostCents,
        marginCents,
        marginPermille:
          marginCents !== null && t.priceCents ? divRound(marginCents * 1000, t.priceCents) : null,
        revenuePerKmCents: km && t.priceCents !== null ? divRound(t.priceCents, km) : null,
        costPerKmCents: km ? divRound(totalCostCents, km) : null,
      };
    });
  const revenueCents = rows.reduce((n, r) => n + (r.priceCents ?? 0), 0);
  const costCents = rows.reduce((n, r) => n + r.totalCostCents, 0);
  const groups = new Map<
    string,
    {
      customerId: string | null;
      name: string;
      trips: number;
      revenueCents: number;
      costCents: number;
    }
  >();
  for (const r of rows) {
    const key = r.customer?.id ?? '';
    const g = groups.get(key) ?? {
      customerId: r.customer?.id ?? null,
      name: r.customer?.name ?? '—',
      trips: 0,
      revenueCents: 0,
      costCents: 0,
    };
    g.trips += 1;
    g.revenueCents += r.priceCents ?? 0;
    g.costCents += r.totalCostCents;
    groups.set(key, g);
  }
  const byCustomer = [...groups.values()]
    .map((g) => ({ ...g, marginCents: g.revenueCents - g.costCents }))
    .sort((a, b) => b.marginCents - a.marginCents);
  return {
    rows,
    totals: {
      trips: rows.length,
      unpriced: rows.filter((r) => r.priceCents === null).length,
      revenueCents,
      costCents,
      marginCents: revenueCents - costCents,
    },
    byCustomer,
  };
}
export type MarginReport = ReturnType<typeof marginReport>;

const euro = (cents: number): string => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
};

/** Клетка за CSV: числата — с десетична запетая; текстът — в кавички, без да започва като формула. */
export function csvCell(v: string | number | null): string {
  if (v === null) return '';
  if (typeof v === 'number') return euro(v);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Промили → „72,6“ (знакът се пази и под 1 %). */
const permille = (p: number | null): string =>
  p === null ? '' : `${p < 0 ? '-' : ''}${Math.floor(Math.abs(p) / 10)},${Math.abs(p) % 10}`;

export function marginCsv(r: MarginReport): string {
  const head = [
    'Data',
    'Riferimento',
    'Cliente',
    'Ricavo',
    'Carburante',
    'Pedaggi',
    'Subvezione',
    'Autista',
    'Altro',
    'Costi',
    'Margine',
    'Margine %',
    'Km',
  ].join(';');
  const lines = r.rows.map((x) =>
    [
      x.date,
      csvCell(x.reference),
      csvCell(x.customer?.name ?? null),
      csvCell(x.priceCents),
      ...COST_KINDS.map((k) => csvCell(x.costsCents[k])),
      csvCell(x.totalCostCents),
      csvCell(x.marginCents),
      permille(x.marginPermille),
      x.km === null ? '' : String(x.km).replace('.', ','),
    ].join(';'),
  );
  return [head, ...lines].join('\r\n');
}
