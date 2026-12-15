import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyzePdfSignatures } from '../src/verification/pdf-signature.js';

/**
 * SPEC 104: подписът в PDF е сигнал за проверяващия — кой е подписал, за коя фирма (NTRBG-ЕИК), дали
 * подписът е математически верен и дали файлът не е променян след подписа. ЕГН от сертификата (PNOBG-…)
 * не излиза навън — само видът на идентификатора. Тестовите файлове са с измислен сертификат
 * (tests/fixtures/verification/README.md).
 */
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/verification/${name}`, import.meta.url));

test('подписан PDF (RSA): подписващият, ЕИК от сертификата, верен подпис върху целия файл', () => {
  const result = analyzePdfSignatures(fixture('signed-rsa.pdf'));
  assert.equal(result.problem, undefined);
  assert.equal(result.signatures.length, 1);
  const [sig] = result.signatures;
  assert.equal(sig!.signerName, 'Иван Тестов Петров');
  assert.equal(sig!.organization, 'Пекарна Зора ЕООД');
  assert.equal(sig!.organizationEik, '131063188');
  assert.equal(sig!.personalIdKind, 'PNOBG');
  assert.equal(sig!.digestOk, true);
  assert.equal(sig!.signatureOk, true);
  assert.equal(sig!.coversWholeFile, true);
  assert.ok(sig!.signedAt, 'времето на подписа');
  // Тестовият сертификат е самоподписан — проверяващият вижда червено (не е КЕП).
  assert.equal(sig!.selfSigned, true);
});

test('подписан PDF (ECDSA P-256) — също се проверява', () => {
  const [sig] = analyzePdfSignatures(fixture('signed-ec.pdf')).signatures;
  assert.equal(sig!.signatureOk, true);
  assert.equal(sig!.digestOk, true);
});

test('ЕГН от сертификата никога не излиза — нито в полетата, нито в JSON-а', () => {
  const json = JSON.stringify(analyzePdfSignatures(fixture('signed-rsa.pdf')));
  assert.doesNotMatch(json, /PNOBG-\d/);
  assert.doesNotMatch(json, /0000000000/);
});

test('променено съдържание след подписа → отпечатъкът не съвпада', () => {
  const [sig] = analyzePdfSignatures(fixture('signed-tampered.pdf')).signatures;
  assert.equal(sig!.digestOk, false);
});

test('дописано след подписа → подписът не обхваща целия файл', () => {
  const [sig] = analyzePdfSignatures(fixture('signed-appended.pdf')).signatures;
  assert.equal(sig!.signatureOk, true);
  assert.equal(sig!.coversWholeFile, false);
});

test('PDF без подпис, не-PDF и боклук — без хвърляне', () => {
  assert.equal(analyzePdfSignatures(fixture('unsigned.pdf')).problem, 'noSignature');
  assert.equal(analyzePdfSignatures(Buffer.from('not a pdf')).problem, 'notPdf');
  const junk = Buffer.concat([
    Buffer.from('%PDF-1.7\n/ByteRange [0 10 20 5] /Contents <3082ffff0000>\n', 'latin1'),
  ]);
  const result = analyzePdfSignatures(junk);
  assert.equal(result.signatures.length, 1);
  assert.equal(result.signatures[0]!.signatureOk, false);
  assert.equal(result.signatures[0]!.readable, false);
});

test('невъзможен ByteRange (извън файла) не чете извън буфера', () => {
  const evil = Buffer.from(
    '%PDF-1.7\n/ByteRange [0 999999 9999999 999999] /Contents <00>\n',
    'latin1',
  );
  const result = analyzePdfSignatures(evil);
  assert.equal(result.signatures[0]!.readable, false);
});
