import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brevoMailer, type FetchFn } from '../src/mail/brevo.js';

/** Brevo Transactional API (SPEC инв. 56): прикачен PDF, ключ срещу двойно пращане, без адреса в грешката. */

test('заявката към Brevo: подател, получател, текст, PDF в base64 и IdempotencyKey', async () => {
  const seen: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fake: FetchFn = async (url, init) => {
    seen.push({ url, headers: init.headers, body: JSON.parse(init.body ?? '{}') });
    return { ok: true, status: 201, json: async () => ({ messageId: '<x@relay>' }) };
  };
  const mailer = brevoMailer({
    apiKey: 'test-key',
    from: { email: 'pod@rotta.invalid', name: 'Rotta' },
    fetch: fake,
  });
  await mailer.send({
    to: 'ufficio@cliente.invalid',
    fromName: 'Trasporti Esempio Srl via Rotta',
    subject: 'Prova di consegna',
    text: 'In allegato la prova di consegna.',
    attachments: [{ name: 'POD.pdf', content: Buffer.from('%PDF-1.7') }],
    idempotencyKey: 'pod-1-0',
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(seen[0]!.headers['api-key'], 'test-key');
  assert.deepEqual(seen[0]!.body, {
    sender: { email: 'pod@rotta.invalid', name: 'Trasporti Esempio Srl via Rotta' },
    to: [{ email: 'ufficio@cliente.invalid' }],
    subject: 'Prova di consegna',
    textContent: 'In allegato la prova di consegna.',
    attachment: [{ name: 'POD.pdf', content: Buffer.from('%PDF-1.7').toString('base64') }],
    headers: { IdempotencyKey: 'pod-1-0' },
  });
});

test('отказ от Brevo: грешка само със статуса, без адреса на получателя', async () => {
  const fake: FetchFn = async () => ({ ok: false, status: 400, json: async () => ({}) });
  const mailer = brevoMailer({
    apiKey: 'k',
    from: { email: 'pod@rotta.invalid', name: 'Rotta' },
    fetch: fake,
  });
  await assert.rejects(
    mailer.send({ to: 'segreto@cliente.invalid', subject: 's', text: 't' }),
    (e: Error) => e.message === 'Brevo 400' && !e.message.includes('segreto'),
  );
});
