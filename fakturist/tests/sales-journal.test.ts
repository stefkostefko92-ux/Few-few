import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  salesJournal,
  RECORD_LENGTH,
  ZERO_RATE_SPECIAL,
  type JournalDocument,
} from '../src/export/sales-journal.js';
import { encodeCp1251 } from '../src/export/cp1251.js';
import {
  annex2Part,
  DOMESTIC_REVERSE_163A,
  EU_SERVICES_ART_21_2,
} from '../src/export/journal-format.js';
import {
  creditNote,
  domestic,
  foreignCurrency,
  notRegistered,
  reverseCharge,
  serviceAbroad,
  zeroRated,
} from './fixtures/einvoice-samples.js';

/**
 * PRODAGBI.TXT по Приложение № 12 към чл. 113, ал. 4 ППЗДДС: позициите се броят по дължините и реда на
 * таблицата (сверено с текста на 14.11.2026); windows-1251, CR LF, без разделители.
 */
const decode = (buffer: Buffer) => new TextDecoder('windows-1251').decode(buffer);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function doc(input: unknown, extra: Partial<JournalDocument> = {}): JournalDocument {
  const typed = input as { number: string; typeCode: string; issueDate: string };
  return {
    number: typed.number,
    typeCode: typed.typeCode,
    status: 'ISSUED',
    issueDate: day(typed.issueDate),
    cancelledAt: null,
    input,
    ...extra,
  };
}

/** Поле по позициите от таблицата (от 1, включително). */
const at = (record: string, from: number, to: number) => record.slice(from - 1, to);
const amount = (record: string, index: number) => at(record, 168 + index * 15, 182 + index * 15);

test('фактура в евро: 424 знака + CR LF, полетата на местата си, суми по ставки', () => {
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(domestic)],
  });
  assert.equal(result.records, 1);
  assert.equal(result.file.length, RECORD_LENGTH + 2);
  assert.deepEqual([...result.file.subarray(-2)], [0x0d, 0x0a]);
  const record = decode(result.file).slice(0, RECORD_LENGTH);
  assert.equal(at(record, 1, 15), 'BG208725180    ', '02-00');
  assert.equal(at(record, 16, 21), '202611', '02-01');
  assert.equal(at(record, 22, 25), '   0', '02-02 — без клонове');
  assert.equal(at(record, 26, 40), '1'.padStart(15), '02-03');
  assert.equal(at(record, 41, 42), '01', '02-04 — фактура');
  assert.equal(at(record, 43, 62), '0000000124'.padEnd(20), '02-05');
  assert.equal(at(record, 63, 72), '12/11/2026', '02-06');
  assert.equal(at(record, 73, 87), 'BG131063188    ', '02-07 — ДДС номер');
  assert.equal(at(record, 88, 137), 'Национална агенция за приходите'.padEnd(50), '02-08');
  // 02-10 = 11 + 12 + 13 + 14 + 15 + 16 + 26; 02-20 = 21 + 22 + 23 + 24.
  assert.equal(amount(record, 0), '96.49'.padStart(15), '02-10');
  assert.equal(amount(record, 1), '18.20'.padStart(15), '02-20');
  assert.equal(amount(record, 2), '86.50'.padStart(15), '02-11 — ДО 20 %');
  assert.equal(amount(record, 3), '17.30'.padStart(15), '02-21');
  assert.equal(amount(record, 8), '9.99'.padStart(15), '02-13 — ДО 9 %');
  assert.equal(amount(record, 9), '0.90'.padStart(15), '02-24');
  assert.equal(amount(record, 10), '0.00'.padStart(15), '02-14');
  assert.equal(at(record, 423, 424), '  ', '02-27 — не се попълва');
  // Кирилицата е по един байт (windows-1251), не UTF-8.
  assert.deepEqual(encodeCp1251('Ая№„“€'), Buffer.from([0xc0, 0xff, 0xb9, 0x84, 0x93, 0x88]));
});

