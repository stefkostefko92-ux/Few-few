import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import type { Harness } from './harness.js';

/** Общото за тестовете на SdI (SPEC инв. 106): фалшив Invoicetronic, издадена фактура, модулът. */

export interface FakeCall {
  method: string;
  path: string;
  query: URLSearchParams;
  auth: string | null;
  idem: string | null;
  body: unknown;
}

export interface FakeReply {
  status: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
}

export interface FakeInvoicetronic {
  /** Основата като в настройката: `http://127.0.0.1:<порт>/v1`. */
  url: string;
  calls: FakeCall[];
  /** Ключ — „МЕТОД /път“ без /v1 и без query. */
  on: (key: string, reply: (c: FakeCall) => FakeReply) => void;
  close: () => Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export async function fakeInvoicetronic(): Promise<FakeInvoicetronic> {
  const handlers = new Map<string, (c: FakeCall) => FakeReply>();
  handlers.set('GET /status', () => ({ status: 200, json: { operation_left: 100 } }));
  const calls: FakeCall[] = [];
  const server: Server = createServer((req, res) => {
    void (async () => {
      const u = new URL(req.url ?? '/', 'http://x');
      const path = u.pathname.replace(/^\/v1/, '');
      const call: FakeCall = {
        method: req.method ?? 'GET',
        path,
        query: u.searchParams,
        auth: req.headers.authorization ?? null,
        idem: (req.headers['idempotency-key'] as string | undefined) ?? null,
        body: await readBody(req),
      };
      calls.push(call);
      const exact = handlers.get(`${call.method} ${path}`);
      const pattern = [...handlers.entries()].find(([k]) => {
        const [m, p] = k.split(' ');
        return (
          m === call.method &&
          p?.includes(':') &&
          new RegExp(`^${p.replace(/:[a-z]+/g, '[^/]+')}$`).test(path)
        );
      })?.[1];
      const reply = (exact ?? pattern)?.(call) ?? { status: 404, json: { title: 'Not Found' } };
      res.writeHead(reply.status, {
        'content-type': reply.text === undefined ? 'application/json' : 'text/plain',
        ...reply.headers,
      });
      res.end(reply.text ?? (reply.json === undefined ? '' : JSON.stringify(reply.json)));
    })();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    calls,
    on: (key, reply) => void handlers.set(key, reply),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export const basic = (key: string) => `Basic ${Buffer.from(`${key}:`).toString('base64')}`;

export async function enableSdi(h: Harness, companyId: string, userId: string): Promise<void> {
  await h.db.moduleConsent.upsert({
    where: { companyId_module: { companyId, module: 'SDI' } },
    create: {
      companyId,
      module: 'SDI',
      contractVersion: CONTRACT_VERSION,
      enabledAt: new Date(),
      enabledById: userId,
    },
    update: {},
  });
}

export const VAT = '01234567890';

export const issuedXml = (prog: string, n: number) =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<p:FatturaElettronica versione="FPR12"><FatturaElettronicaHeader>' +
  `<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>${VAT}</IdCodice></IdTrasmittente>` +
  `<ProgressivoInvio>${prog}</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione>` +
  `<CodiceDestinatario>M5UXCR1</CodiceDestinatario></DatiTrasmissione></FatturaElettronicaHeader>` +
  `<FatturaElettronicaBody><Numero>${n}/2026</Numero></FatturaElettronicaBody></p:FatturaElettronica>`;

/**
 * Издадена фактура направо в базата (тригерът пази само промяната): издаването с XSD е в invoices.test.ts.
 * ProgressivoInvio идва от брояча `sdiSeq` на фирмата, както при издаването — никога назад (името на файла е
 * уникално); `n` е само номерът на фактурата.
 */
export async function issuedInvoice(
  h: Harness,
  companyId: string,
  n: number,
  over: { sentAt?: Date } = {},
): Promise<{ id: string; xml: string; fileName: string }> {
  const { sdiSeq } = await h.db.company.update({
    where: { id: companyId },
    data: { sdiSeq: { increment: 1 } },
    select: { sdiSeq: true },
  });
  const prog = sdiSeq.toString(36).toUpperCase().padStart(5, '0');
  const xml = issuedXml(prog, n);
  const fileName = `IT${VAT}_${prog}.xml`;
  const id = randomUUID();
  await h.db.invoice.create({
    data: {
      id,
      companyId,
      status: 'ISSUED',
      year: 2026,
      number: n,
      issueDate: new Date('2026-12-01T00:00:00Z'),
      taxableCents: 10_000,
      vatCents: 2_200,
      totalCents: 12_200,
      progressivo: prog,
      fileName,
      xml,
      xmlSha256: createHash('sha256').update(xml).digest('hex'),
      snapshot: {},
      issuedAt: new Date('2026-12-01T09:00:00Z'),
      sentAt: over.sentAt ?? null,
    },
  });
  return { id, xml, fileName };
}
