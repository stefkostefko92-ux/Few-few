import { AdrBlock, PalletStopFields } from './cargo-schemas';
import { z } from 'zod';

/** Курсът, спирките и таблото „Oggi“ — отделени от schemas.ts заради размера (под 300 реда). */

const id = z.string();
const when = z.string().nullable();

const Person = z.object({ id, firstName: z.string(), lastName: z.string() });
const Plate = z.object({ id, plate: z.string() });
export const TripStatus = z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export type TripStatus = z.infer<typeof TripStatus>;
export const StopStatus = z.enum(['PENDING', 'DONE', 'FAILED']);
export type StopStatus = z.infer<typeof StopStatus>;
/** „RETURN“ е връщането в базата (SPEC инв. 89): слага го само сървърът, винаги последна. */
export const StopKind = z.enum(['PICKUP', 'DELIVERY', 'RETURN']);
export type StopKind = z.infer<typeof StopKind>;
/** Видът, който офисът пише в спирка и commessa. */
export const CargoKind = z.enum(['PICKUP', 'DELIVERY']);
export type CargoKind = z.infer<typeof CargoKind>;

export const BoardStop = z.object({
  id,
  seq: z.number(),
  kind: StopKind,
  name: z.string(),
  city: z.string().nullable(),
  province: z.string().nullable(),
  status: StopStatus,
  windowFrom: when,
  windowTo: when,
  requiredAt: when,
  completedAt: when,
  outcomeCode: z.string().nullable(),
  expectedCents: z.number().nullable(),
  collectedCents: z.number().nullable(),
  parcels: z.object({ total: z.number(), scanned: z.number() }),
  proofs: z.number(),
  /** Сигналът „закъснение“ от шофьора (SPEC инв. 57), само на чакаща спирка. */
  delay: z
    .object({ reason: z.string(), note: z.string().nullable(), at: z.string(), etaAt: z.string() })
    .nullable(),
  /** ETA от позициите, закръглено до 15 мин (SPEC инв. 107); липсва при стар сървър. */
  eta: z.string().nullable().optional(),
  /** Пристигането в зоната — само за ролите, които виждат позициите (инв. 107). */
  nearAt: z.string().nullable().optional(),
});
export type BoardStop = z.infer<typeof BoardStop>;
export const BoardTrip = z.object({
  id,
  reference: z.string().nullable(),
  status: TripStatus,
  notes: z.string().nullable(),
  driver: Person.nullable(),
  vehicle: Plate.nullable(),
  trailer: Plate.nullable(),
  stops: z.array(BoardStop),
  session: z.object({ startedAt: when, onBreak: z.boolean() }).nullable(),
  /** Чеклистът преди тръгване (SPEC инв. 58): попълнен ли е и колко „не“ има. */
  checklist: z.object({ submittedAt: z.string(), issues: z.number() }).nullable(),
});
export type BoardTrip = z.infer<typeof BoardTrip>;
export const Board = z.object({ date: z.string(), live: z.boolean(), trips: z.array(BoardTrip) });
export type Board = z.infer<typeof Board>;

export const TripRow = z.object({
  id,
  date: z.string(),
  reference: z.string().nullable(),
  status: TripStatus,
  driverId: z.string().nullable(),
  vehicleId: z.string().nullable(),
  trailerId: z.string().nullable(),
  notes: z.string().nullable(),
  version: z.number(),
  /** Възложителят и цената без ДДС (SPEC инв. 71). */
  customerId: z.string().nullable().optional(),
  priceCents: z.number().nullable().optional(),
  driver: Person.nullable(),
  vehicle: Plate.nullable(),
  /** Началото по план (минута от деня) и сметнатата продължителност (SPEC инв. 85). */
  startMinute: z.number().nullable().optional(),
  durationS: z.number().optional(),
  /** Номерата на commesse в курса — планът назовава курс без референция по тях. */
  commesse: z.array(z.object({ number: z.number(), year: z.number() })).optional(),
  /** Курс с опасни товари (SPEC инв. 101). */
  adr: z.boolean().optional(),
  _count: z.object({ stops: z.number() }),
});
export type TripRow = z.infer<typeof TripRow>;
/** `truncated`: periodo con più di 500 viaggi — il server manda i più recenti. */
export const TripList = z.object({ trips: z.array(TripRow), truncated: z.boolean().optional() });

