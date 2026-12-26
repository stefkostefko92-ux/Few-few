/**
 * ADR (SPEC инв. 101) — само ориентировъчни предупреждения за превозвача (1.4.2.2.1), никога блокиращи. Rotta не
 * класифицира, не смята количества и не проверява облекченията (напр. 1.1.3.6). Датите — YYYY-MM-DD.
 */

export const ADR_WARNINGS = ['ADR_DRIVER_CERT', 'ADR_VEHICLE_CERT', 'ADR_CHECKS'] as const;
export type AdrWarning = (typeof ADR_WARNINGS)[number];

/** Курсът е ADR, когато спирка с товар има попълнени опасни товари (данните са от изпращача, 5.4.1). */
export function isAdrTrip(
  stops: readonly { kind: string; dangerousGoods: string | null }[],
): boolean {
  return stops.some((s) => s.kind !== 'RETURN' && (s.dangerousGoods ?? '').trim().length > 0);
}

export interface AdrInput {
  /** Датата на курса. */
  date: string;
  hasDriver: boolean;
  /** Сроковете ADR_AUTISTA на шофьора (свидетелството по 8.2). */
  driverCertDueOn: readonly string[];
  /** Сроковете ADR_VEICOLO на камиона и ремаркето (свидетелството за одобрение по 9.1.3). */
  vehicleCertDueOn: readonly string[];
  check: { document: boolean; instructions: boolean; equipment: boolean } | null;
}

export function adrWarnings(input: AdrInput): AdrWarning[] {
  const out: AdrWarning[] = [];
  const latest = input.driverCertDueOn.reduce<string | null>(
    (best, d) => (best === null || d > best ? d : best),
    null,
  );
  if (input.hasDriver && (latest === null || latest < input.date)) out.push('ADR_DRIVER_CERT');
  if (input.vehicleCertDueOn.some((d) => d < input.date)) out.push('ADR_VEHICLE_CERT');
  const c = input.check;
  if (!c || !c.document || !c.instructions || !c.equipment) out.push('ADR_CHECKS');
  return out;
}