test('кредитно известие — вид 03 и стойности с минус; номерацията тече без пропуски', () => {
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(creditNote), doc(domestic)],
  });
  const [first, second] = decode(result.file).split('\r\n');
  assert.equal(at(first!, 41, 42), '01', 'по дата: фактурата от 12.11 е първа');
  assert.equal(at(second!, 26, 40), '2'.padStart(15));
  assert.equal(at(second!, 41, 42), '03');
  assert.match(amount(second!, 2), /^ +-\d+\.\d{2}$/);
  assert.equal(result.totals['02-11'] < 86_50n, true, 'известието намалява основата');
});

test('анулиране: в същия период — без стойности; в по-късен — същите с обратен знак', () => {
  const sameMonth = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [
      doc(domestic, { status: 'CANCELLED', cancelledAt: new Date('2026-11-20T10:00:00Z') }),
    ],
  });
  const blank = decode(sameMonth.file).slice(0, RECORD_LENGTH);
  assert.equal(at(blank, 168, 422), ' '.repeat(255), 'полетата за стойност са празни');
  assert.equal(sameMonth.totals['02-11'], 0n);

  const october = { ...domestic, issueDate: '2026-10-30' };
  const cancelled = doc(october, {
    status: 'CANCELLED',
    cancelledAt: new Date('2026-11-03T09:00:00Z'),
  });
  const issuedMonth = salesJournal({
    vatNumber: 'BG208725180',
    period: '202610',
    documents: [cancelled],
  });
  assert.equal(
    amount(decode(issuedMonth.file), 2),
    '86.50'.padStart(15),
    'в своя период — както е подаден',
  );
  const laterMonth = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [cancelled],
  });
  const reversed = decode(laterMonth.file);
  assert.equal(at(reversed, 63, 72), '30/10/2026', 'датата на анулирания документ');
  assert.equal(amount(reversed, 2), '-86.50'.padStart(15));
  assert.equal(amount(reversed, 3), '-17.30'.padStart(15));
});

test('валута — суми в евро; нулева ставка — 02-14; услуги по чл. 21, ал. 2 — 02-17; извън обхвата без член — за ръчно', () => {
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(foreignCurrency), doc(zeroRated), doc(reverseCharge), doc(notRegistered)],
  });
  assert.equal(result.records, 3);
  assert.equal(result.totals['02-11'], 92_23n);
  assert.equal(result.totals['02-21'], 18_45n);
  assert.ok(result.totals['02-14'] > 0n, 'чл. 30 — глава трета');
  // Обратно начисляване, чл. 21, ал. 2: 10 ч × 55.00 = 550.00 в 02-17 — извън 02-10.
  assert.equal(result.totals['02-17'], 550_00n);
  assert.equal(result.totals['02-10'], 92_23n + result.totals['02-14']);
  const rc = decode(result.file)
    .split('\r\n')
    .find((r) => r.slice(42, 62).trim() === reverseCharge.number)!;
  assert.equal(amount(rc, 13), '550.00'.padStart(15), '02-17 на мястото си');
  assert.deepEqual(
    result.manual,
    [{ number: notRegistered.number, reason: 'category' }],
    'O по чл. 113, ал. 9 — без поле в дневника',
  );
});

test('чл. 21, ал. 2 към получател извън ЕС — не 02-17 (само друга държава членка), а за ръчно', () => {
  const usBuyer = {
    ...reverseCharge,
    number: 'R-US-1',
    buyer: {
      ...reverseCharge.buyer,
      vatId: undefined,
      address: { ...reverseCharge.buyer.address, countryCode: 'US', city: 'New York' },
    },
  };
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(usBuyer)],
  });
  assert.equal(result.records, 0);
  assert.equal(result.totals['02-17'], 0n);
  assert.deepEqual(result.manual, [{ number: 'R-US-1', reason: 'category' }]);
});

test('основанието решава: чл. 69, ал. 2 — 02-18; чл. 163а — само кодово поле, сумата за ръчно', () => {
  const withReason = (reason: string, category: 'AE' | 'O') => ({
    ...reverseCharge,
    number: `R-${category}-${reason.length}`,
    vatExemptions: [{ category, reason }],
    lines: reverseCharge.lines.map((l) => ({
      ...l,
      vat: { category, rate: category === 'AE' ? '0' : undefined },
    })),
  });
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [
      doc(withReason('Място на изпълнение извън страната — чл. 69, ал. 2 ЗДДС', 'O')),
      doc(withReason('Обратно начисляване — чл. 163а, ал. 2 ЗДДС (Приложение № 2, част I)', 'AE')),
    ],
  });
  assert.equal(result.totals['02-18'], 550_00n);
  assert.equal(result.manual.length, 1);
  assert.equal(result.manual[0]!.reason, 'category');
});

