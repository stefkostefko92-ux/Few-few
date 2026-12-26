import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  enableTracking,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Общото за интеграционните тестове на пътя на курса (SPEC инв. 83): фалшив OSRM, курс със сесии и проби. */

export const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/** Проба с тази ширина прави неправдоподобна отсечка във фалшивия OSRM (500 km за 5 мин). */
export const DETOUR_LAT = 44.6;

export interface FakeOsrm {
  url: string;
  seen: URL[];
  down: boolean;
  /** Пуска се, преди фалшивият OSRM да отговори — за състезание по време на сметката. */
  beforeAnswer: (() => Promise<void>) | null;
  close: () => Promise<void>;
}

export async function fakeOsrm(): Promise<FakeOsrm> {
  const state: Pick<FakeOsrm, 'seen' | 'down' | 'beforeAnswer'> = {
    seen: [],
    down: false,
    beforeAnswer: null,
  };
  const server: Server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    state.seen.push(u);
    if (state.beforeAnswer) await state.beforeAnswer();
    if (state.down) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    const pts = decodeURIComponent(u.pathname.split('/').at(-1)!)
      .split(';')
      .map((p) => p.split(',').map(Number) as [number, number]);
    const legs = pts.slice(1).map((b, i) => {
      const a = pts[i]!;
      const detour = a[1] === DETOUR_LAT || b[1] === DETOUR_LAT;
      // Средната точка с много знаци — сървърът ги закръгля до 5.
      const mid: [number, number] = [(a[0] + b[0]) / 2 + 0.000123456, (a[1] + b[1]) / 2];
      return {
        distance: detour ? 500_000 : 400,
        duration: 60,
        steps: [{ geometry: { type: 'LineString', coordinates: [a, mid, b] } }],
      };
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 'Ok', routes: [{ distance: 1, duration: 1, legs }] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return Object.assign(state, {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  });
}

export interface Segment {
  kind: 'road' | 'straight';
  coords: [number, number][];
}
export interface TrackAnswer {
  positions: unknown[];
  segments: Segment[];
  km: number;
  reconstruction: 'ok' | 'off' | 'unavailable';
  disciplinary: boolean;
}

export interface RouteWorld {
  h: Harness;
  osrm: FakeOsrm;
  A: SeedCompany;
  B: SeedCompany;
  disp: string;
  viewer: string;
  tripId: string;
  driverId: string;
}

export const T0 = Date.now() - 3 * 3600_000;
export const at = (s: number) => new Date(T0 + s * 1000);

/** Заявка за пътя на курса; без `purpose` не изпраща целта. */
export const trackOf = (h: Harness, tripId: string, purpose: string | undefined, cookie: string) =>
  call(h, 'GET', `/api/v1/trips/${tripId}/positions${purpose ? `?purpose=${purpose}` : ''}`, {
    cookie,
  });

export async function startRouteWorld(): Promise<RouteWorld> {
  const osrm = await fakeOsrm();
  const h = await startHarness({ routing: { osrmUrl: osrm.url, geocoder: null } });
  const A = await seedCompany(h, 'alfa');
  const B = await seedCompany(h, 'beta');
  // Дисциплинарната употреба е възможна само извън CCNL Logistica (SPEC инв. 91).
  await h.db.payrollConfig.create({ data: { companyId: B.id, ccnl: 'CUSTOM', codes: {} } });
  const disp = await login(h, A.users.DISPATCHER);
  const viewer = await login(h, A.users.VIEWER);
  await enableTracking(h, A.id, {
    accessPurposes: ['OPERATIONS', 'CUSTOMER_CLAIM'],
    routeReconstruction: true,
  });
  const driverId = A.drivers[0]!.id;
  const dev = await activateDevice(h, disp, driverId);
  const tripId = (await createTrip(h, disp, driverId)).tripId;

  // Сесия 1: три проби, пауза, две проби (втората — обиколка); сесия 2: две проби.
  const session = (startedAt: Date, endedAt: Date) =>
    h.db.trackingSession.create({
      data: { companyId: A.id, driverId, deviceId: dev.deviceId, tripId, startedAt, endedAt },
    });
  const s1 = await session(at(-60), at(1250));
  const s2 = await session(at(1400), at(1900));
  await h.db.trackingBreak.create({
    data: { sessionId: s1.id, startedAt: at(650), endedAt: at(850) },
  });
  const put = (sessionId: string, s: number, lat: number, lng: number) =>
    h.db.positionSample.create({
      data: {
        companyId: A.id,
        sessionId,
        tripId,
        driverId,
        recordedAt: at(s),
        lat,
        lng,
        purgeAt: new Date(Date.now() + 86_400_000),
      },
    });
  await put(s1.id, 0, 44.5, 11.3);
  await put(s1.id, 300, 44.5, 11.31);
  await put(s1.id, 600, 44.5, 11.32);
  await put(s1.id, 900, 44.5, 11.33);
  await put(s1.id, 1200, DETOUR_LAT, 11.34);
  await put(s2.id, 1500, 44.5, 11.35);
  await put(s2.id, 1800, 44.5, 11.36);
  return { h, osrm, A, B, disp, viewer, tripId, driverId };
}
