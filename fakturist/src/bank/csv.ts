import { dec, isDecimalText, round, toCents } from '../einvoice/decimal.js';
import { isIsoDate } from '../recurring/schedule.js';
import { BankFormatError, MAX_ENTRIES, type BankEntry, type BankReadResult } from './entries.js';

/**
 * Банково извлечение като CSV (SPEC 54): кодировка UTF-8 или windows-1251 (честа при българските
 * банки), разделител „;“, „,“ или табулация, десетичен знак запетая или точка, дати „дд.мм.гггг“,
 * „дд.мм.гг“ или „гггг-мм-дд“. Колоните се разпознават по заглавието (БГ/EN). Само постъпленията:
 * колона „кредит“ или положителна „сума“; с колона „Дт/Кт“ до сумата посоката е от нея.
 */
const COLUMNS = {
  date: [
    'дата',
    'дата на операция',
    'дата на осчетоводяване',
    'вальор',
    'дата вальор',
    'date',
    'booking date',
    'value date',
    'posting date',
  ],
  amount: ['сума', 'amount', 'стойност'],
  credit: ['кредит', 'credit', 'постъпления', 'приход', 'в кредит', 'credit amount'],
  debit: ['дебит', 'debit', 'плащания', 'разход', 'в дебит', 'debit amount'],
  direction: [
    'дт/кт',
    'кт/дт',
    'дебит/кредит',
    'кредит/дебит',
    'd/c',
    'c/d',
    'dt/ct',
    'dt/kt',
    'dr/cr',
    'dbit/crdt',
    'crdt/dbit',
    'debit/credit',
    'credit/debit',
    'посока',
    'direction',
  ],
  currency: ['валута', 'currency', 'ccy'],
  remittance: [
    'основание',
    'описание',
    'детайли',
    'информация',
    'основание за плащане',
    'reference',
    'description',
    'details',
    'payment details',
    'narrative',
    'remittance',
  ],
  counterparty: [
    'наредител',
    'контрагент',
    'платец',
    'име на контрагент',
    'наредител/получател',
    'counterparty',
    'payer',
    'name',
    'counterparty name',
  ],
  iban: [
    'iban',
    'сметка на контрагент',
    'сметка на наредителя',
    'iban на контрагент',
    'counterparty iban',
    'account',
  ],
  ref: ['референция', 'номер на операция', 'reference number', 'transaction id', 'id'],
} as const;
type Column = keyof typeof COLUMNS;

const CREDIT = [
  ...['кт', 'к', 'кредит', 'c', 'ct', 'kt', 'cr', 'crdt', 'credit', '+'],
  ...['входящ', 'входяща', 'входящо', 'постъпление', 'приход', 'in', 'incoming'],
];
const DEBIT = [
  ...['дт', 'д', 'дебит', 'd', 'dt', 'dr', 'dbit', 'debit', '-'],
  ...['изходящ', 'изходяща', 'изходящо', 'плащане', 'разход', 'out', 'outgoing'],
];

export function decodeCsv(buffer: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    try {
      text = new TextDecoder('windows-1251', { fatal: true }).decode(buffer);
    } catch {
      throw new BankFormatError('encoding');
    }
  }
  // 0x00 минава декодера, но PostgreSQL го отказва в TEXT — грешка на файла, не 500.
  if (text.includes('\u0000')) throw new BankFormatError('encoding');
  return text;
}

