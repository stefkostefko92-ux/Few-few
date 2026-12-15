import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_REMOTE_ID,
  RESENDABLE,
  SDI_MANAGED,
  SEND_TRIES,
  classifySend,
  locksManualMark,
  nextCheckDelayMs,
  rejectedStatus,
  renameWithProgressivo,
  sdiErrors,
  sdiModeOf,
  searchRetryDelayMs,
  sendRetryDelayMs,
  statusOfState,
  withProgressivo,
} from '../src/domain/sdi.js';

/**
 * SdI през Invoicetronic (SPEC инв. 106): ключът и средата му, състоянията на SdI, сроковете за нов опит и проверка,
 * смяната само на ProgressivoInvio при нов опит и грешките без съдържание.
 */

const MIN = 60_000;
const H = 60 * MIN;

test('106: ключът казва средата; интервал, „:“ и чужд префикс са отказ', () => {
  assert.equal(sdiModeOf('ik_live_AbCdEf0123456789'), 'LIVE');
  assert.equal(sdiModeOf('ik_test_AbCdEf0123456789'), 'TEST');
  assert.equal(sdiModeOf('ik_live_short'), null);
  assert.equal(sdiModeOf('ik_live_Ab Cd Ef 0123456789'), null);
  assert.equal(sdiModeOf('ik_live_AbCd:Ef0123456789'), null);
  // Чужд префикс (сглобен, за да не прилича на истински ключ за secret-scan).
  assert.equal(sdiModeOf(['sk', 'live', 'AbCdEf0123456789'].join('_')), null);
  assert.equal(sdiModeOf(`ik_live_${'a'.repeat(249)}`), null);
});

test('106: състоянията на SdI; тези само за ПА и празното остават „изпратена“', () => {
  assert.equal(statusOfState('Consegnato'), 'DELIVERED');
  assert.equal(statusOfState('ImpossibilitaDiRecapito'), 'NOT_DELIVERABLE');
  assert.equal(statusOfState('Scartato'), 'REJECTED');
  for (const s of ['Inviato', null, 'NonConsegnato', 'DecorrenzaTermini', 'Sconosciuto']) {
    assert.equal(statusOfState(s), 'SENT', String(s));
  }
});

test('106: нов опит само след отказ, грешка на проверката или неуспех', () => {
  assert.deepEqual([...RESENDABLE].sort(), ['FAILED', 'INVALID', 'REJECTED']);
  // Ръчната отметка е заключена само докато опитът е в ход или фактурата е стигнала до SdI през Rotta.
  assert.deepEqual([...SDI_MANAGED].sort(), ['DELIVERED', 'NOT_DELIVERABLE', 'QUEUED', 'SENT']);
});

test('106: отказ 00404 — фактурата вече е при SdI по друг канал (издадена), не „неиздадена“', () => {
  assert.equal(rejectedStatus([{ code: '00404', description: 'Fattura duplicata' }]), 'DUPLICATE');
  assert.equal(
    rejectedStatus([
      { code: '00305', description: 'IdFiscaleIVA' },
      { code: '00404', description: 'Fattura duplicata' },
    ]),
    'DUPLICATE',
  );
  assert.equal(rejectedStatus([{ code: '00305', description: 'IdFiscaleIVA' }]), 'REJECTED');
  assert.equal(rejectedStatus([]), 'REJECTED');
});

test('106: повторите при мрежа и 5xx са под 24 часа (ключът за идемпотентност)', () => {
  const delays = [1, 2, 3, 4, 5].map((n) => sendRetryDelayMs(n));
  assert.deepEqual(delays, [MIN, 5 * MIN, 30 * MIN, 2 * H, 6 * H]);
  assert.equal(sendRetryDelayMs(6), null);
  const total = delays.reduce<number>((a, b) => a + (b ?? 0), 0);
  assert.ok(total < 24 * H);
});

test('106: проверката на резултата — 10 min, 30 min, 6 h, после спира след 15 дни', () => {
  assert.equal(nextCheckDelayMs(0), 10 * MIN);
  assert.equal(nextCheckDelayMs(2 * H - 1), 10 * MIN);
  assert.equal(nextCheckDelayMs(2 * H), 30 * MIN);
  assert.equal(nextCheckDelayMs(48 * H - 1), 30 * MIN);
  assert.equal(nextCheckDelayMs(48 * H), 6 * H);
  assert.equal(nextCheckDelayMs(15 * 24 * H - 1), 6 * H);
  assert.equal(nextCheckDelayMs(15 * 24 * H), null);
});

const XML =
  '<?xml version="1.0" encoding="UTF-8"?><p:FatturaElettronica><FatturaElettronicaHeader>' +
  '<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdTrasmittente>' +
  '<ProgressivoInvio>0000A</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione>' +
  '</DatiTrasmissione></FatturaElettronicaHeader><Numero>7/2026</Numero></p:FatturaElettronica>';

