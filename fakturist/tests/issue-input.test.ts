import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEInvoice, InvoiceInputSchema, IssueInputSchema } from '../src/einvoice/index.js';
import { inputIssueMessage } from '../src/einvoice/input-messages.js';
import { domestic } from './fixtures/einvoice-samples.js';

/**
 * Проверките само при издаване (одитът от 22.12.2026): несъществуваща дата или държава не влиза в документ,
 * а вече издаденото се чете както преди — `InvoiceInputSchema` остава непроменена.
 */
const paths = (raw: unknown): string[] => {
  const parsed = IssueInputSchema.safeParse(raw);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
};

test('несъществуваща дата не се издава — в нито едно поле с дата', () => {
  for (const day of ['2026-02-30', '2026-04-31', '2027-02-29']) {
    assert.deepEqual(paths({ ...domestic, issueDate: day }), ['issueDate'], day);
  }
  const bad = '2026-02-30';
  assert.deepEqual(paths({ ...domestic, taxPointDate: bad }), ['taxPointDate']);
  assert.deepEqual(paths({ ...domestic, dueDate: bad }), ['dueDate']);
  assert.deepEqual(paths({ ...domestic, delivery: { date: bad } }), ['delivery.date']);
  assert.deepEqual(paths({ ...domestic, invoicingPeriod: { start: bad, end: bad } }), [
    'invoicingPeriod.start',
    'invoicingPeriod.end',
  ]);
  assert.deepEqual(
    paths({ ...domestic, precedingInvoices: [{ number: '0000000001', issueDate: bad }] }),
    ['precedingInvoices.0.issueDate'],
  );
  const lines = [{ ...domestic.lines[0]!, period: { start: bad } }];
  assert.deepEqual(paths({ ...domestic, lines }), ['lines.0.period.start']);
  assert.deepEqual(paths({ ...domestic, issueDate: '2028-02-29' }), []);
});

test('издаденото преди проверката продължава да се чете', () => {
  assert.ok(InvoiceInputSchema.safeParse({ ...domestic, issueDate: '2026-02-30' }).success);
  const buyer = {
    ...domestic.buyer,
    address: { ...domestic.buyer.address, countryCode: 'UK' },
  };
  assert.ok(InvoiceInputSchema.safeParse({ ...domestic, buyer }).success);
});

test('държавата е от ISO 3166-1 (и XI); изтегленият или несъществуващ код не се издава', () => {
  const withCountry = (countryCode: string) => ({
    ...domestic,
    buyer: { ...domestic.buyer, address: { ...domestic.buyer.address, countryCode } },
  });
  for (const code of ['UK', 'SU', 'YU', 'DD', 'AN', 'XK', 'AC', 'IC']) {
    assert.deepEqual(paths(withCountry(code)), ['buyer.address.countryCode'], code);
  }
  for (const code of ['BG', 'GB', 'XI', 'GR', 'US', 'CW', 'SS', 'AX']) {
    assert.deepEqual(paths(withCountry(code)), [], code);
  }
});

test('съобщенията на zod са разбираеми на двата езика — без „Invalid input“ и пътища', () => {
  const messages = (raw: unknown) => {
    const parsed = IssueInputSchema.safeParse(raw);
    assert.equal(parsed.success, false);
    return parsed.error!.issues.map(inputIssueMessage);
  };
  const line = domestic.lines[0]!;
  const missing = messages({ ...domestic, lines: [{ ...line, quantity: undefined }] });
  assert.deepEqual(missing, [{ bg: 'Полето е задължително', en: 'This field is required' }]);
  const blank = messages({ ...domestic, buyer: { ...domestic.buyer, name: '  ' } });
  assert.deepEqual(blank, [{ bg: 'Полето е задължително', en: 'This field is required' }]);
  const long = messages({ ...domestic, buyer: { ...domestic.buyer, name: 'я'.repeat(201) } });
  assert.deepEqual(long, [{ bg: 'До 200 знака', en: 'Up to 200 characters' }]);
  const digits = messages({ ...domestic, lines: [{ ...line, netPrice: '1.1234567' }] });
  assert.deepEqual(digits, [
    { bg: 'До 6 знака след запетаята', en: 'Up to 6 digits after the decimal point' },
  ]);
  const none = messages({ ...domestic, lines: [] });
  assert.deepEqual(none, [{ bg: 'Добавете поне един ред', en: 'Add at least one line' }]);
  const means = messages({ ...domestic, payment: { meansCode: '999' } });
  assert.deepEqual(means, [
    { bg: 'Изберете стойност от списъка', en: 'Choose a value from the list' },
  ]);
  for (const m of [...missing, ...blank, ...long, ...digits, ...none, ...means]) {
    assert.doesNotMatch(m.bg, /[A-Za-z]{3}/, m.bg);
    assert.doesNotMatch(m.en, /[А-Яа-я]/, m.en);
  }
});

test('buildEInvoice връща преведените съобщения, не суровия текст на zod', () => {
  const built = buildEInvoice({ ...domestic, buyer: { ...domestic.buyer, name: undefined } });
  assert.equal(built.ok, false);
  assert.deepEqual(built.issues[0]!.message, {
    bg: 'Полето е задължително',
    en: 'This field is required',
  });
});
