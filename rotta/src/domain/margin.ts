import { centsText } from './money.js';

/**
 * Разходите и маржът по курс (SPEC инв. 72) и по камион със сервиза (инв. 94) и внесените карти за гориво и пътни
 * такси (инв. 103). Чиста логика: цели евроцентове, без float; процентът е в промили (726 = 72,6 %), на км —
 * центове, закръглени половината нагоре.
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
  /** Камионът на курса; null — без камион (отделен ред в маржа по камион). */
  vehicle: { id: string; plate: string } | null;
}

/** Разходът за сервиз в периода (инв. 94), по запис. */
export interface MaintenanceCost {
  subject: 'VEHICLE' | 'TRAILER';
  id: string;
  plate: string;
  costCents: number;
}

/** Внесена транзакция от карта за гориво или пътна такса в периода (инв. 103). */
export interface ImportedCost {
  vehicleId: string;
  plate: string;
  kind: 'FUEL' | 'TOLL';
  netCents: number;
  /** Литрите дизел в милилитри (0 за друг продукт и за пътна такса). */
  dieselMl: number;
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

export function marginReport(
  trips: MarginTrip[],
  maintenance: MaintenanceCost[] = [],
  imported: ImportedCost[] = [],
) {
  const kept = trips.filter(
    (t) => !(t.status === 'CANCELLED' && t.priceCents === null && !t.costs.length),
  );
  const rows: MarginRow[] = kept.map((t) => {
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
    ...byVehicleOf(kept, rows, maintenance, imported),
  };
}
export type MarginReport = ReturnType<typeof marginReport>;

/**
 * Маржът по камион: курсовете му, разходите им, сервизът и внесените карти и пътни такси в периода; камион само
 * със сервиз или с внесени също е ред. Курсовете без камион са ред „—“. Ремаркетата — само разходът за сервиз.
 * Ръчен разход по курс и внесен от същия вид → `overlap` (възможно двойно броене); нищо не се маха.
 */
function byVehicleOf(
  kept: MarginTrip[],
  rows: MarginRow[],
  maintenance: MaintenanceCost[],
  imported: ImportedCost[],
) {
  interface Acc {
    vehicleId: string | null;
    plate: string;
    trips: number;
    revenueCents: number;
    tripCostCents: number;
    maintenanceCents: number;
    fuelCardCents: number;
    tollCents: number;
    dieselMl: number;
    km: number;
    manual: Set<CostKind>;
  }
  const vehicles = new Map<string, Acc>();
  const vehicle = (id: string | null, plate: string) => {
    const key = id ?? '';
    const v = vehicles.get(key) ?? {
      vehicleId: id,
      plate,
      trips: 0,
      revenueCents: 0,
      tripCostCents: 0,
      maintenanceCents: 0,
      fuelCardCents: 0,
      tollCents: 0,
      dieselMl: 0,
      km: 0,
      manual: new Set<CostKind>(),
    };
    vehicles.set(key, v);
    return v;
  };
  kept.forEach((t, i) => {
    const v = vehicle(t.vehicle?.id ?? null, t.vehicle?.plate ?? '—');
    v.trips += 1;
    v.revenueCents += t.priceCents ?? 0;
    v.tripCostCents += rows[i]!.totalCostCents;
    if (t.km !== null && t.km > 0) v.km += t.km;
    for (const c of t.costs) if (c.amountCents > 0) v.manual.add(c.kind);
  });
  for (const x of imported) {
    const v = vehicle(x.vehicleId, x.plate);
    if (x.kind === 'FUEL') v.fuelCardCents += x.netCents;
    else v.tollCents += x.netCents;
    v.dieselMl += x.dieselMl;
  }
  const trailers = new Map<
    string,
    { trailerId: string; plate: string; maintenanceCents: number }
  >();
  for (const m of maintenance) {
    if (m.subject === 'VEHICLE') {
      vehicle(m.id, m.plate).maintenanceCents += m.costCents;
    } else {
      const t = trailers.get(m.id) ?? { trailerId: m.id, plate: m.plate, maintenanceCents: 0 };
      t.maintenanceCents += m.costCents;
      trailers.set(m.id, t);
    }
  }
  const byPlate = (a: { plate: string }, b: { plate: string }) => a.plate.localeCompare(b.plate);
  return {
    byVehicle: [...vehicles.values()]
      .map(({ manual, ...v }) => {
        const km = Math.round(v.km);
        return {
          ...v,
          km,
          dieselMlPer100Km: km > 0 && v.dieselMl > 0 ? divRound(v.dieselMl * 100, km) : null,
          overlap: (['FUEL', 'TOLL'] as const).filter(
            (k) => manual.has(k) && (k === 'FUEL' ? v.fuelCardCents : v.tollCents) > 0,
          ),
          marginCents:
            v.revenueCents - v.tripCostCents - v.maintenanceCents - v.fuelCardCents - v.tollCents,
        };
      })
      .sort((a, b) => b.marginCents - a.marginCents || byPlate(a, b)),
    trailers: [...trailers.values()].sort(
      (a, b) => b.maintenanceCents - a.maintenanceCents || byPlate(a, b),
    ),
  };
}

/** Клетка за CSV: числата — с десетична запетая; текстът — в кавички, без да започва като формула. */
export function csvCell(v: string | number | null): string {
  if (v === null) return '';
  if (typeof v === 'number') return centsText(v, ',');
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
