import type { StopInput } from '@/api/trip-save';
import type { CargoKind, Stop, StopKind, StopStatus } from '@/api/schemas';
import {
  centsToInput,
  dmToMetersInput,
  gramsToKgInput,
  hhmmOf,
  localInstant,
  parseEuroToCents,
  parseKgToGrams,
  parseMetersToDm,
  orNull,
} from '@/lib/format';
import { needsOf, type StopNeed } from './needs';
import {
  emptyPallets,
  palletDraftOf,
  palletInput,
  palletsInvalid,
  type PalletDraft,
} from './pallets';

/** Формата на една спирка в редактора: всичко е текст, докато не се запази. */
export interface StopDraft {
  key: string;
  id?: string;
  locked: boolean;
  kind: CargoKind;
  customerId: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  province: string;
  /** Две букви, „IT“ по подразбиране. */
  country: string;
  requiredAt: string;
  windowFrom: string;
  windowTo: string;
  goods: string;
  packages: string;
  cod: string;
  notes: string;
  /** Товарителницата (SPEC инв. 70). */
  consignorName: string;
  consignorAddress: string;
  consigneeName: string;
  packaging: string;
  marks: string;
  weightKg: string;
  dangerousGoods: string;
  /** Изискванията на мястото и метрите от пода като текст „6,5“ (SPEC инв. 86). */
  needs: StopNeed[];
  loadingM: string;
  /** Палетите за размяна (SPEC инв. 100). */
  pallets: PalletDraft;
  /** „7/2026“ — спирката е дошла от commessa и се маха само с нея (SPEC инв. 84). */
  commessa?: string;
  /** Записаните координати и адресът, към който са (`placeKey`); само за цената от тарифата (SPEC инв. 98). */
  geo?: { lat: number; lng: number; at: string };
  /** Записаните стойности: непипнато поле се връща както е дошло и версията не мърда (SPEC инв. 86). */
  saved?: Pick<PlanStop, 'province' | 'requiredAt' | 'windowFrom' | 'windowTo'>;
}

/** Полетата за планиране, общи за спирката на курса и шаблона на commessa-та. */
export type PlanStop = Pick<
  Stop,
  | 'customerId'
  | 'name'
  | 'address'
  | 'city'
  | 'postalCode'
  | 'province'
  | 'country'
  | 'requiredAt'
  | 'windowFrom'
  | 'windowTo'
  | 'goodsDescription'
  | 'packageCount'
  | 'expectedCents'
  | 'notes'
  | 'consignorName'
  | 'consignorAddress'
  | 'consigneeName'
  | 'packaging'
  | 'marks'
  | 'grossWeightGrams'
  | 'dangerousGoods'
  | 'needs'
  | 'loadingDm'
  | 'palletType'
  | 'palletTypeName'
  | 'palletCount'
  | 'palletQuality'
  | 'palletTerms'
> & {
  /** Само спирка с товар: „Rientro in sede“ не влиза в редактора (SPEC инв. 89, `isCargo`). */
  kind: CargoKind;
  id?: string;
  status?: StopStatus;
  commessa?: { number: number; year: number } | null;
};

/** Спирка с товар — без „Rientro in sede“, която редакторът показва отделно (SPEC инв. 89). */
export const isCargo = <T extends { kind: StopKind }>(s: T): s is T & { kind: CargoKind } =>
  s.kind !== 'RETURN';

export const commessaCode = (c: { number: number; year: number }): string =>
  `${c.number}/${c.year}`;

let seq = 0;
export const newKey = (): string => `s${++seq}`;

export function emptyStop(kind: StopDraft['kind'] = 'DELIVERY'): StopDraft {
  return {
    key: newKey(),
    locked: false,
    kind,
    customerId: '',
    name: '',
    address: '',
    city: '',
    postalCode: '',
    province: '',
    country: 'IT',
    requiredAt: '',
    windowFrom: '',
    windowTo: '',
    goods: '',
    packages: '',
    cod: '',
    notes: '',
    consignorName: '',
    consignorAddress: '',
    consigneeName: '',
    packaging: '',
    marks: '',
    weightKg: '',
    dangerousGoods: '',
    needs: [],
    loadingM: '',
    pallets: emptyPallets(),
  };
}

export function draftOf(s: PlanStop): StopDraft {
  return {
    key: newKey(),
    id: s.id,
    locked: s.status !== undefined && s.status !== 'PENDING',
    kind: s.kind,
    customerId: s.customerId ?? '',
    name: s.name,
    address: s.address,
    city: s.city ?? '',
    postalCode: s.postalCode ?? '',
    province: s.province ?? '',
    country: s.country || 'IT',
    requiredAt: hhmmOf(s.requiredAt),
    windowFrom: hhmmOf(s.windowFrom),
    windowTo: hhmmOf(s.windowTo),
    goods: s.goodsDescription ?? '',
    packages: s.packageCount === null ? '' : String(s.packageCount),
    cod: centsToInput(s.expectedCents),
    notes: s.notes ?? '',
    consignorName: s.consignorName ?? '',
    consignorAddress: s.consignorAddress ?? '',
    consigneeName: s.consigneeName ?? '',
    packaging: s.packaging ?? '',
    marks: s.marks ?? '',
    weightKg: gramsToKgInput(s.grossWeightGrams ?? null),
    dangerousGoods: s.dangerousGoods ?? '',
    needs: needsOf(s.needs ?? []),
    loadingM: dmToMetersInput(s.loadingDm ?? null),
    pallets: palletDraftOf(s),
    ...(s.commessa ? { commessa: commessaCode(s.commessa) } : {}),
    saved: {
      province: s.province,
      requiredAt: s.requiredAt,
      windowFrom: s.windowFrom,
      windowTo: s.windowTo,
    },
  };
}

