import type { StopInput } from '@/api/queries';
import type { Stop } from '@/api/schemas';
import { centsToInput, hhmmOf, localInstant, parseEuroToCents } from '@/lib/format';

/** Формата на една спирка в редактора: всичко е текст, докато не се запази. */
export interface StopDraft {
  key: string;
  id?: string;
  locked: boolean;
  kind: 'PICKUP' | 'DELIVERY';
  customerId: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  province: string;
  requiredAt: string;
  windowFrom: string;
  windowTo: string;
  goods: string;
  packages: string;
  cod: string;
  notes: string;
}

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
    requiredAt: '',
    windowFrom: '',
    windowTo: '',
    goods: '',
    packages: '',
    cod: '',
    notes: '',
  };
}

export function draftOf(s: Stop): StopDraft {
  return {
    key: newKey(),
    id: s.id,
    locked: s.status !== 'PENDING',
    kind: s.kind,
    customerId: s.customerId ?? '',
    name: s.name,
    address: s.address,
    city: s.city ?? '',
    postalCode: s.postalCode ?? '',
    province: s.province ?? '',
    requiredAt: hhmmOf(s.requiredAt),
    windowFrom: hhmmOf(s.windowFrom),
    windowTo: hhmmOf(s.windowTo),
    goods: s.goodsDescription ?? '',
    packages: s.packageCount === null ? '' : String(s.packageCount),
    cod: centsToInput(s.expectedCents),
    notes: s.notes ?? '',
  };
}

export type DraftErrors = Partial<Record<'name' | 'address' | 'cod' | 'packages' | 'window', true>>;

const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/** Проверката преди запис; сървърът проверява пак (zod на всеки вход). */
export function validate(d: StopDraft): DraftErrors {
  const e: DraftErrors = {};
  if (!d.name.trim()) e.name = true;
  if (!d.address.trim()) e.address = true;
  if (d.cod.trim() && parseEuroToCents(d.cod) === null) e.cod = true;
  if (d.packages.trim() && !/^\d{1,6}$/.test(d.packages.trim())) e.packages = true;
  if (d.windowFrom && d.windowTo && d.windowFrom > d.windowTo) e.window = true;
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
    province: orNull(d.province)?.toUpperCase() ?? null,
    requiredAt: d.requiredAt ? localInstant(date, d.requiredAt) : null,
    windowFrom: d.windowFrom ? localInstant(date, d.windowFrom) : null,
    windowTo: d.windowTo ? localInstant(date, d.windowTo) : null,
    goodsDescription: orNull(d.goods),
    packageCount: d.packages.trim() ? Number(d.packages.trim()) : null,
    expectedCents: d.cod.trim() ? parseEuroToCents(d.cod) : null,
    notes: orNull(d.notes),
  };
}
