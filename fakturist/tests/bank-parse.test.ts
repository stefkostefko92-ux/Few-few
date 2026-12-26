import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseXml } from '../src/xml/parse.js';
import { readCamt053 } from '../src/bank/camt.js';
import { decodeCsv, parseAmount, parseDate, readCsv } from '../src/bank/csv.js';
import { BankFormatError } from '../src/bank/entries.js';
import { CAMT053 } from './fixtures/camt053.js';

/** SPEC 54: разчитане на извлеченията — само осчетоводените постъпления, суми в центове. */
test('camt.053: постъпленията, сборното — по транзакция; разход, сторно и чакащо — не', () => {
  const { entries: lines, skipped } = readCamt053(parseXml(CAMT053));
  assert.equal(skipped, 0);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], {
    bookingDate: '2026-11-12',
    amountCents: 12000n,
    currency: 'EUR',
    counterparty: 'Сладкарница Роза ЕООД',
    counterpartyIban: 'BG18RZBB91550123456789',
    remittance: 'Плащане по фактура 0000000001',
    bankRef: 'REF-001',
  });
  assert.equal(lines[1]!.amountCents, 10000n);
  assert.equal(lines[1]!.bankRef, 'REF-003#1');
  assert.equal(lines[2]!.remittance, 'INV 0000000003');
  assert.throws(() => readCamt053(parseXml('<Document><X/></Document>')), BankFormatError);
});

test('CSV: шапка над заглавието, „;“, десетична запетая, кредит/дебит', () => {
  const csv = [
    'Извлечение по сметка BG80BNBG96611020345678',
    '',
    'Дата;Наредител;Основание;Дебит;Кредит;Валута',
    '12.11.2026;Сладкарница Роза ЕООД;"Плащане по ф-ра 0000000001; благодарим";;"1 080,50";EUR',
    '12.11.2026;Наем;Наем ноември;500,00;;EUR',
    '13.11.2026;"Иван ""Ванко"" Петров";ф 2;;20,00;BGN',
  ].join('\r\n');
  const { entries: lines, skipped } = readCsv(csv);
  assert.equal(skipped, 0);
  assert.equal(lines.length, 2);
  assert.equal(lines[0]!.amountCents, 108050n);
  assert.equal(lines[0]!.remittance, 'Плащане по ф-ра 0000000001; благодарим');
  assert.equal(lines[1]!.counterparty, 'Иван "Ванко" Петров');
  assert.equal(lines[1]!.currency, 'BGN');
});

test('CSV: една колона „сума“ (положителна = постъпление), запетая като разделител', () => {
  const lines = readCsv(
    'Date,Amount,Description\n2026-11-13,120.00,INV 0000000001\n2026-11-13,-40.00,Fee\n',
  ).entries;
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.amountCents, 12000n);
  assert.throws(() => readCsv('a;b\n1;2\n'), BankFormatError);
});

test('windows-1251, суми и дати в различни записи', () => {
  const cp1251 = Buffer.from([0xc4, 0xe0, 0xf2, 0xe0]); // „Дата“
  assert.equal(decodeCsv(cp1251), 'Дата');
  assert.equal(parseAmount('1.080,00'), 108000n);
  assert.equal(parseAmount('1,080.00'), 108000n);
  assert.equal(parseAmount('1080'), 108000n);
  assert.equal(parseAmount('12,345'), 1234500n);
  assert.equal(parseAmount('x'), null);
  assert.equal(parseDate('3.1.2026'), '2026-01-03');
  assert.equal(parseDate('2026-11-13T10:00'), '2026-11-13');
  assert.equal(parseDate('31.02.2026'), null);
});

test('ревю: „1.080“ е хиляда, „+100“ се чете, неразчетената сума се брои; шапка с друг разделител', () => {
  assert.equal(parseAmount('1.080'), 108000n);
  assert.equal(parseAmount('1.080.500'), 108050000n);
  assert.equal(parseAmount('+100,00'), 10000n);
  const csv =
    'Банка ДСК, сметка BG80BNBG96611020345678, период 01.11–13.11\nДата;Основание;Кредит\n13.11.2026;ф 1;12,00\n13.11.2026;ф 2;сто\n';
  const result = readCsv(csv);
  assert.equal(result.entries.length, 1);
  assert.equal(result.skipped, 1);
  assert.throws(() => decodeCsv(Buffer.from('Дата;Сума\n13.11.2026;1\u0000\n')), BankFormatError);
});