test('услуга с място извън страната (G, чл. 69, ал. 2) — 02-18; към България или ЕС — за ръчно', () => {
  const to = (countryCode: string) => ({
    ...serviceAbroad,
    number: `G-${countryCode}`,
    buyer: {
      ...serviceAbroad.buyer,
      address: { ...serviceAbroad.buyer.address, countryCode },
    },
  });
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(serviceAbroad), doc(to('BG')), doc(to('IT'))],
  });
  assert.equal(result.totals['02-18'], 550_00n);
  assert.equal(result.totals['02-14'], 0n, 'не е износ');
  assert.deepEqual(result.manual, [
    { number: 'G-BG', reason: 'category' },
    { number: 'G-IT', reason: 'category' },
  ]);
});

test('знак извън BMP (емоджи) в името: един байт „?“, записът остава 424 байта', () => {
  const emoji = { ...domestic, buyer: { ...domestic.buyer, name: 'Пекарна 😀 Зора ЕООД' } };
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(emoji)],
  });
  assert.equal(result.file.length, RECORD_LENGTH + 2);
  const record = decode(result.file).slice(0, RECORD_LENGTH);
  assert.equal(at(record, 88, 137), 'Пекарна ? Зора ЕООД'.padEnd(50), '02-08 на мястото си');
  assert.equal(amount(record, 2), '86.50'.padStart(15), '02-11 не е отместено');
});

test('нулевата ставка по чл. 140/146/173 — само точният член (кирилска буква след номера не е същият)', () => {
  for (const text of ['чл. 140 ЗДДС', 'чл.146, ал. 1', 'Нулева ставка — чл. 173, ал. 1 ЗДДС']) {
    assert.ok(ZERO_RATE_SPECIAL.test(text), text);
  }
  for (const text of ['чл. 140а ЗДДС', 'чл. 1730', 'чл. 30 ЗДДС', 'чл. 14 ЗДДС']) {
    assert.ok(!ZERO_RATE_SPECIAL.test(text), text);
  }
});

test('основанието е без значение за регистъра: „ЧЛ. 140“, латинско „163a“, „част ii“', () => {
  assert.ok(ZERO_RATE_SPECIAL.test('ЧЛ. 140 ЗДДС'));
  assert.ok(!ZERO_RATE_SPECIAL.test('чл. 140a ЗДДС'), 'латинско „a“ след номера също е друг член');
  assert.ok(DOMESTIC_REVERSE_163A.test('чл. 163a, ал. 2 ЗДДС'), 'латинско „a“');
  assert.ok(DOMESTIC_REVERSE_163A.test('ЧЛ. 163А ЗДДС'));
  assert.ok(!DOMESTIC_REVERSE_163A.test('чл. 163аа ЗДДС'));
  assert.ok(EU_SERVICES_ART_21_2.test('ЧЛ. 21, АЛ. 2 ЗДДС'));
  assert.equal(annex2Part('Приложение № 2, Част II'), 'II');
  assert.equal(annex2Part('приложение № 2, част ii'), 'II');
  assert.equal(annex2Part('част i'), 'I');
  assert.equal(annex2Part('част IV'), null);
});

test('сума, която не се побира в 15 знака — за ръчно, не срив; другите документи остават', () => {
  const huge = {
    ...domestic,
    number: '0000000999',
    lines: domestic.lines.map((l) => ({ ...l, quantity: '1', netPrice: '9999999999999' })),
  };
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [doc(huge), doc(domestic)],
  });
  assert.deepEqual(result.manual, [{ number: '0000000999', reason: 'amount' }]);
  assert.equal(result.records, 1);
  assert.equal(result.totals['02-11'], 8650n, 'сборът е само от вписания документ');
});

