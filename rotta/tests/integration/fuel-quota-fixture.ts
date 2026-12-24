import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  currentTotp,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';

/** Общото за интеграционните тестове на дела на горивото във фактурата (SPEC инв. 90). */

export const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

export interface FuelJson {
  status: string;
  fuelClass: string | null;
  bp: number | null;
  period: string | null;
  quotaCents: number | null;
}
export interface LineJson {
  tripId: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  regime: string;
  fuelClass: string | null;
  fuel: FuelJson;
}

/** Свят на теста: две фирми, влезли потребители, мастър админ, клиентите и ремаркето на фирма А. */
export interface FuelWorld {
  h: Harness;
  A: SeedCompany;
  B: SeedCompany;
  mgr: string;
  disp: string;
  masterCookie: string;
  master: SeedUser;
  customerId: string;
  bareCustomerId: string;
  trailerId: string;
}

/** Каквото четат помощниците: пред самите стойности, защото тестовете ги получават в `before`. */
type Scope = Pick<FuelWorld, 'h' | 'A' | 'mgr' | 'disp' | 'master'>;

const newCustomer = async (s: Pick<Scope, 'h' | 'disp'>, name: string): Promise<string> => {
  const c = await call(s.h, 'POST', '/api/v1/customers', {
    cookie: s.disp,
    body: {
      name,
      vatNumber: 'IT09876543217',
      address: 'Via Radici in Piano 5',
      postalCode: '41049',
      city: 'Sassuolo',
      province: 'MO',
      sdiCode: 'M5UXCR1',
    },
  });
  assert.equal(c.status, 201, JSON.stringify(c.json));
  return (c.json.customer as { id: string }).id;
};

export async function startFuelWorld(): Promise<FuelWorld> {
  const h = await startHarness();
  const A = await seedCompany(h, 'alfa');
  const B = await seedCompany(h, 'beta');
  const mgr = await login(h, A.users.MANAGER);
  const disp = await login(h, A.users.DISPATCHER);
  const master = await createUser(h, 'master@carbonstealth.test', {
    totp: true,
    platformAdmin: true,
  });
  const masterCookie = await login(h, master);
  await h.db.company.update({
    where: { id: A.id },
    data: {
      legalName: 'Trasporti Alfa S.r.l.',
      vatNumber: 'IT01234567890',
      taxCode: '01234567890',
      address: 'Via Emilia 10',
      postalCode: '40100',
      city: 'Bologna',
      province: 'BO',
    },
  });
  const customerId = await newCustomer({ h, disp }, 'Ceramiche Sassuolo S.p.A.');
  const bareCustomerId = await newCustomer({ h, disp }, 'Cliente senza contratto S.r.l.');
  const t = await call(h, 'POST', '/api/v1/trailers', {
    cookie: disp,
    body: { plate: 'XA123BC' },
  });
  assert.equal(t.status, 201, JSON.stringify(t.json));
  const trailerId = (t.json.item as { id: string }).id;
  return { h, A, B, mgr, disp, masterCookie, master, customerId, bareCustomerId, trailerId };
}

/** Помощниците на тестовете; `scope` се чете при всяко извикване, не при създаването. */
export function fuelHelpers(scope: () => Scope) {
  /** Повторен вход като при другите мастър записи: паролата и кодът (стъпката се нулира за теста). */
  const reauth = async () => {
    const { h, master } = scope();
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };

  const trip = async (body: object): Promise<string> => {
    const { h, A, disp } = scope();
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-11-10',
        vehicleId: A.vehicleId,
        stops: [
          { kind: 'PICKUP', name: 'Carico', address: 'Via A 1', city: 'Sassuolo' },
          { kind: 'DELIVERY', name: 'Scarico', address: 'Via B 2', city: 'Modena' },
        ],
        ...body,
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return (r.json.trip as { id: string }).id;
  };

  const draft = async (customer: string, tripIds: string[]) => {
    const { h, mgr } = scope();
    const r = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId: customer, tripIds },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.invoice as { id: string; lines: LineJson[] };
  };

  const contract = (customer: string, body: object, cookie?: string) => {
    const { h, mgr } = scope();
    return call(h, 'POST', `/api/v1/customers/${customer}/contracts`, {
      cookie: cookie ?? mgr,
      body,
    });
  };

  return { reauth, trip, draft, contract };
}

/**
 * Правилата, които първите три теста на `fuel-quota.test.ts` оставят в базата и от които зависят проверките на
 * потока: масата на камиона, договорът без писмена форма на клиента и стойността на MIT за клас D, Q4 2026.
 */
export async function seedFuelRules(world: FuelWorld): Promise<void> {
  const { h, A, disp, masterCookie, customerId } = world;
  const { reauth, contract } = fuelHelpers(() => world);
  const mass = await call(h, 'PATCH', `/api/v1/vehicles/${A.vehicleId}`, {
    cookie: disp,
    body: { massKg: 40_000 },
  });
  assert.equal(mass.status, 200, JSON.stringify(mass.json));
  const written = await contract(customerId, {
    validFrom: '2026-01-01',
    written: false,
    elements: ['a', 'b', 'c'],
  });
  assert.equal(written.status, 201, JSON.stringify(written.json));
  const value = await call(h, 'PUT', '/api/v1/master/fuel-incidence', {
    cookie: masterCookie,
    body: {
      year: 2026,
      quarter: 4,
      fuelClass: 'D',
      minBp: 2_050,
      maxBp: 2_600,
      sourceUrl: 'https://www.mit.gov.it/documentazione/esempio',
      publishedOn: '2026-12-01',
      ...(await reauth()),
    },
  });
  assert.equal(value.status, 200, JSON.stringify(value.json));
}