test('ревю: сборно постъпление без суми по транзакции — един ред с цялата сума', () => {
  const xml = CAMT053.replace(
    '<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">100.00</Amt></TxAmt></AmtDtls><RmtInf><Ustrd>ф-ра 2 частично</Ustrd></RmtInf></TxDtls>',
    '<TxDtls><RmtInf><Ustrd>ф-ра 2 частично</Ustrd></RmtInf></TxDtls>',
  );
  const lines = readCamt053(parseXml(xml)).entries;
  assert.equal(lines.length, 2);
  assert.equal(lines[1]!.amountCents, 30000n);
});

/** Одитът от 22.12.2026 (№8–11, 22) — по един запис `Ntry`, в който е само разликата. */
const HEAD =
  '<CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-01</Dt></BookgDt>';
const camt = (entry: string) =>
  readCamt053(
    parseXml(
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt>${entry}</Stmt></BkToCstmrStmt></Document>`,
    ),
  );
const sums = (result: { entries: Array<{ amountCents: bigint; currency: string }> }) =>
  result.entries.map((e) => `${e.amountCents} ${e.currency}`);

test('одит №8: таксата (DBIT) в сборно постъпление не е постъпление', () => {
  const credit =
    '<TxDtls><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RmtInf><Ustrd>ф-ра 1</Ustrd></RmtInf></TxDtls>';
  const fee =
    '<TxDtls><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RmtInf><Ustrd>такса</Ustrd></RmtInf></TxDtls>';
  const entry = (details: string) =>
    `<Ntry><Amt Ccy="EUR">95.00</Amt>${HEAD}<NtryDtls>${details}</NtryDtls></Ntry>`;
  assert.deepEqual(sums(camt(entry(credit + fee))), ['10000 EUR']);
  // Без сума по постъплението — целият запис, с основанието на постъплението, не на таксата.
  const whole = camt(entry(fee + credit.replace('<Amt Ccy="EUR">100.00</Amt>', '')));
  assert.deepEqual(sums(whole), ['9500 EUR']);
  assert.equal(whole.entries[0]!.remittance, 'ф-ра 1');
});

test('одит №9: сборно постъпление във валута — сумата по сметката, не тази на превода', () => {
  const tx = (own: string) =>
    `<TxDtls>${own}<CdtDbtInd>CRDT</CdtDbtInd><AmtDtls><TxAmt><Amt Ccy="USD">110.00</Amt></TxAmt></AmtDtls></TxDtls>`;
  const entry = (own: string) =>
    `<Ntry><Amt Ccy="EUR">200.00</Amt>${HEAD}<NtryDtls>${tx(own)}${tx(own)}</NtryDtls></Ntry>`;
  assert.deepEqual(sums(camt(entry('<Amt Ccy="EUR">100.00</Amt>'))), ['10000 EUR', '10000 EUR']);
  // Само сума в друга валута — не се разделя.
  assert.deepEqual(sums(camt(entry(''))), ['20000 EUR']);
});

test('одит №22: сторно „1“, само вальор, „NOTPROVIDED“, запис без дата', () => {
  const amt = '<Amt Ccy="EUR">200.00</Amt>';
  assert.deepEqual(sums(camt(`<Ntry>${amt}<RvslInd>1</RvslInd>${HEAD}</Ntry>`)), []);
  const value = camt(
    `<Ntry>${amt}<CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><ValDt><Dt>2026-12-02</Dt></ValDt></Ntry>`,
  );
  assert.equal(value.entries[0]?.bookingDate, '2026-12-02');
  const undated = camt(`<Ntry>${amt}<CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts></Ntry>`);
  assert.deepEqual([undated.entries.length, undated.skipped], [0, 1], 'не изчезва тихо');
  const [line] = camt(
    `<Ntry>${amt}${HEAD}<AcctSvcrRef>BANKREF77</AcctSvcrRef><NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`,
  ).entries;
  assert.equal(line?.bankRef, 'BANKREF77');
  assert.equal(line?.keyRef, 'NOTPROVIDED', 'ключът на вече внесените редове не се сменя');
});

test('одит №10: незатворена кавичка не поглъща редовете след нея', () => {
  const read = (rows: string[]) =>
    readCsv(['Дата;Наредител;Сума', ...rows].join('\n')).entries.map(
      (e) => `${e.counterparty} ${e.amountCents}`,
    );
  assert.deepEqual(read(['01.12.2026;"Роза ООД;50,00', '02.12.2026;Б;60,00']), [
    '"Роза ООД 5000',
    'Б 6000',
  ]);
  // Следващата кавичка в файла не е краят на полето.
  assert.deepEqual(read(['01.12.2026;"Роза ООД;50,00', '02.12.2026;"Бор";60,00']), [
    '"Роза ООД 5000',
    'Бор 6000',
  ]);
  assert.deepEqual(read(['01.12.2026;"Роза" ООД;100,00', '02.12.2026;"А;\nБ" ;60,00']), [
    '"Роза" ООД 10000',
    'А;\nБ 6000',
  ]);
});

test('одит №11: дати „01.12.26“ и „2026/12/01“; неразчетена дата се брои', () => {
  assert.equal(parseDate('01.12.26'), '2026-12-01');
  assert.equal(parseDate('1/12/26 10:15'), '2026-12-01');
  assert.equal(parseDate('2026/12/01'), '2026-12-01');
  assert.equal(parseDate('2026.12.1'), '2026-12-01');
  assert.equal(parseDate('01.12.202'), null);
  const result = readCsv(
    [
      'Дата;Сума;Основание',
      '01.12.26;100,00;Ф 1',
      '1 дек 2026;50,00;Ф 2',
      '1 дек 2026;-7,00;такса',
      ';20,00;продължение',
      'Общо;150,00;',
    ].join('\n'),
  );
  assert.equal(result.entries.length, 1);
  assert.equal(result.skipped, 1, 'само постъплението с неразчетена дата');
});

test('CSV: колона за посока „Дт/Кт“ — разходът не е постъпление, неразпознатата посока се брои', () => {
  const read = (header: string, debit: string, credit: string) =>
    readCsv(
      [
        `Дата;Сума;${header};Основание`,
        `01.12.2026;100,00;${debit};такса`,
        `01.12.2026;50,00;${credit};Ф 1`,
      ].join('\n'),
    );
  for (const [header, debit, credit] of [
    ['Дт/Кт', 'Дт', 'Кт'],
    ['ДТ / КТ', 'дт', 'кт'],
    ['Дебит/Кредит', 'Дебит', 'Кредит'],
    ['D/C', 'D', 'C'],
    ['DBIT/CRDT', 'DBIT', 'CRDT'],
    ['Посока', 'Изходящ', 'Входящ'],
    ['Direction', 'OUT', 'IN'],
  ] as const) {
    const result = read(header, debit, credit);
    assert.deepEqual(sums(result), ['5000 EUR'], header);
    assert.equal(result.skipped, 0, header);
  }
  const unknown = read('Дт/Кт', '?', '');
  assert.deepEqual([unknown.entries.length, unknown.skipped], [0, 2]);
});

test('ревю: „0.500“ и „0,500“ са половин евро, „1.500“ — хиляда и петстотин', () => {
  assert.equal(parseAmount('0.500'), 50n);
  assert.equal(parseAmount('0,500'), 50n);
  assert.equal(parseAmount('-0.500'), -50n);
  assert.equal(parseAmount('1.500'), 150000n);
});

test('ревю: запетаята дели хиляди само при групи от 1–3 и после по 3 цифри', () => {
  assert.equal(parseAmount('1,080'), 108000n);
  assert.equal(parseAmount('1,080,500'), 108050000n);
  assert.equal(parseAmount('1080,000'), 108000n);
  assert.equal(parseAmount('1250,500'), 125050n);
  assert.equal(parseAmount('-1080,000'), -108000n);
  assert.equal(parseAmount('1080,00,5'), null);
});