/**
 * Спирките след промяна на commesse в курса: местните чернови остават (с поправките им), изтритите на сървъра
 * излизат, новите от сървъра влизат накрая — там ги слага и сървърът.
 */
export function mergeStops(local: readonly StopDraft[], server: readonly Stop[]): StopDraft[] {
  const ids = new Set(server.map((s) => s.id));
  const kept = local.filter((d) => !d.id || ids.has(d.id));
  const known = new Set(kept.map((d) => d.id));
  const added = server.filter(isCargo).filter((s) => !known.has(s.id));
  return [...kept, ...added.map(draftOf)];
}

export type DraftErrors = Partial<
  Record<
    | 'name'
    | 'address'
    | 'country'
    | 'cod'
    | 'packages'
    | 'window'
    | 'weight'
    | 'loading'
    | 'pallets',
    true
  >
>;

/** Провинцията с главни букви; записаната остава, ако е същата без значение от регистъра. */
function provinceOf(input: string, saved: string | null | undefined): string | null {
  const v = orNull(input)?.toUpperCase() ?? null;
  return v !== null && saved?.toUpperCase() === v ? saved : v;
}

/** Часът на датата на курса; записаният миг остава (със секундите), ако е същата минута. */
function instantOf(date: string, hhmm: string, saved: string | null | undefined): string | null {
  const v = hhmm ? localInstant(date, hhmm) : null;
  const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000);
  return v !== null && saved && minute(saved) === minute(v) ? saved : v;
}

/** Проверката преди запис; сървърът проверява пак (zod на всеки вход). */
export function validate(d: StopDraft): DraftErrors {
  const e: DraftErrors = {};
  if (!d.name.trim()) e.name = true;
  if (!d.address.trim()) e.address = true;
  if (!/^[A-Za-z]{2}$/.test(d.country.trim())) e.country = true;
  if (d.cod.trim() && parseEuroToCents(d.cod) === null) e.cod = true;
  // The server takes up to 100 000 packages (`trip-schema.ts`).
  if (
    d.packages.trim() &&
    !(/^\d{1,6}$/.test(d.packages.trim()) && Number(d.packages) <= 100_000)
  ) {
    e.packages = true;
  }
  if (d.windowFrom && d.windowTo && d.windowFrom > d.windowTo) e.window = true;
  if (d.weightKg.trim() && parseKgToGrams(d.weightKg) === null) e.weight = true;
  if (d.loadingM.trim() && parseMetersToDm(d.loadingM) === null) e.loading = true;
  if (palletsInvalid(d.pallets)) e.pallets = true;
  return e;
}

export function toInput(d: StopDraft, date: string, seq: number): StopInput {
  return {
    ...(d.id ? { id: d.id } : {}),
    seq,
    kind: d.kind,
    customerId: d.customerId || null,
    name: d.name.trim(),
    address: d.address.trim(),
    city: orNull(d.city),
    postalCode: orNull(d.postalCode),
    country: /^[A-Za-z]{2}$/.test(d.country.trim()) ? d.country.trim().toUpperCase() : 'IT',
    province: provinceOf(d.province, d.saved?.province),
    requiredAt: instantOf(date, d.requiredAt, d.saved?.requiredAt),
    windowFrom: instantOf(date, d.windowFrom, d.saved?.windowFrom),
    windowTo: instantOf(date, d.windowTo, d.saved?.windowTo),
    goodsDescription: orNull(d.goods),
    packageCount: d.packages.trim() ? Number(d.packages.trim()) : null,
    expectedCents: d.cod.trim() ? parseEuroToCents(d.cod) : null,
    notes: orNull(d.notes),
    consignorName: orNull(d.consignorName),
    consignorAddress: orNull(d.consignorAddress),
    consigneeName: orNull(d.consigneeName),
    packaging: orNull(d.packaging),
    marks: orNull(d.marks),
    grossWeightGrams: d.weightKg.trim() ? parseKgToGrams(d.weightKg) : null,
    dangerousGoods: orNull(d.dangerousGoods),
    needs: needsOf(d.needs),
    loadingDm: d.loadingM.trim() ? parseMetersToDm(d.loadingM) : null,
    ...palletInput(d.pallets),
  };
}

/**
 * Черновата в реда от „Applica l’ordine“ (SPEC инв. 99): същите обекти с поправките им; спирка, която редът не
 * назовава, остава накрая в реда, в който е била.
 */
export function reorderStops(all: readonly StopDraft[], order: readonly string[]): StopDraft[] {
  const byId = new Map(all.flatMap((s) => (s.id ? [[s.id, s] as const] : [])));
  const placed = order.flatMap((id) => byId.get(id) ?? []);
  const named = new Set(placed);
  return [...placed, ...all.filter((s) => !named.has(s))];
}
