import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formToIssueRequest } from '../src/documents/form.js';
import { inputToFormValues, lostInForm } from '../src/documents/form-values.js';
import { issueField } from '../src/documents/issue-fields.js';
import { IssueRequestSchema } from '../src/documents/issue.js';
import { calculate, InvoiceInputSchema } from '../src/einvoice/index.js';
import { toPlain } from '../src/einvoice/decimal.js';
import { domestic, SAMPLES } from './fixtures/einvoice-samples.js';

const form = {
  seriesId: 'cmabcdefghijklmnopqrstuv',
  typeCode: '380',
  issueDate: '2026-11-12',
  taxPointDate: '2026-11-12',
  dueDate: '2026-11-26',
  currency: 'eur',
  buyer: {
    name: 'Клиент ООД',
    legalId: '131063188',
    vatId: 'bg 131063188',
    street: 'бул. „Витоша“ 1',
    city: 'София',
    postalCode: '1000',
    countryCode: 'bg',
  },
  payment: { meansCode: '30', accountId: 'BG80 BNBG 9661 1020 3456 78', bic: 'bnbgbgsd' },
  lines: [
    {
      name: 'Услуга',
      quantity: '2',
      unitCode: 'HUR',
      netPrice: '45,50',
      category: 'S',
      rate: '20',
      discount: '',
    },
    { name: '', quantity: '', netPrice: '' },
    {
      name: 'Книга',
      quantity: '1',
      unitCode: 'H87',
      netPrice: '10',
      category: 'S',
      rate: '9',
      discount: '5',
    },
  ],
};

test('формата става валиден вход: запетая → точка, празни редове изпадат, номериране от 1', () => {
  const request = formToIssueRequest(form);
  const parsed = IssueRequestSchema.safeParse(request);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  const data = parsed.data!;
  assert.equal(data.lines.length, 2);
  assert.equal(data.lines[0]!.netPrice, '45.50');
  assert.equal(data.lines[1]!.id, '2');
  assert.deepEqual(data.lines[1]!.allowanceCharges[0], {
    isCharge: false,
    percent: '5',
    reason: 'Отстъпка',
  });
  assert.equal(data.buyer.vatId, 'BG131063188');
  assert.equal(data.payment?.accountId, 'BG80BNBG96611020345678');
  assert.equal(data.currency, 'EUR');
});

test('формата не носи доставчик и номер — те идват от сървъра', () => {
  const request = formToIssueRequest({ ...form, number: '9999999999', seller: { name: 'Чужда' } });
  assert.equal('number' in request, false);
  assert.equal('seller' in request, false);
});

