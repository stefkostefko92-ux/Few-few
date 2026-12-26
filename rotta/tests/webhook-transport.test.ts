import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';
import { WebhookSendError, safeLookup, sendWebhook } from '../src/webhooks/transport.js';

/** Пращането на уебхук (SPEC инв. 105): DNS отговорите се проверяват и връзката е към проверения адрес. */

type Answer = LookupAddress[] | NodeJS.ErrnoException;
const resolver = (a: Answer) => async (): Promise<LookupAddress[]> => {
  if (a instanceof Error) throw a;
  return a;
};

const lookupOne = (a: Answer) =>
  new Promise<{ address: string; family: number }>((resolve, reject) => {
    safeLookup(resolver(a))('erp.example.com', {}, (err, address, family) => {
      if (err) reject(err);
      else resolve({ address: String(address), family: Number(family) });
    });
  });

const blocked = (kind: string) => (e: unknown) => e instanceof WebhookSendError && e.kind === kind;

test('105: lookup — the checked public address is the one used, in both callback shapes', async () => {
  const pub = [{ address: '93.184.216.34', family: 4 }];
  assert.deepEqual(await lookupOne(pub), { address: '93.184.216.34', family: 4 });
  const all = await new Promise<LookupAddress[]>((resolve, reject) => {
    safeLookup(resolver(pub))('erp.example.com', { all: true }, (err, addrs) => {
      if (err) reject(err);
      else resolve(addrs as unknown as LookupAddress[]);
    });
  });
  assert.deepEqual(all, pub);
});

test('105: lookup — one non-public answer blocks the send (DNS rebinding); no answer too', async () => {
  for (const answer of [
    [{ address: '127.0.0.1', family: 4 }],
    [
      { address: '8.8.8.8', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ],
    [{ address: '::ffff:169.254.169.254', family: 6 }],
    [{ address: 'fd00::1', family: 6 }],
    [],
  ]) {
    await assert.rejects(lookupOne(answer), blocked('BLOCKED_ADDRESS'), JSON.stringify(answer));
  }
});

test('105: lookup — a DNS failure is DNS', async () => {
  const err = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
  await assert.rejects(lookupOne(err), blocked('DNS'));
});

test('105: send — an internal IP literal or plain http never connects', async () => {
  const req = { headers: {}, body: '{}', timeoutMs: 1000 };
  for (const url of ['https://127.0.0.1:9/x', 'https://[::1]:9/x', 'https://169.254.169.254/x']) {
    await assert.rejects(sendWebhook({ ...req, url }), blocked('BLOCKED_ADDRESS'), url);
  }
  await assert.rejects(
    sendWebhook({ ...req, url: 'http://erp.example.com/x' }),
    blocked('BLOCKED_ADDRESS'),
  );
});
