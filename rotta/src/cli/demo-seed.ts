import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { randomToken, sha256Hex } from '../auth/crypto.js';
import { hashPassword } from '../auth/password.js';
import { createDriverAccount, newTempPassword, resetDriverPassword } from '../services/accounts.js';

/**
 * Демо фирма за показване на приложението срещу истинския сървър: шофьор, превозно средство, клиенти, курс за
 * днес и еднократен код за активиране (15 мин). Фирмата е измислена; GPS профилът е с демо основание.
 *   ROTTA_DEMO=yes DATABASE_URL=… node dist/cli/demo-seed.js
 * Отпечатва JSON с кода `rotta1:<id>.<secret>` (тайна за 15 минути) и имейла с временна парола на шофьора
 * (SPEC инв. 39; при повторно пускане паролата се нулира). Нито едното не се пази никъде другаде.
 */
const Env = z.object({
  ROTTA_DEMO: z.literal('yes', { message: 'демо данни само с ROTTA_DEMO=yes' }),
  DEMO_COMPANY: z.string().trim().min(1).max(120).default('Trasporti Demo Srl'),
  DEMO_TZ: z.string().default('Europe/Rome'),
});

type StopSeed = {
  kind: 'PICKUP' | 'DELIVERY';
  name: string;
  address: string;
  postalCode: string;
  city: string;
  province: string;
  lat: number;
  lng: number;
  by?: string;
  from?: string;
  to?: string;
  expectedCents?: number;
  parcels: number;
  goods?: string;
  notes?: string;
  phone?: string;
};

const STOPS: StopSeed[] = [
  {
    kind: 'PICKUP',
    name: 'Ceramiche Valsamoggia',
    address: 'Via Lunga 14',
    postalCode: '40053',
    city: 'Valsamoggia',
    province: 'BO',
    lat: 44.5072,
    lng: 11.1301,
    from: '06:30',
    to: '07:00',
    parcels: 12,
    goods: 'Piastrelle in gres, 4 bancali',
    phone: '+39 051 555 0101',
  },
  {
    kind: 'DELIVERY',
    name: 'Magazzini Reno',
    address: 'Via I. Barozzi 8',
    postalCode: '40050',
    city: 'Monteveglio',
    province: 'BO',
    lat: 44.4694,
    lng: 11.0962,
    by: '08:00',
    expectedCents: 125_000,
    parcels: 12,
    goods: 'Piastrelle in gres, 4 bancali',
    notes: 'Scarico alla rampa 3. In accettazione chiedono il DDT firmato in due copie.',
    phone: '+39 051 555 0102',
  },
  {
    kind: 'DELIVERY',
    name: 'Ferramenta Corticella',
    address: 'Via di Corticella 181',
    postalCode: '40128',
    city: 'Bologna',
    province: 'BO',
    lat: 44.5302,
    lng: 11.3504,
    from: '10:00',
    to: '12:00',
    parcels: 3,
    goods: 'Minuteria e utensili',
    phone: '+39 051 555 0103',
  },
  {
    kind: 'DELIVERY',
    name: 'Edil Santerno',
    address: 'Via Emilia 302',
    postalCode: '40026',
    city: 'Imola',
    province: 'BO',
    lat: 44.3531,
    lng: 11.714,
    parcels: 5,
    goods: 'Sacchi di malta, 1 bancale',
  },
  {
    kind: 'PICKUP',
    name: 'Vetreria del Rubicone',
    address: 'Via del Lavoro 9',
    postalCode: '47039',
    city: 'Savignano sul Rubicone',
    province: 'FC',
    lat: 44.0921,
    lng: 12.399,
    from: '14:00',
    to: '16:00',
    parcels: 0,
    notes: 'Vetri fragili: cinghie e angolari a bordo.',
  },
  {
    kind: 'DELIVERY',
    name: 'Casa & Cantiere',
    address: 'Via Tolemaide 4',
    postalCode: '47822',
    city: 'Santarcangelo di Romagna',
    province: 'RN',
    lat: 44.0631,
    lng: 12.4469,
    to: '17:00',
    expectedCents: 38_450,
    parcels: 2,
    phone: '+39 0541 555 0106',
  },
  {
    kind: 'DELIVERY',
    name: 'Arredi Marecchia',
    address: 'Via Marecchiese 77',
    postalCode: '47923',
    city: 'Rimini',
    province: 'RN',
    lat: 44.0418,
    lng: 12.5189,
    parcels: 1,
    goods: 'Vetrata, 1 cassa',
  },
];

/** "HH:mm" днес в часовата зона на фирмата → момент. */
function todayAt(hhmm: string | undefined, tz: string, now: Date): Date | null {
  if (!hhmm) return null;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  const probe = new Date(`${day}T${hhmm}:00Z`);
  const local = new Date(probe.toLocaleString('en-US', { timeZone: tz }));
  return new Date(probe.getTime() - (local.getTime() - probe.getTime()));
}

