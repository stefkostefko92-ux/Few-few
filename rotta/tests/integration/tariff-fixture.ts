import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Общото за тестовете на тарифите (SPEC инв. 98): листингът и фалшивият OSRM с брояч на заявките. */

export const general = (over: Record<string, unknown> = {}) => ({
  customerId: null,
  name: 'Listino 2026',
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  minCents: 15_000,
  rules: [
    { seq: 1, fromProvince: 'MO', toProvince: 'MO', fixedCents: 20_000, perKmCents: 120 },
    { seq: 2, fixedCents: 30_000, perKmCents: 150, perExtraStopCents: 2_500 },
  ],
  surcharges: [{ need: 'TAIL_LIFT', cents: 3_000 }],
  ...over,
});

export interface Quote {
  ok: boolean;
  error?: string;
  tariff?: { id: string; name: string };
  ruleSeq?: number;
  distanceM?: number | null;
  lines?: { kind: string; cents: number; qty?: number; need?: string }[];
  totalCents?: number;
  minApplied?: boolean;
}

export interface FakeOsrm {
  url: string;
  hits: () => number;
  close: () => Promise<void>;
}

/** Фалшив OSRM: 41 km и 40 минути на отсечка (като в routing.test.ts); брои заявките. */
export async function fakeOsrm(): Promise<FakeOsrm> {
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    const pairs = (req.url ?? '').split('?')[0]!.split('/').at(-1)!.split(';').length;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            legs: Array.from({ length: pairs - 1 }, () => ({ distance: 41_000, duration: 2_400 })),
          },
        ],
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => hits,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