/**
 * RFC 4180: кавички, удвоени кавички, нови редове вътре в полето. Кавичка, която не се затваря в края на
 * поле („"Роза ООД;50,00“), е обикновен знак — иначе поглъща редовете след нея.
 */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let opened = 0;
  // Край на поле след затваряща кавичка: разделител, нов ред или край на файла (преди тях — интервали).
  const endsField = (at: number) => {
    let next = at;
    while (text[next] === ' ') next += 1;
    return next >= text.length || [delimiter, '\n', '\r'].includes(text[next]!);
  };
  const reopenAsText = () => {
    quoted = false;
    field = '"';
    return opened;
  };
  for (let i = 0; i <= text.length; i += 1) {
    if (i === text.length) {
      if (!quoted) break;
      i = reopenAsText();
      continue;
    }
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (endsField(i + 1)) {
          quoted = false;
        } else {
          i = reopenAsText();
        }
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      quoted = true;
      opened = i;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_ENTRIES + 1) throw new BankFormatError('tooMany');
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[„“"]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?\/ ?/g, '/');

/** „1 080,00“, „1.080,00“, „1,080.00“, „1080.00“, „-50,5“ → центове. */
export function parseAmount(raw: string | undefined): bigint | null {
  let v = (raw ?? '')
    .replace(/[\s\u00a0']/g, '')
    .replace(/[A-Za-z€]/g, '')
    .replace(/^\+/, '');
  if (!v) return null;
  // Само точки (или само запетаи), всяка следвана от точно 3 цифри („1.080“, „1,080,500“) — разделители за
  // хилядни. Хилядите не започват с нула и са до три цифри: „0.500“ е половин евро, „1080,000“ — 1080.
  if (!v.includes(',') && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(v)) v = v.split('.').join('');
  const lastComma = v.lastIndexOf(',');
  const lastDot = v.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    v = v.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma > -1) {
    v = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(v) ? v.split(',').join('') : v.replace(',', '.');
  }
  if (!isDecimalText(v)) return null;
  return toCents(round(dec(v), 2));
}

/** „13.11.2026“, „13/11/26“, „2026-11-13“, „2026/11/13“, „13.11.2026 10:15“ → „2026-11-13“. */
export function parseDate(raw: string | undefined): string | null {
  const v = (raw ?? '').trim();
  const bg = /^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)/.exec(v);
  const yearFirst = /^(\d{4})[./](\d{1,2})[./](\d{1,2})(?!\d)/.exec(v);
  const [year, month, day] = bg ? [bg[3]!, bg[2]!, bg[1]!] : (yearFirst?.slice(1) ?? []);
  const iso =
    year && month && day
      ? `${year.padStart(4, '20')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
      : v.slice(0, 10);
  return isIsoDate(iso) ? iso : null;
}

function findHeader(rows: string[][]): number {
  return rows.findIndex((row) => {
    const cells = row.map(norm);
    const has = (col: Column) => cells.some((c) => (COLUMNS[col] as readonly string[]).includes(c));
    return has('date') && (has('amount') || has('credit'));
  });
}

export function readCsv(text: string, defaultCurrency = 'EUR'): BankReadResult {
  // Заглавието може да не е на първия ред (банките слагат шапка със сметката, понякога с друг
  // разделител) — разделителят е този, с който се намира ред с дата и сума.
  let rows: string[][] = [];
  let headerIndex = -1;
  for (const delimiter of [';', ',', '\t']) {
    rows = parseCsv(text, delimiter);
    headerIndex = findHeader(rows);
    if (headerIndex !== -1) break;
  }
  if (headerIndex === -1) throw new BankFormatError('csvHeader');
  const header = rows[headerIndex]!.map(norm);
  const index = (col: Column) =>
    header.findIndex((c) => (COLUMNS[col] as readonly string[]).includes(c));
  const columns = Object.fromEntries(
    (Object.keys(COLUMNS) as Column[]).map((col) => [col, index(col)]),
  ) as Record<Column, number>;
  const cell = (row: string[], col: Column) =>
    columns[col] >= 0 ? (row[columns[col]] ?? '').trim() : '';
  const out: BankEntry[] = [];
  let skipped = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const rawDate = cell(row, 'date');
    // Без цифра в датата редът не е движение (празен ред, „Общо“).
    if (!/\d/.test(rawDate)) continue;
    const raw = columns.credit >= 0 ? cell(row, 'credit') : cell(row, 'amount');
    if (!raw) continue;
    if (columns.credit < 0) {
      // Само „сума“: разходът е с число в „дебит“, с посока „Дт“ или със знак минус.
      if (columns.debit >= 0 && parseAmount(cell(row, 'debit'))) continue;
      if (columns.direction >= 0) {
        const direction = norm(cell(row, 'direction')).replace(/\.$/, '');
        if (DEBIT.includes(direction)) continue;
        if (!CREDIT.includes(direction)) {
          skipped += 1;
          continue;
        }
      }
    }
    const amount = parseAmount(raw);
    if (amount !== null && amount <= 0n) continue;
    const date = parseDate(rawDate);
    if (amount === null || !date) {
      skipped += 1;
      continue;
    }
    out.push({
      bookingDate: date,
      amountCents: amount,
      currency: (cell(row, 'currency') || defaultCurrency).toUpperCase().slice(0, 3),
      counterparty: cell(row, 'counterparty').slice(0, 200) || undefined,
      counterpartyIban:
        cell(row, 'iban').replace(/\s/g, '').toUpperCase().slice(0, 34) || undefined,
      remittance: cell(row, 'remittance').replace(/\s+/g, ' ').slice(0, 1000),
      bankRef: cell(row, 'ref').slice(0, 100) || undefined,
    });
  }
  if (out.length === 0 && rows.length <= headerIndex + 1) throw new BankFormatError('csvEmpty');
  return { entries: out, skipped };
}
