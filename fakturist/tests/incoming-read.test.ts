import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, toCii, toUbl } from '../src/einvoice/index.js';
import { toPlain } from '../src/einvoice/decimal.js';
import { checkIncoming, IncomingError, parseIncoming } from '../src/incoming/check.js';
import { SAMPLES } from './fixtures/einvoice-samples.js';

/**
 * SPEC 55: обратен ход — всяка официална проба, сериализирана от ядрото като UBL и CII, се разчита до
 * същия документ: номер, дати, страни, редове и същите изчислени суми, без фатални грешки.
 */
for (const [name, input] of Object.entries(SAMPLES)) {
  for (const [format, write] of [
    ['UBL', toUbl],
    ['CII', toCii],
  ] as const) {
    test(`${name} · ${format}: разчита се до същия документ`, () => {
      const calc = calculate(input);
      const result = checkIncoming(write(input, calc, 'en16931', 'подпис'));
      assert.equal(result.format, format);
      assert.ok(result.parsed, JSON.stringify(result.issues));
      const fatal = result.issues.filter((i) => i.severity === 'fatal');
      assert.deepEqual(fatal, [], `${name} ${format}`);
      const back = result.parsed;
      assert.equal(back.number, input.number);
      assert.equal(back.issueDate, input.issueDate);
      assert.equal(back.typeCode, input.typeCode);
      assert.equal(back.currency, input.currency);
      assert.equal(back.dueDate, input.dueDate);
      assert.equal(back.seller.name, input.seller.name);
      assert.equal(back.seller.legalId, input.seller.legalId);
      assert.equal(back.buyer.name, input.buyer.name);
      assert.equal(back.lines.length, input.lines.length);
      assert.equal(back.payment?.accountId, input.payment?.accountId);
      const again = calculate(back);
      assert.equal(toPlain(again.totals.payable), toPlain(calc.totals.payable));
      assert.equal(toPlain(again.totals.vat), toPlain(calc.totals.vat));
    });
  }
}

test('подправена обща сума → грешка TOTALS; DTD и не-фактура → отказ', () => {
  const input = SAMPLES.domestic;
  const xml = toUbl(input, calculate(input));
  const forged = xml.replace(
    /<cbc:PayableAmount currencyID="EUR">[^<]+<\/cbc:PayableAmount>/,
    '<cbc:PayableAmount currencyID="EUR">1.00</cbc:PayableAmount>',
  );
  const result = checkIncoming(forged);
  assert.ok(result.issues.some((i) => i.rule === 'TOTALS' && i.path === 'BT-115'));
  assert.throws(
    () => checkIncoming('<!DOCTYPE x [<!ENTITY a "b">]><Invoice/>'),
    (e: unknown) => e instanceof IncomingError && e.code === 'dtd',
  );
  assert.throws(
    () => checkIncoming('<Order><ID>1</ID></Order>'),
    (e: unknown) => e instanceof IncomingError && e.code === 'notInvoice',
  );
  assert.throws(
    () => checkIncoming('<Invoice><ID>1</Invoice>'),
    (e: unknown) => e instanceof IncomingError && e.code === 'xml',
  );
});

test('само разчитане (за дневника): същият вход като пълната проверка; счупен файл — null, не грешка', () => {
  for (const input of Object.values(SAMPLES)) {
    for (const write of [toUbl, toCii]) {
      const xml = write(input, calculate(input), 'en16931', 'подпис');
      assert.deepEqual(parseIncoming(xml), checkIncoming(xml).parsed);
    }
  }
  assert.equal(parseIncoming('<не е xml'), null);
  assert.equal(parseIncoming('<?xml version="1.0"?><Order/>'), null);
});

/** Одитът от 22.12.2026 (№18–21): валиден чужд файл, който четецът отказваше. */
const DOMESTIC = toUbl(SAMPLES.domestic, calculate(SAMPLES.domestic));
const fatal = (xml: string) =>
  checkIncoming(xml).issues.filter((i) => i.severity === 'fatal' && i.rule !== 'TOTALS');

test('одит №18: дата с часова зона („2026-11-12+02:00“) е валидна xs:date', () => {
  const result = checkIncoming(
    DOMESTIC.replace(
      /(<cbc:(?:IssueDate|DueDate|TaxPointDate|ActualDeliveryDate)>)([^<]+)</g,
      '$1$2+02:00<',
    ),
  );
  assert.equal(result.parsed?.issueDate, SAMPLES.domestic.issueDate, JSON.stringify(result.issues));
  assert.equal(result.parsed?.dueDate, SAMPLES.domestic.dueDate);
});

test('одит №19: единична цена с 8 знака след запетаята — сумата на реда е точна', () => {
  const input = {
    ...SAMPLES.domestic,
    allowanceCharges: [],
    lines: [
      { ...SAMPLES.domestic.lines[0]!, quantity: '1000', netPrice: '1.12', allowanceCharges: [] },
    ],
  };
  for (const [write, price] of [
    [toUbl, /(<cbc:PriceAmount[^>]*>)1\.12</],
    [toCii, /(<ram:NetPriceProductTradePrice>\s*<ram:ChargeAmount[^>]*>)1\.12</],
  ] as const) {
    const xml = write(input, calculate(input)).replace(price, '$11.12345678<');
    assert.match(xml, /1\.12345678/);
    const result = checkIncoming(xml);
    assert.ok(result.parsed, JSON.stringify(result.issues));
    // 1000 × 1.12345678 = 1123.45678 → 1123.46
    assert.equal(toPlain(calculate(result.parsed).totals.lineExtension), '1123.46');
  }
});

test('одит №20: препратка към кредитно известие (CreditNoteDocumentReference) се чете', () => {
  const reference =
    '<cac:BillingReference><cac:CreditNoteDocumentReference><cbc:ID>0000000005</cbc:ID><cbc:IssueDate>2026-11-01</cbc:IssueDate></cac:CreditNoteDocumentReference></cac:BillingReference><cac:BillingReference/>';
  const result = checkIncoming(
    DOMESTIC.replace('<cac:AccountingSupplierParty>', `${reference}<cac:AccountingSupplierParty>`),
  );
  assert.deepEqual(
    result.parsed?.precedingInvoices,
    [{ number: '0000000005', issueDate: '2026-11-01' }],
    JSON.stringify(result.issues),
  );
});

test('одит №21: ChargeIndicator „1“/„0“ е true/false — надбавката не става отстъпка', () => {
  const input = {
    ...SAMPLES.domestic,
    allowanceCharges: [
      { isCharge: true, amount: '10', reason: 'Транспорт', vat: { category: 'S', rate: '20' } },
    ],
  } as typeof SAMPLES.domestic;
  for (const write of [toUbl, toCii]) {
    const xml = write(input, calculate(input))
      .replace(/(Indicator>)true</g, '$11<')
      .replace(/(Indicator>)false</g, '$10<');
    assert.match(xml, /Indicator>1</);
    const result = checkIncoming(xml);
    assert.equal(result.parsed?.allowanceCharges[0]?.isCharge, true);
    assert.deepEqual(
      result.issues.filter((i) => i.rule === 'TOTALS'),
      [],
    );
    assert.deepEqual(fatal(xml), []);
  }
});
