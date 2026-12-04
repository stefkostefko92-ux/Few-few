import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isIban,
  isItalianTaxCode,
  isProvinceCode,
  isItalianPostalCode,
  isVatNumber,
} from '../src/domain/italy.js';

/** Данните на превозвача (SPEC инв. 70): контролните знаци хващат грешка при писане преди фактурата. */

test('IBAN: контролните цифри (ISO 13616 mod 97) и дължината по държава', () => {
  assert.equal(isIban('IT60X0542811101000000123456'), true);
  assert.equal(isIban('GB82WEST12345698765432'), true);
  assert.equal(isIban('IT60X0542811101000000123457'), false, 'сгрешена цифра');
  assert.equal(isIban('IT0202020202020202020'), false, 'италиански IBAN е 27 знака');
  assert.equal(isIban('XX00'), false);
});

test('Codice fiscale: 11 цифри с контролна цифра (фирма) или 16 знака с контролна буква (лице)', () => {
  assert.equal(isItalianTaxCode('00743110157'), true);
  assert.equal(isItalianTaxCode('01114601006'), true);
  assert.equal(isItalianTaxCode('RSSMRA85T10A562S'), true);
  assert.equal(isItalianTaxCode('RSSMRA85T10A562T'), false, 'грешна контролна буква');
  assert.equal(isItalianTaxCode('12345678901'), false, 'грешна контролна цифра');
  assert.equal(isItalianTaxCode('0202020202'), false, '10 цифри');
});

test('Провинцията е сиглата (MI), CAP — 5 цифри', () => {
  assert.equal(isProvinceCode('MI'), true);
  assert.equal(isProvinceCode('MILANO'), false);
  assert.equal(isItalianPostalCode('20009'), true);
  assert.equal(isItalianPostalCode('2009'), false);
});

test('M24: P.IVA на клиент — в Италия 11 цифри с контролна цифра, „IT“ отпред по избор; в чужбина — само формата', () => {
  assert.equal(isVatNumber('00743110157', 'IT'), true);
  assert.equal(isVatNumber('IT 00743110157', 'IT'), true);
  assert.equal(isVatNumber('it00743110157', 'IT'), true);
  assert.equal(isVatNumber('00743110158', 'IT'), false, 'грешна контролна цифра');
  assert.equal(isVatNumber('0074311015', 'IT'), false, '10 цифри');
  assert.equal(isVatNumber('DE123456789', 'IT'), false, 'чужд номер при държава IT');
  assert.equal(isVatNumber('DE123456789', 'DE'), true);
  assert.equal(isVatNumber('BG 175074752', 'BG'), true);
  assert.equal(isVatNumber('Ä!', 'DE'), false);
});