async function main(): Promise<void> {
  const env = Env.parse(process.env);
  const db = new PrismaClient();
  const now = new Date();
  const temp = await newTempPassword();
  try {
    const out = await db.$transaction(async (tx) => {
      const company =
        (await tx.company.findFirst({ where: { name: env.DEMO_COMPANY } })) ??
        (await tx.company.create({ data: { name: env.DEMO_COMPANY } }));
      await tx.complianceProfile.upsert({
        where: { companyId: company.id },
        create: {
          companyId: company.id,
          active: true,
          legalBasis: 'INL_AUTHORIZATION',
          legalReference: 'DEMO-0001',
          legalDate: new Date('2026-10-01'),
          samplingSeconds: 300,
          retentionDays: 30,
        },
        update: {},
      });
      const email = `demo-dispatcher+${company.id.slice(0, 8)}@rotta.invalid`;
      const dispatcher =
        (await tx.user.findUnique({ where: { email } })) ??
        // Неизвестна парола: акаунтът само подписва демо кода, с него не се влиза.
        (await tx.user.create({
          data: {
            email,
            name: 'Demo dispatcher',
            passwordHash: await hashPassword(randomToken(32)),
          },
        }));
      await tx.membership.upsert({
        where: { userId_companyId: { userId: dispatcher.id, companyId: company.id } },
        create: { userId: dispatcher.id, companyId: company.id, role: 'DISPATCHER' },
        update: {},
      });
      const driver =
        (await tx.driver.findFirst({
          where: { companyId: company.id, firstName: 'Mario', lastName: 'Rossi' },
        })) ??
        (await tx.driver.create({
          data: { companyId: company.id, firstName: 'Mario', lastName: 'Rossi', locale: 'it' },
        }));
      const account = driver.userId
        ? await resetDriverPassword(
            tx,
            {
              companyId: company.id,
              driverId: driver.id,
              userId: driver.userId,
              actorUserId: dispatcher.id,
            },
            temp,
            now,
          )
        : await createDriverAccount(
            tx,
            {
              companyId: company.id,
              driver,
              email: `mario.rossi+${company.id.slice(0, 8)}@rotta.invalid`,
              actorUserId: dispatcher.id,
            },
            temp,
          );
      const vehicle =
        (await tx.vehicle.findFirst({ where: { companyId: company.id, plate: 'FX391EY' } })) ??
        (await tx.vehicle.create({ data: { companyId: company.id, plate: 'FX391EY' } }));
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.DEMO_TZ }).format(now);
      let trip = await tx.trip.findFirst({
        where: {
          companyId: company.id,
          driverId: driver.id,
          date: new Date(day),
          status: { in: ['PLANNED', 'IN_PROGRESS'] },
        },
      });
      if (!trip) {
        trip = await tx.trip.create({
          data: {
            companyId: company.id,
            driverId: driver.id,
            vehicleId: vehicle.id,
            date: new Date(day),
            reference: `DEMO-${day}`,
          },
        });
        for (const [i, s] of STOPS.entries()) {
          const customer =
            (await tx.customer.findFirst({ where: { companyId: company.id, name: s.name } })) ??
            (await tx.customer.create({
              data: { companyId: company.id, name: s.name, phone: s.phone ?? null },
            }));
          const stop = await tx.stop.create({
            data: {
              companyId: company.id,
              tripId: trip.id,
              seq: i + 1,
              kind: s.kind,
              customerId: customer.id,
              name: s.name,
              address: s.address,
              postalCode: s.postalCode,
              city: s.city,
              province: s.province,
              lat: s.lat,
              lng: s.lng,
              requiredAt: todayAt(s.by, env.DEMO_TZ, now),
              windowFrom: todayAt(s.from, env.DEMO_TZ, now),
              windowTo: todayAt(s.to, env.DEMO_TZ, now),
              goodsDescription: s.goods ?? null,
              packageCount: s.parcels || null,
              notes: s.notes ?? null,
              expectedCents: s.expectedCents ?? null,
            },
          });
          for (let p = 1; p <= s.parcels; p++) {
            const barcode = `CL 0458 22${String((i + 1) * 10).padStart(2, '0')} ${String(p + 6).padStart(2, '0')}`;
            await tx.parcel.create({ data: { companyId: company.id, stopId: stop.id, barcode } });
          }
        }
      }
      const secret = randomToken(16);
      const code = await tx.activationCode.create({
        data: {
          companyId: company.id,
          driverId: driver.id,
          secretHash: sha256Hex(secret),
          expiresAt: new Date(now.getTime() + 15 * 60_000),
          createdById: dispatcher.id,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: company.id,
          action: 'device.activation_code',
          entity: 'ActivationCode',
          entityId: code.id,
          actorUserId: dispatcher.id,
          subjectDriverId: driver.id,
        },
      });
      return {
        code: `rotta1:${code.id}.${secret}`,
        expiresAt: code.expiresAt,
        email: account.email,
        tempPassword: account.tempPassword,
        companyId: company.id,
        tripId: trip.id,
      };
    });
    process.stdout.write(`${JSON.stringify(out)}\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`demo-seed: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