const issuePaths = (body: unknown): string[] => {
  const parsed = IssueRequestSchema.safeParse(formToIssueRequest(body));
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

test('наполовина попълнен ред не изчезва: грешка в полето, вместо фактура с по-малка сума', () => {
  const lines = [form.lines[0], { name: '', quantity: '2', netPrice: '500', category: 'S' }];
  assert.deepEqual(issuePaths({ ...form, lines }), ['lines.1.name']);
  const priceOnly = [form.lines[0], { name: 'Монтаж', quantity: '', netPrice: '80' }];
  assert.deepEqual(issuePaths({ ...form, lines: priceOnly }), ['lines.1.quantity']);
  // Ред само с избраните по подразбиране мярка, категория и ставка е празен.
  const blank = [form.lines[0], { name: ' ', unitCode: 'C62', category: 'S', rate: '20' }];
  assert.deepEqual(issuePaths({ ...form, lines: blank }), []);
});

test('наполовина попълнените двойки също са грешка, не мълчаливо пропускане', () => {
  assert.deepEqual(issuePaths({ ...form, exemption: { reason: 'чл. 28 ЗДДС' } }), [
    'vatExemptions.0.category',
  ]);
  const buyer = { ...form.buyer, eValue: 'BG131063188' };
  assert.deepEqual(issuePaths({ ...form, buyer }), ['buyer.electronicAddress.scheme']);
  assert.deepEqual(issuePaths({ ...form, preceding: { issueDate: '2026-11-01' } }), [
    'precedingInvoices.0.number',
  ]);
});

test('доставката (ВОД): адресът е този на получателя, ако е празен', () => {
  const buyer = { ...form.buyer, countryCode: 'IT', city: 'Milano', street: 'Via Roma 1' };
  const request = formToIssueRequest({
    ...form,
    buyer,
    delivery: { date: '2026-11-12', countryCode: 'it' },
  }) as { delivery: unknown };
  assert.deepEqual(request.delivery, {
    date: '2026-11-12',
    address: { street: 'Via Roma 1', city: 'Milano', postalCode: '1000', countryCode: 'IT' },
  });
  // Друга държава от тази на получателя — адресът се пише, не се взема чужд.
  const other = { ...form, buyer, delivery: { date: '2026-11-12', countryCode: 'DE' } };
  assert.deepEqual(issuePaths(other), ['delivery.address.street', 'delivery.address.city']);
  assert.equal('delivery' in formToIssueRequest(form), true);
  assert.equal(formToIssueRequest(form)['delivery'], undefined);
});

test('обратен ход през формата: същата сума и данни, или изрично казано кое се губи', () => {
  for (const [name, sample] of Object.entries(SAMPLES)) {
    const values = inputToFormValues(sample);
    const lost = lostInForm(sample);
    const back = InvoiceInputSchema.safeParse({
      ...formToIssueRequest({ ...values, issueDate: sample.issueDate }),
      number: sample.number,
      seller: sample.seller,
    });
    assert.ok(back.success, `${name}: ${JSON.stringify(back.error?.issues)}`);
    const before = toPlain(calculate(sample).totals.payable);
    const after = toPlain(calculate(back.data!).totals.payable);
    if (lost.length === 0) assert.equal(after, before, name);
  }
});

test('загубеното при пренасяне е назовано поле по поле', () => {
  const line = { ...domestic.lines[0]!, allowanceCharges: [], description: undefined };
  const payment = { meansCode: '30', accountId: 'BG80BNBG96611020345678', bic: 'BNBGBGSD' };
  const plain = { ...domestic, payment, allowanceCharges: [], notes: [], lines: [line] };
  const lost = (change: object) => lostInForm({ ...plain, ...change });
  assert.deepEqual(lost({ allowanceCharges: domestic.allowanceCharges }), ['documentAllowances']);
  assert.deepEqual(lost({ prepaidAmount: '5.00' }), ['prepaidAmount']);
  assert.deepEqual(lost({ notes: ['първа', 'втора'] }), ['otherNotes']);
  assert.deepEqual(lost({ notes: ['само една'] }), []);
  assert.deepEqual(lost({ contractReference: 'Д-1' }), ['contractReference']);
  assert.deepEqual(lost({ invoicingPeriod: { start: '2026-11-01' } }), ['invoicingPeriod']);
  assert.deepEqual(lost({ lines: [{ ...line, description: 'дълго' }] }), ['description']);
  assert.deepEqual(lost({ lines: [{ ...line, priceBaseQuantity: '100' }] }), ['priceBaseQuantity']);
  const amount = [{ isCharge: false, amount: '3.00' }];
  assert.deepEqual(lost({ lines: [{ ...line, allowanceCharges: amount }] }), [
    'lineAmountDiscount',
  ]);
  const two = [
    { category: 'E', reason: 'а' },
    { category: 'Z', reason: 'б' },
  ];
  assert.deepEqual(lost({ vatExemptions: two }), ['moreExemptions']);
});

test('грешката сочи полето и реда така, както ги вижда човекът', () => {
  const body = { ...form, lines: [form.lines[0], form.lines[1], { name: 'Книга' }] };
  // Втората непразна стока е на третия ред във формата.
  assert.deepEqual(issueField('lines.1.quantity', body), {
    labelKey: 'app.doc.quantity',
    row: 3,
    field: 'lines[2][quantity]',
  });
  assert.deepEqual(issueField('buyer.address.countryCode', body), {
    labelKey: 'app.doc.country',
    row: null,
    field: 'buyer[countryCode]',
  });
  assert.deepEqual(issueField('непознат.път', body), { labelKey: null, row: null, field: null });
});