test('106: нов опит сменя само ProgressivoInvio; номерът и останалото са същите', () => {
  const next = withProgressivo(XML, '0000B');
  assert.equal(next, XML.replace('<ProgressivoInvio>0000A<', '<ProgressivoInvio>0000B<'));
  assert.match(next, /<Numero>7\/2026<\/Numero>/);
  assert.throws(() =>
    withProgressivo(XML.replace(/<ProgressivoInvio>.*?<\/ProgressivoInvio>/, ''), 'X'),
  );
  assert.throws(() => withProgressivo(XML + XML, '0000B'));
  assert.throws(() => withProgressivo(XML, '<x>'));
});

test('106: името на файла следва новия ProgressivoInvio', () => {
  assert.equal(
    renameWithProgressivo('IT01234567890_0000A.xml', '0000B'),
    'IT01234567890_0000B.xml',
  );
  assert.throws(() => renameWithProgressivo('fattura.xml', '0000B'));
});

test('106: отговорът на POST /send — какво е окончателно и какво се опитва пак', () => {
  assert.deepEqual(classifySend(201, { id: 42, file_name: 'IT1_0000A.xml' }), {
    kind: 'sent',
    remoteId: 42,
  });
  assert.deepEqual(classifySend(201, { file_name: 'x' }), { kind: 'retry', error: 'RESPONSE' });
  assert.deepEqual(
    classifySend(422, {
      title: 'Validation',
      errors: [{ code: '00305', description: 'IdFiscale' }],
    }),
    { kind: 'invalid', errors: [{ code: '00305', description: 'IdFiscale' }] },
  );
  assert.deepEqual(classifySend(400, { code: 'company_already_registered' }), {
    kind: 'failed',
    error: 'COMPANY_ELSEWHERE',
  });
  assert.deepEqual(classifySend(400, { title: 'Bad' }), { kind: 'failed', error: 'REQUEST' });
  assert.deepEqual(classifySend(401, null), { kind: 'failed', error: 'KEY' });
  assert.deepEqual(classifySend(403, { code: 'usage_limit_exceeded' }), {
    kind: 'failed',
    error: 'USAGE_LIMIT',
  });
  assert.deepEqual(classifySend(403, { title: 'Forbidden' }), { kind: 'failed', error: 'KEY' });
  assert.deepEqual(classifySend(409, null), { kind: 'retry', error: 'CONFLICT' });
  assert.deepEqual(classifySend(429, null), { kind: 'retry', error: 'RATE' });
  assert.deepEqual(classifySend(503, null), { kind: 'retry', error: 'SERVER' });
  assert.deepEqual(classifySend('network', null), { kind: 'retry', error: 'NETWORK' });
});

test('106: грешките — код и описание, до 20, по 500 знака; форматът на проверката също', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({
    code: `0${i}`,
    description: 'x'.repeat(900),
  }));
  const out = sdiErrors(many);
  assert.equal(out.length, 20);
  assert.equal(out[0]!.description.length, 500);
  assert.deepEqual(
    sdiErrors({ errors: { Numero: ['manca', 'troppo lungo'] }, detail: 'Invalid' }),
    [
      { code: 'Numero', description: 'manca' },
      { code: 'Numero', description: 'troppo lungo' },
    ],
  );
  assert.deepEqual(sdiErrors({ detail: 'Fattura non valida' }), [
    { code: '', description: 'Fattura non valida' },
  ]);
  assert.deepEqual(sdiErrors('<html>'), []);
  assert.deepEqual(sdiErrors([{ code: 5, hint: 'x' }, 'testo']), []);
});

test('106: id на Invoicetronic е int32 (OpenAPI) — по-голямо е грешен отговор, не запис', () => {
  assert.equal(MAX_REMOTE_ID, 2_147_483_647);
  assert.deepEqual(classifySend(201, { id: MAX_REMOTE_ID }), {
    kind: 'sent',
    remoteId: MAX_REMOTE_ID,
  });
  assert.deepEqual(classifySend(201, { id: MAX_REMOTE_ID + 1 }), {
    kind: 'retry',
    error: 'RESPONSE',
  });
});

test('106: след изчерпаните повтори — до 4 търсения по името през 6 h, после край', () => {
  assert.equal(SEND_TRIES, 6);
  assert.equal(sendRetryDelayMs(SEND_TRIES), null);
  assert.equal(searchRetryDelayMs(SEND_TRIES + 1), 6 * H);
  assert.equal(searchRetryDelayMs(SEND_TRIES + 3), 6 * H);
  assert.equal(searchRetryDelayMs(SEND_TRIES + 4), null);
});

test('106: ръчната отметка е заключена само докато SdI движи състоянието', () => {
  const at = new Date();
  assert.equal(locksManualMark({ status: 'QUEUED', nextAttemptAt: at }), true);
  assert.equal(locksManualMark({ status: 'SENT', nextAttemptAt: at }), true);
  // Проверката е спряла (ключ, 15 дни): човекът записва видяното в Invoicetronic.
  assert.equal(locksManualMark({ status: 'SENT', nextAttemptAt: null }), false);
  assert.equal(locksManualMark({ status: 'DELIVERED', nextAttemptAt: null }), true);
  assert.equal(locksManualMark({ status: 'NOT_DELIVERABLE', nextAttemptAt: null }), true);
  for (const status of ['REJECTED', 'DUPLICATE', 'INVALID', 'FAILED'] as const) {
    assert.equal(locksManualMark({ status, nextAttemptAt: null }), false);
  }
});
