import { z } from 'zod';
import { AccessPurpose, Role } from './session-schemas';

/** Външен адрес, който се отваря в нов прозорец: само https (`javascript:` и `http:` не минават). */
export const HttpsUrl = z.url().refine((u) => u.startsWith('https://'));

/** Класът Евро на камиона (SPEC инв. 103) — като `EuroClass` в сървъра. */
export const EURO_CLASSES = [
  'EURO0',
  'EURO1',
  'EURO2',
  'EURO3',
  'EURO4',
  'EURO5',
  'EURO6',
] as const;
export type EuroClass = (typeof EURO_CLASSES)[number];

/** Формата на отговорите на /api/v1 (сървър src/http/routes). Непознатите полета се изпускат. */

export * from './session-schemas';
export * from './trip-schemas';

const id = z.string();
const Person = z.object({ id, firstName: z.string(), lastName: z.string() });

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
  /** Само камионите: масата при пълно натоварване за класа на MIT (SPEC инв. 90). */
  massKg: z.number().nullable().optional(),
  /** Само камионите: класът Евро за справката за акциза (SPEC инв. 103). */
  euroClass: z.enum(EURO_CLASSES).nullable().optional(),
  /** Уредът на телематиката (SPEC инв. 109). */
  telematicsUnit: z.string().nullable().optional(),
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
  /** Условията на плащане (SPEC инв. 95): дни от датата на фактурата, по избор от края на месеца. */
  paymentDays: z.number().nullable().optional(),
  paymentEndOfMonth: z.boolean().optional(),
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
/** Висяща покана към съществуващ акаунт: името и имейлът са написаните от фирмата (SPEC инв. 97). */
export const PendingInvite = z.object({
  id,
  name: z.string(),
  email: z.string(),
  role: Role,
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type PendingInvite = z.infer<typeof PendingInvite>;
export const MemberList = z.object({
  members: z.array(Member),
  invites: z.array(PendingInvite).default([]),
});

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
  /** Пътят на шофьора (SPEC инв. 83). */
  accessPurposes: z.array(AccessPurpose).default([]),
  routeView: z.boolean().default(false),
  routeClause: z.string().nullable().default(null),
  routeReconstruction: z.boolean().default(false),
  disciplinaryUse: z.boolean().default(false),
  /** ETA от позициите и пристигането в зоната (SPEC инв. 107, модулът GPS_ETA). */
  etaFromPositions: z.boolean().default(false),
  arrivalDetection: z.boolean().default(false),
  arrivalRadiusM: z.number().default(300),
  positionUseClause: z.string().nullable().default(null),
  /** Позициите от уреда на камиона (SPEC инв. 109, модулът TELEMATICS). */
  telematicsPositions: z.boolean().default(false),
  telematicsClause: z.string().nullable().default(null),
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
