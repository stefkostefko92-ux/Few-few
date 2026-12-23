import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, type InvoiceInput } from '../src/einvoice/index.js';
import { futureIssueDate, issueChecks } from '../src/documents/issue-checks.js';
import { sameBuyer } from '../src/documents/same-buyer.js';
import { creditNote, domestic, reverseCharge } from './fixtures/einvoice-samples.js';

/** Проверките на издателя над EN 16931 — грешки, които после не се поправят (одитът от 22.12.2026). */
const found = (input: InvoiceInput) =>
  issueChecks(input, calculate(input)).map((i) => `${i.rule}:${i.severity}`);
const withLine = (input: InvoiceInput, change: Partial<InvoiceInput['lines'][number]>) => ({
  ...input,
  allowanceCharges: [],
  lines: [{ ...input.lines[0]!, ...change }],
});

test('редовните документи минават без забележки', () => {
  assert.deepEqual(found(domestic), []);
  assert.deepEqual(found(creditNote), []);
  assert.deepEqual(found(reverseCharge), []);
});

test('дата на издаване в бъдещето се отказва; днес и минала — не', () => {
  assert.equal(futureIssueDate('2026-12-24', '2026-12-23')?.rule, 'BG-DATE');
  assert.equal(futureIssueDate('2026-12-24', '2026-12-23')?.path, 'issueDate');
  assert.equal(futureIssueDate('2026-12-23', '2026-12-23'), null);
  assert.equal(futureIssueDate('2026-12-20', '2026-12-23'), null);
});

test('падеж преди издаването и данъчното събитие — предупреждение', () => {
  assert.deepEqual(found({ ...domestic, dueDate: '2026-11-09' }), ['BG-DUE:warning']);
  // Платено на данъчното събитие, фактурата е до 5 дни по-късно — редовно.
  assert.deepEqual(found({ ...domestic, dueDate: '2026-11-10' }), []);
});

test('ставка извън 20 и 9 % към получател в България се отказва; към чужбина (OSS) — не', () => {
  const vat = { category: 'S' as const, rate: '2' };
  assert.deepEqual(found(withLine(domestic, { vat })), ['BG-RATE:fatal']);
  assert.deepEqual(found(withLine(domestic, { vat: { category: 'S', rate: '20.00' } })), []);
  const abroad = { ...domestic.buyer, address: { ...domestic.buyer.address, countryCode: 'DE' } };
  const german = { ...withLine(domestic, { vat: { category: 'S', rate: '19' } }), buyer: abroad };
  assert.deepEqual(found(german), []);
});

test('кредитно известие с отрицателна основа се отказва — сумите се въвеждат с плюс', () => {
  assert.deepEqual(found(withLine(creditNote, { quantity: '-1' })), ['BG-SIGN:fatal']);
});

test('сума над тавана на записа се отказва с обяснение, не с грешка от базата', () => {
  const huge = withLine(domestic, { quantity: '999999999999', netPrice: '999999999999' });
  assert.deepEqual(found(huge), ['BG-MAX:fatal']);
});

test('ВОД към България или с български номер на получателя се отказва', () => {
  const line = { vat: { category: 'K' as const, rate: '0' } };
  const italy = {
    ...withLine(domestic, line),
    buyer: reverseCharge.buyer,
    delivery: { date: '2026-11-10', address: reverseCharge.buyer.address },
  };
  assert.deepEqual(found(italy), []);
  assert.deepEqual(found({ ...italy, buyer: domestic.buyer }), ['BG-ICS:fatal']);
  const home = { date: '2026-11-10', address: domestic.buyer.address };
  assert.deepEqual(found({ ...italy, delivery: home }), ['BG-ICS:fatal']);
});

test('един и същ получател: по ЕИК или ДДС номер, а без тях — по наименование и държава', () => {
  const bg = (legalId?: string, vatId?: string, name = 'Клиент ООД') => ({
    name,
    ...(legalId ? { legalId } : {}),
    ...(vatId ? { vatId } : {}),
    address: { street: 'ул. 1', city: 'София', countryCode: 'BG' },
  });
  assert.equal(sameBuyer(bg('131063188'), bg(undefined, 'BG131063188')), true);
  assert.equal(sameBuyer(bg('131063188'), bg('208725180')), false);
  assert.equal(sameBuyer(bg(undefined, 'DE123456789'), bg(undefined, 'de 123456789')), true);
  assert.equal(sameBuyer(bg(undefined, 'DE123456789'), bg(undefined, 'ATU12345678')), false);
  assert.equal(sameBuyer(bg(undefined, 'DE123456789'), bg('123456789')), false);
  assert.equal(sameBuyer(bg(), bg(undefined, undefined, ' клиент оод ')), true);
  assert.equal(sameBuyer(bg(), bg(undefined, undefined, 'Друг')), false);
  assert.equal(sameBuyer(bg('131063188'), bg()), false);
});
