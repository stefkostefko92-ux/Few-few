import { z } from 'zod';

/** Формата на отговорите на /api/v1 (сървър src/http/routes). Непознатите полета се изпускат. */

export const ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER', 'VIEWER'] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const Locale = z.enum(['it', 'en', 'bg']);
export type Locale = z.infer<typeof Locale>;
export const Theme = z.enum(['light', 'dark', 'system']);
export type Theme = z.infer<typeof Theme>;

const id = z.string();
const when = z.string().nullable();

export const Company = z.object({
  id,
  name: z.string(),
  /** Абонаментът (SPEC инв. 65) — само за активната фирма в /me. */
  subscription: z
    .object({
      kind: z.enum(['unlimited', 'trial', 'active', 'expired']),
      until: z.string().nullable(),
      maxDrivers: z.number().nullable(),
      drivers: z.number(),
    })
    .optional(),
});
export const Me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  company: Company.nullable(),
  companies: z.array(Company),
  role: Role.nullable(),
  platformAdmin: z.boolean(),
  support: z.object({ includePositions: z.boolean(), includeFiles: z.boolean() }).nullable(),
  /** GPS на фирмата (SPEC инв. 80): включен ли е и вижда ли този вход позициите. */
  tracking: z.object({ active: z.boolean(), live: z.boolean() }).nullable().optional(),
  prefs: z.object({ locale: Locale, theme: Theme }),
});
export type Me = z.infer<typeof Me>;

export const LoginAnswer = z.discriminatedUnion('status', [
  z.object({ status: z.literal('OK') }),
  z.object({ status: z.literal('TOTP_REQUIRED'), challenge: z.string() }),
  z.object({ status: z.literal('TOTP_SETUP'), challenge: z.string(), otpauthUri: z.string() }),
]);
export type LoginAnswer = z.infer<typeof LoginAnswer>;
export const Ok = z.object({ ok: z.literal(true) }).or(z.object({ status: z.literal('OK') }));

const Person = z.object({ id, firstName: z.string(), lastName: z.string() });
const Plate = z.object({ id, plate: z.string() });
export const TripStatus = z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export type TripStatus = z.infer<typeof TripStatus>;
export const StopStatus = z.enum(['PENDING', 'DONE', 'FAILED']);
export type StopStatus = z.infer<typeof StopStatus>;
export const StopKind = z.enum(['PICKUP', 'DELIVERY']);
export type StopKind = z.infer<typeof StopKind>;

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
  _count: z.object({ stops: z.number() }),
});
export type TripRow = z.infer<typeof TripRow>;
export const TripList = z.object({ trips: z.array(TripRow) });

export const Attachment = z.object({
  id,
  kind: z.enum(['PHOTO', 'SCAN', 'SIGNATURE', 'LEGAL_BASIS']),
  createdAt: z.string(),
  sizeBytes: z.number(),
});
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
});
export type Stop = z.infer<typeof Stop>;
export const TripDetail = z.object({
  trip: TripRow.omit({ _count: true }).extend({
    trailer: Plate.nullable(),
    stops: z.array(Stop),
  }),
});
export type TripDetail = z.infer<typeof TripDetail>['trip'];

export const Account = z.object({
  email: z.string(),
  mustChangePassword: z.boolean(),
  locked: z.boolean(),
});
export const Driver = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string().nullable(),
  locale: z.string(),
  active: z.boolean(),
  account: Account.nullable(),
});
export type Driver = z.infer<typeof Driver>;
export const DriverList = z.object({ drivers: z.array(Driver) });
export const TempAccount = z.object({ email: z.string(), tempPassword: z.string() });
export type TempAccount = z.infer<typeof TempAccount>;
export const DriverCreated = z.object({
  driver: Driver.omit({ account: true }),
  account: TempAccount.optional(),
});
export const AccountAnswer = z.object({ account: TempAccount });
export const ActivationCode = z.object({ code: z.string(), expiresAt: z.string() });

export const Vehicle = z.object({
  id,
  plate: z.string(),
  description: z.string().nullable(),
  active: z.boolean(),
});
export type Vehicle = z.infer<typeof Vehicle>;
export const VehicleList = z.object({ items: z.array(Vehicle) });
export const VehicleSaved = z.object({ item: Vehicle });

export const Customer = z.object({
  id,
  name: z.string(),
  vatNumber: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  podEmail: z.boolean(),
  /** За фактурите (SPEC инв. 71). */
  taxCode: z.string().nullable().optional(),
  sdiCode: z.string().nullable().optional(),
  pec: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  province: z.string().nullable().optional(),
  country: z.string().optional(),
});
export type Customer = z.infer<typeof Customer>;
export const CustomerList = z.object({ customers: z.array(Customer) });
export const CustomerSaved = z.object({ customer: Customer });

export const Member = z.object({
  id,
  role: Role,
  user: z.object({ id, name: z.string(), email: z.string(), active: z.boolean() }),
});
export type Member = z.infer<typeof Member>;
export const MemberList = z.object({ members: z.array(Member) });

export const AuditEntry = z.object({
  id: z.string(),
  at: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  actorDeviceId: z.string().nullable(),
});
export const AuditList = z.object({ entries: z.array(AuditEntry) });

export const Profile = z.object({
  active: z.boolean(),
  legalBasis: z.enum(['UNION_AGREEMENT', 'INL_AUTHORIZATION']).nullable().optional(),
  legalReference: z.string().nullable().optional(),
  legalDate: z.string().nullable().optional(),
  legalDocumentId: z.string().nullable().optional(),
  samplingSeconds: z.number(),
  samplingJustification: z.string().nullable().optional(),
  retentionDays: z.number(),
  maxSessionHours: z.number(),
  liveViewRoles: z.array(z.string()),
});
export type Profile = z.infer<typeof Profile>;
export const ExportStatus = z.object({
  id: z.string(),
  status: z.enum(['QUEUED', 'RUNNING', 'READY', 'FAILED']),
  fileName: z.string().nullable().optional(),
  downloadToken: z.string().optional(),
});
export type ExportStatus = z.infer<typeof ExportStatus>;
export const ProfileAnswer = z.object({ profile: Profile });

/** Позициите на живо (SPEC инв. 18, 80): само за ролите от правилата на GPS, всяко четене е в одита. */
export const Live = z.object({
  samplingSeconds: z.number(),
  live: z.array(
    z.object({
      sessionId: id,
      tripId: id,
      reference: z.string().nullable(),
      plate: z.string().nullable(),
      driver: Person,
      onBreak: z.boolean(),
      startedAt: z.string(),
      position: z
        .object({
          recordedAt: z.string(),
          lat: z.number(),
          lng: z.number(),
          accuracyM: z.number().nullable(),
        })
        .nullable(),
    }),
  ),
});
export type LiveItem = z.infer<typeof Live>['live'][number];
export const TrackingLink = z.object({ id, token: z.string(), url: z.string() });

export const ChatRow = z.object({
  driverId: z.string(),
  name: z.string(),
  active: z.boolean(),
  lastAt: z.string().nullable(),
  unread: z.number(),
});
export type ChatRow = z.infer<typeof ChatRow>;
export const ChatList = z.object({ chats: z.array(ChatRow) });
export const ChatMessage = z.object({
  id: z.string(),
  body: z.string(),
  fromDriver: z.boolean(),
  createdAt: z.string(),
  readByDriverAt: z.string().nullable(),
  readByOfficeAt: z.string().nullable(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;
export const ChatThread = z.object({ messages: z.array(ChatMessage) });
