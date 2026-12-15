import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, eikValid, normalizeVat, quote, vatRoute } from '../src/billing/quote.js';

/** ДДС режимът и сумите (SPEC инв. 66). */

test('режимът по номера: и двата пътя минават през VIES; Северна Ирландия и извън ЕС не се продават', () => {
  assert.equal(vatRoute('IT01234567890'), 'EU');
  assert.equal(vatRoute('EL123456789'), 'EU');
  assert.equal(vatRoute('BG208725180'), 'BG');
  assert.equal(vatRoute('BG12'), 'UNSUPPORTED');
  // XI is Northern Ireland: in the EU VAT area for goods only, not for services.
  assert.equal(vatRoute('XI123456789'), 'UNSUPPORTED');
  assert.equal(vatRoute('CHE123456789'), 'UNSUPPORTED');
  assert.equal(vatRoute('GB123456789'), 'UNSUPPORTED');
  assert.equal(vatRoute('01234567890'), 'UNSUPPORTED');
  // A Bulgarian company without VAT registration buys with its EIK (owner, 2026-12-02).
  assert.equal(vatRoute('208725180'), 'BG');
  assert.equal(vatRoute('123456786'), 'BG');
  assert.equal(vatRoute('123456789'), 'UNSUPPORTED', 'грешна контролна цифра');
  assert.equal(normalizeVat(' it 0123.4567-890 '), 'IT01234567890');
});

test('ЕИК: контролната цифра на 9-цифрения (реални номера); 13-цифреният — по първите 9', () => {
  for (const eik of ['208725180', '000695406', '000694749']) assert.ok(eikValid(eik), eik);
  assert.ok(!eikValid('208725181'));
  assert.ok(!eikValid('12345678'));
  assert.ok(eikValid('2087251800001'));
  assert.ok(!eikValid('2087251810001'));
});

test('сумите — цели центове, 20 % с математическо закръгляне', () => {
  assert.deepEqual(quote(99_000, 'REVERSE_CHARGE'), {
    netCents: 99_000,
    vatCents: 0,
    totalCents: 99_000,
    regime: 'REVERSE_CHARGE',
  });
  assert.deepEqual(quote(99_000, 'BG_VAT'), {
    netCents: 99_000,
    vatCents: 19_800,
    totalCents: 118_800,
    regime: 'BG_VAT',
  });
  assert.equal(quote(2, 'BG_VAT').vatCents, 0, '0,4 цента → 0');
  assert.equal(quote(3, 'BG_VAT').vatCents, 1, '0,6 цента → 1');
  assert.throws(() => quote(1.5, 'BG_VAT'));
});

test('периодът — календарни месеци, краят на месеца се пази', () => {
  assert.equal(
    addMonths(new Date('2026-01-31T10:00:00Z'), 1).toISOString(),
    '2026-02-28T10:00:00.000Z',
  );
  assert.equal(
    addMonths(new Date('2026-12-02T10:00:00Z'), 12).toISOString(),
    '2027-12-02T10:00:00.000Z',
  );
  assert.equal(
    addMonths(new Date('2028-02-29T00:00:00Z'), 12).toISOString(),
    '2029-02-28T00:00:00.000Z',
  );
});
