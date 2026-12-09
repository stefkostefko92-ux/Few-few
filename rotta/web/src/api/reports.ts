import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { isIsoDate } from '@/lib/format';
import { api } from './client';

/** Отчет за км по курс (SPEC инв. 60): показанията, по таблото и по маршрута. */

export const KmRow = z.object({
  id: z.string(),
  date: z.string(),
  reference: z.string().nullable(),
  status: z.string(),
  plate: z.string().nullable(),
  driver: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }).nullable(),
  stops: z.object({ done: z.number(), failed: z.number(), total: z.number() }),
  odometerStartKm: z.number().nullable(),
  odometerEndKm: z.number().nullable(),
  drivenKm: z.number().nullable(),
  routeKm: z.number().nullable(),
  checklistIssues: z.number().nullable(),
});
export type KmRow = z.infer<typeof KmRow>;
const KmReport = z.object({ trips: z.array(KmRow), truncated: z.boolean() });
export type KmReport = z.infer<typeof KmReport>;

/** До 5000 курса: над тях сървърът реже и казва `truncated`. */
export const useKmReport = (from: string, to: string) =>
  useQuery({
    queryKey: ['reports', 'km', from, to],
    queryFn: () => api('GET', `/reports/km?from=${from}&to=${to}`, KmReport),
    // A reversed or half-typed period is said on the page, not asked of the server.
    enabled: isIsoDate(from) && isIsoDate(to) && from <= to,
  });

export interface KmTotal {
  key: string;
  label: string;
  trips: number;
  drivenKm: number;
  routeKm: number;
}

/** Сборът по шофьор или по превозно средство; курсовете без показания не добавят км по таблото. */
export function totals(rows: KmRow[], by: 'driver' | 'vehicle'): KmTotal[] {
  const out = new Map<string, KmTotal>();
  for (const r of rows) {
    const key = by === 'driver' ? (r.driver?.id ?? '—') : (r.plate ?? '—');
    const label =
      by === 'driver'
        ? r.driver
          ? `${r.driver.firstName} ${r.driver.lastName}`
          : '—'
        : (r.plate ?? '—');
    const t = out.get(key) ?? { key, label, trips: 0, drivenKm: 0, routeKm: 0 };
    t.trips += 1;
    t.drivenKm += r.drivenKm ?? 0;
    t.routeKm += r.routeKm ?? 0;
    out.set(key, t);
  }
  return [...out.values()].sort(
    (a, b) => b.drivenKm - a.drivenKm || a.label.localeCompare(b.label),
  );
}
