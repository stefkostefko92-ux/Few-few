import { palletLine, type PalletTerms, type PalletType } from '../domain/pallets.js';

/**
 * Товарителницата за една доставка (SPEC инв. 70): данните по CMR чл. 6, ал. 1 (и ал. 2, буква c — наложен
 * платеж), сглобени от курса. Каквото липсва, се казва в `missing` — на хартия се попълва на ръка.
 * Форма: CMR, ако държавата на натоварване и на доставка са различни; иначе национална lettera di vettura
 * (чл. 1684 c.c.). Чиста функция — без база и без часовник.
 */

export interface CarrierData {
  name: string;
  legalName: string | null;
  vatNumber: string | null;
  taxCode: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  country: string;
  alboNumber: string | null;
}

export interface StopData {
  id: string;
  seq: number;
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
  name: string;
  address: string;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  country: string;
  consignorName: string | null;
  consignorAddress: string | null;
  consigneeName: string | null;
  goodsDescription: string | null;
  packaging: string | null;
  marks: string | null;
  dangerousGoods: string | null;
  /** Палетите за размяна (SPEC инв. 100). */
  palletType: PalletType | null;
  palletTypeName: string | null;
  palletCount: number | null;
  palletTerms: PalletTerms | null;
  packageCount: number | null;
  grossWeightGrams: number | null;
  expectedCents: number | null;
  requiredAt: Date | null;
  completedAt: Date | null;
  parcels: { barcode: string }[];
}

export interface TripData {
  id: string;
  reference: string | null;
  date: Date;
  vehicle: { plate: string } | null;
  trailer: { plate: string } | null;
  stops: StopData[];
}

export type ConsignmentForm = 'CMR' | 'LV';
export interface Party {
  name: string | null;
  address: string | null;
}

export const MISSING_FIELDS = [
  'sender.name',
  'sender.address',
  'carrier.address',
  'takingOver.place',
  'goods.description',
  'goods.packages',
  'goods.weight',
] as const;
export type MissingField = (typeof MISSING_FIELDS)[number];

export interface Consignment {
  stopId: string;
  pickupStopId: string | null;
  form: ConsignmentForm;
  reference: string;
  madeOut: { date: string; place: string | null };
  sender: Party;
  carrier: Party & { vatNumber: string | null; taxCode: string | null; alboNumber: string | null };
  consignee: Party;
  takingOver: { place: string | null; country: string | null; date: string };
  delivery: {
    place: string;
    country: string;
    plannedAt: string | null;
    deliveredAt: string | null;
  };
  goods: {
    description: string | null;
    packaging: string | null;
    dangerousGoods: string | null;
    /** „12 EPAL (interscambio)“ — от доставката, иначе от натоварването (инв. 100). */
    pallets: string | null;
    packages: number | null;
    marks: string | null;
    grossWeightKg: number | null;
  };
  /** Наложен платеж в евроцентове (CMR чл. 6, ал. 2, буква c). */
  cashOnDelivery: number | null;
  vehicle: string | null;
  trailer: string | null;
  missing: MissingField[];
}

type Place = Pick<StopData, 'address' | 'postalCode' | 'city' | 'province' | 'country'>;

/** „Via Roma 1, 41121 Modena (MO), IT“ — празните части отпадат. */
export function formatAddress(p: Place): string {
  const town = [p.postalCode, p.city, p.province ? `(${p.province})` : null]
    .filter(Boolean)
    .join(' ');
  return [p.address, town, p.country].filter(Boolean).join(', ');
}

const day = (d: Date): string => d.toISOString().slice(0, 10);

export function buildConsignment(
  trip: TripData,
  carrier: CarrierData,
  stopId: string,
): Consignment | null {
  const stop = trip.stops.find((s) => s.id === stopId);
  if (!stop || stop.kind !== 'DELIVERY') return null;
  // Натоварването е последното вземане преди тази доставка в същия курс.
  const pickup =
    trip.stops
      .filter((s) => s.kind === 'PICKUP' && s.seq < stop.seq)
      .sort((a, b) => b.seq - a.seq)[0] ?? null;

  const sender: Party = {
    name: stop.consignorName ?? pickup?.consignorName ?? pickup?.name ?? null,
    address:
      stop.consignorAddress ?? pickup?.consignorAddress ?? (pickup ? formatAddress(pickup) : null),
  };
  const carrierAddress =
    carrier.address && carrier.city
      ? formatAddress({
          address: carrier.address,
          postalCode: carrier.postalCode,
          city: carrier.city,
          province: carrier.province,
          country: carrier.country,
        })
      : null;
  const takingOver = {
    place: pickup ? formatAddress(pickup) : null,
    country: pickup?.country ?? null,
    date: day(pickup?.completedAt ?? trip.date),
  };
  const marks =
    stop.marks ?? (stop.parcels.length ? stop.parcels.map((p) => p.barcode).join(', ') : null);
  const goods = {
    description: stop.goodsDescription,
    packaging: stop.packaging,
    dangerousGoods: stop.dangerousGoods,
    pallets: palletLine(stop) ?? (pickup ? palletLine(pickup) : null),
    packages: stop.packageCount,
    marks,
    grossWeightKg: stop.grossWeightGrams === null ? null : Math.round(stop.grossWeightGrams) / 1000,
  };

  const missing: MissingField[] = [];
  if (!sender.name) missing.push('sender.name');
  if (!sender.address) missing.push('sender.address');
  if (!carrierAddress) missing.push('carrier.address');
  if (!takingOver.place) missing.push('takingOver.place');
  if (!goods.description) missing.push('goods.description');
  if (goods.packages === null) missing.push('goods.packages');
  if (goods.grossWeightKg === null) missing.push('goods.weight');

  const ref = trip.reference ?? `${day(trip.date)}-${trip.id.slice(0, 8)}`;
  return {
    stopId: stop.id,
    pickupStopId: pickup?.id ?? null,
    form: takingOver.country && takingOver.country !== stop.country ? 'CMR' : 'LV',
    reference: `${ref}/${stop.seq}`,
    madeOut: { date: day(trip.date), place: pickup?.city ?? carrier.city ?? null },
    sender,
    carrier: {
      name: carrier.legalName ?? carrier.name,
      address: carrierAddress,
      vatNumber: carrier.vatNumber,
      taxCode: carrier.taxCode,
      alboNumber: carrier.alboNumber,
    },
    consignee: { name: stop.consigneeName ?? stop.name, address: formatAddress(stop) },
    takingOver,
    delivery: {
      place: formatAddress(stop),
      country: stop.country,
      plannedAt: stop.requiredAt?.toISOString() ?? null,
      deliveredAt: stop.completedAt?.toISOString() ?? null,
    },
    goods,
    cashOnDelivery: stop.expectedCents,
    vehicle: trip.vehicle?.plate ?? null,
    trailer: trip.trailer?.plate ?? null,
    missing,
  };
}