test('ВОД (K): месецът е на изискуемостта (чл. 51 ЗДДС) — различен от месеца на издаване или аванс → за ръчно', () => {
  const vod = (number: string, issueDate: string, extra: Record<string, unknown> = {}) => ({
    ...reverseCharge,
    number,
    issueDate,
    vatExemptions: [
      {
        category: 'K',
        reason: 'Вътреобщностна доставка, чл. 7 ЗДДС / Intra-Community supply',
        reasonCode: 'VATEX-EU-IC',
      },
    ],
    lines: [{ ...reverseCharge.lines[0]!, vat: { category: 'K', rate: '0' } }],
    ...extra,
  });
  const result = salesJournal({
    vatNumber: 'BG208725180',
    period: '202611',
    documents: [
      // без дата на данъчното събитие — изискуем при издаването
      doc(vod('VOD-1', '2026-11-20')),
      // събитие през октомври, фактура до 15.11 — изискуем при издаването (ноември)
      doc(vod('VOD-2', '2026-11-14', { taxPointDate: '2026-10-28' })),
      // събитие през октомври, фактура след 15.11 — изискуем на 15.11, пак ноември
      doc(vod('VOD-3', '2026-11-25', { delivery: { date: '2026-10-28' } })),
      // събитие през септември, фактура през ноември — изискуем на 15.10 → октомври, не ноември
      doc(vod('VOD-4', '2026-11-03', { taxPointDate: '2026-09-30' })),
      // авансово плащане по ВОД — не е данъчно събитие по чл. 51
      doc(vod('VOD-5', '2026-11-05', { typeCode: '386' })),
      // BT-7, попълнен с датата на издаване, не скрива доставката от септември
      doc(
        vod('VOD-6', '2026-11-20', {
          taxPointDate: '2026-11-20',
          delivery: { date: '2026-09-10' },
        }),
      ),
      // кредитно известие към ВОД — в месеца, в който е издадено, дори събитието да е отдавна
      doc(
        vod('VOD-7', '2026-11-21', {
          typeCode: '381',
          taxPointDate: '2026-08-01',
          precedingInvoices: [{ number: 'VOD-0', issueDate: '2026-08-01' }],
        }),
      ),
    ],
  });
  assert.equal(result.records, 4);
  assert.equal(result.totals['02-15'], 3n * 55000n - 55000n);
  assert.deepEqual(result.manual, [
    { number: 'VOD-4', reason: 'period' },
    { number: 'VOD-5', reason: 'period' },
    { number: 'VOD-6', reason: 'period' },
  ]);
});

test('одит №6: документ с бъдеща дата на издаване, анулиран преди нея — без сторно, което не е вписвано', () => {
  const january = doc(
    { ...domestic, issueDate: '2027-01-05' },
    { status: 'CANCELLED', cancelledAt: new Date('2026-12-22T10:00:00Z') },
  );
  const journal = (period: string) =>
    salesJournal({ vatNumber: 'BG208725180', period, documents: [january] });
  assert.equal(journal('202612').records, 0, 'в месеца на анулирането няма какво да се обръща');
  const own = journal('202701');
  assert.equal(own.records, 1);
  assert.equal(at(decode(own.file), 168, 422), ' '.repeat(255), 'в своя месец — без стойности');
  assert.equal(own.totals['02-10'], 0n);
});

test('одит №16: „Ѝ“ и разложено „й“ се четат; за знак извън windows-1251 има предупреждение', () => {
  const named = (name: string) =>
    salesJournal({
      vatNumber: 'BG208725180',
      period: '202611',
      documents: [doc({ ...domestic, buyer: { ...domestic.buyer, name } })],
    });
  const fixed = named(`Ѝва и ѝ ${'Най'.normalize('NFD')} ООД`);
  assert.equal(at(decode(fixed.file), 88, 137).trimEnd(), 'Ива и и Най ООД');
  assert.equal(fixed.file.length, RECORD_LENGTH + 2);
  assert.deepEqual(fixed.unreadable, []);
  const lossy = named('Ő ООД');
  assert.equal(at(decode(lossy.file), 88, 137).trimEnd(), '? ООД');
  assert.deepEqual(lossy.unreadable, [domestic.number]);
});