export const Attachment = z.object({
  id,
  kind: z.enum(['PHOTO', 'SCAN', 'SIGNATURE', 'LEGAL_BASIS']),
  createdAt: z.string(),
  sizeBytes: z.number(),
});
/** Commessa в курса — номерът и референцията на клиента (SPEC инв. 84). */
export const CommessaRef = z.object({
  id,
  number: z.number(),
  year: z.number(),
  reference: z.string().nullable(),
});
export type CommessaRef = z.infer<typeof CommessaRef>;
export const TripCommessa = CommessaRef.extend({
  priceCents: z.number().nullable(),
  customer: z.object({ id, name: z.string() }),
});
export type TripCommessa = z.infer<typeof TripCommessa>;

export const Stop = z.object({
  id,
  seq: z.number(),
  kind: StopKind,
  customerId: z.string().nullable(),
  name: z.string(),
  address: z.string(),
  city: z.string().nullable(),
  /** Координатите на адреса — за пътя на курса на картата (SPEC инв. 80). */
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  postalCode: z.string().nullable(),
  province: z.string().nullable(),
  country: z.string(),
  windowFrom: when,
  windowTo: when,
  requiredAt: when,
  notes: z.string().nullable(),
  goodsDescription: z.string().nullable(),
  packageCount: z.number().nullable(),
  /** Товарителницата (SPEC инв. 70). */
  consignorName: z.string().nullable().optional(),
  consignorAddress: z.string().nullable().optional(),
  consigneeName: z.string().nullable().optional(),
  packaging: z.string().nullable().optional(),
  marks: z.string().nullable().optional(),
  dangerousGoods: z.string().nullable().optional(),
  grossWeightGrams: z.number().nullable().optional(),
  expectedCents: z.number().nullable(),
  collectedCents: z.number().nullable(),
  status: StopStatus,
  outcomeCode: z.string().nullable(),
  outcomeNote: z.string().nullable(),
  completedAt: when,
  podEmailedAt: when,
  delayReason: z.string().nullable(),
  delayNote: z.string().nullable(),
  delayAt: when,
  delayEtaAt: when,
  /** Планираната отсечка от предишната спирка (SPEC инв. 59). */
  legDistanceM: z.number().nullable().optional(),
  legDurationS: z.number().nullable().optional(),
  parcels: z.array(z.object({ barcode: z.string(), scannedAt: when })),
  attachments: z.array(Attachment),
  /** Commessa-та, от която е дошла спирката (SPEC инв. 84). */
  commessa: CommessaRef.nullable().optional(),
  /** Изискванията на мястото, метрите от пода в десети и видяната версия (SPEC инв. 86, без час). */
  needs: z.array(z.string()).optional(),
  loadingDm: z.number().nullable().optional(),
  /** Палетите за размяна и върнатите на място (SPEC инв. 100). */
  ...PalletStopFields,
  palletsReturned: z.number().nullable().optional(),
  readVersion: z.number().nullable().optional(),
  version: z.number().optional(),
});
export type Stop = z.infer<typeof Stop>;
export const TripDetail = z.object({
  trip: TripRow.omit({ _count: true, durationS: true, commesse: true }).extend({
    trailer: Plate.nullable(),
    stops: z.array(Stop),
    commesse: z.array(TripCommessa).optional(),
    adr: AdrBlock.nullable().optional(),
  }),
});
export type TripDetail = z.infer<typeof TripDetail>['trip'];
