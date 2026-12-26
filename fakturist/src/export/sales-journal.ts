import { calculate, type VatBreakdown } from '../einvoice/calculate.js';
import { toCents } from '../einvoice/decimal.js';
import { InvoiceInputSchema, type InvoiceInput } from '../einvoice/model.js';
import { sofiaToday } from '../time.js';
import { encodeCp1251, fitsCp1251 } from './cp1251.js';
import {
  amountCells,
  AMOUNT_WIDTH,
  cents,
  counterpartyId,
  dayText,
  digits,
  DOCUMENT_KIND,
  EU_SERVICES_ART_21_2,
  exemptionReasonFor,
  outsideEu,
  PLACE_ABROAD_ART_69_2,
  text,
  ZERO_RATE_SPECIAL,
  EU_OTHER_COUNTRIES,
} from './journal-format.js';

export { amountText, ZERO_RATE_SPECIAL } from './journal-format.js';

/**
 * Дневникът за продажбите като файл PRODAGBI.TXT (SPEC 61) — по Приложение № 12 към чл. 113, ал. 4
 * ППЗДДС (последно изм. ДВ бр. 55/2023; текстът — сверен на 14.11.2026 по консолидирано копие):
 * windows-1251, един запис на ред с CR LF, полета с фиксирана дължина без разделители; символните — вляво,
 * допълнени с интервали; цифровите — вдясно, с „.“ и два знака след нея, минус при отрицателна стойност;
 * датата — дд/мм/гггг. Сумите — в евро (ЗВЕРБ, чл. 11, ал. 4 и чл. 50, ал. 1 — за периоди от 2026 г.).
 *
 * Файлът е за внос в програмата на НАП или в счетоводната програма — подава го фирмата, не ние. Каквото
 * не се разпределя еднозначно по полетата (обратно начисляване, извън обхвата, непозната ставка), не се
 * гадае: документът излиза в списъка „за ръчно вписване“.
 */
export const RECORD_LENGTH = 424;

/** Полетата по реда на таблицата в Приложение № 12 (код, дължина). */
const AMOUNT_FIELDS = [
  '02-10',
  '02-20',
  '02-11',
  '02-21',
  '02-12',
  '02-26',
  '02-22',
  '02-23',
  '02-13',
  '02-24',
  '02-14',
  '02-15',
  '02-16',
  '02-17',
  '02-18',
  '02-19',
  '02-25',
] as const;
export type AmountField = (typeof AMOUNT_FIELDS)[number];

export interface JournalDocument {
  number: string | null;
  typeCode: string;
  status: string;
  issueDate: Date;
  cancelledAt: Date | null;
  input: unknown;
}

export type ManualReason = 'category' | 'rate' | 'type' | 'currency' | 'amount' | 'period';
export interface JournalResult {
  file: Buffer;
  records: number;
  totals: Record<AmountField, bigint>;
  manual: Array<{ number: string; reason: ManualReason }>;
  /** Записите със знак извън windows-1251 — във файла той е „?“. */
  unreadable: string[];
}

/**
 * ВОД (K): данъкът е изискуем на 15-о число от месеца след данъчното събитие или при издаването, ако е
 * по-рано (чл. 51, ал. 3–5 ЗДДС; ал. 1–2 са данъчното събитие), и документът се вписва в месеца на изискуемостта (чл. 124, ал. 3).
 * Събитието — изрично посочената BT-7, иначе датата на доставка (BT-72), иначе издаването (при издаване
 * BT-7 се попълва с датата на издаване, затова BT-7 = издаването не скрива по-ранна доставка). Месец,
 * различен от месеца на издаване, и авансовата фактура по ВОД (плащането не е събитие по чл. 51) — за
 * ръчно, не наслуки. Известието (381/383) се вписва в месеца, в който е издадено.
 */
function vodPeriodDiffers(parsed: InvoiceInput, typeCode: string): boolean {
  if (typeCode === '381' || typeCode === '383') return false;
  if (typeCode === '386') return true;
  const explicit =
    parsed.taxPointDate && parsed.taxPointDate !== parsed.issueDate
      ? parsed.taxPointDate
      : undefined;
  const event = explicit ?? parsed.delivery?.date ?? parsed.issueDate;
  const [year, month] = event.split('-').map(Number) as [number, number];
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
  const limit = `${next}-15`;
  const chargeable = parsed.issueDate <= limit ? parsed.issueDate : limit;
  return chargeable.slice(0, 7) !== parsed.issueDate.slice(0, 7);
}

/** Разбивката по ставки → полетата; null — не се разпределя еднозначно. */
function amounts(
  breakdown: readonly VatBreakdown[],
  inEur: boolean,
  exemptions: ReadonlyArray<{ category: string; reason?: string | undefined }>,
  buyerCountry: string,
): { values: Partial<Record<AmountField, bigint>> } | { manual: ManualReason } {
  const values: Partial<Record<AmountField, bigint>> = {};
  const put = (field: AmountField, value: bigint) => {
    values[field] = (values[field] ?? 0n) + value;
  };
  for (const group of breakdown) {
    const reason = exemptionReasonFor(group.category, group.exemptionReason, exemptions);
    const base = inEur ? cents(group.taxable) : cents(group.taxableEur);
    const vat = inEur ? cents(group.vat) : cents(group.vatEur);
    if (!inEur && group.taxableEur === null) return { manual: 'currency' };
    const rate = group.rate ? Number(toCents(group.rate)) / 100 : null;
    if (group.category === 'S' && rate === 20) {
      put('02-11', base);
      put('02-21', vat);
    } else if (group.category === 'S' && rate === 9) {
      put('02-13', base);
      put('02-24', vat);
    } else if (group.category === 'S') {
      return { manual: 'rate' };
    } else if (group.category === 'K') {
      put('02-15', base);
    } else if (group.category === 'G') {
      if (PLACE_ABROAD_ART_69_2.test(reason)) {
        // Услуга с място извън страната. Получател от България или ЕС обикновено е друг случай (20 % или
        // чл. 21, ал. 2) — за ръчно, не наслуки.
        if (!outsideEu(buyerCountry)) return { manual: 'category' };
        put('02-18', base);
      } else {
        // Износът е по чл. 28 — в глава трета от ЗДДС.
        put('02-14', base);
      }
    } else if (group.category === 'Z') {
      // Нулевата ставка по чл. 140, 146, ал. 1 и 173 има свое поле; другата по глава трета — 02-14.
      put(ZERO_RATE_SPECIAL.test(reason) ? '02-16' : '02-14', base);
    } else if (group.category === 'E') {
      put('02-19', base);
    } else if (
      (group.category === 'AE' || group.category === 'O') &&
      EU_SERVICES_ART_21_2.test(reason)
    ) {
      // Услуги по чл. 21, ал. 2 с място в друга държава членка — не влизат в 02-10. Получател извън ЕС не е
      // 02-17 (Прил. № 12) — за ръчно, не наслуки.
      if (!EU_OTHER_COUNTRIES.has(buyerCountry)) return { manual: 'category' };
      put('02-17', base);
    } else if (
      (group.category === 'AE' || group.category === 'O') &&
      PLACE_ABROAD_ART_69_2.test(reason)
    ) {
      put('02-18', base);
    } else {
      // Друго обратно начисляване (чл. 163а — само кодово поле 02-27) и извън обхвата без основание по
      // чл. 21, ал. 2 или чл. 69, ал. 2 — решава счетоводителят.
      return { manual: 'category' };
    }
  }
  values['02-10'] =
    (values['02-11'] ?? 0n) +
    (values['02-12'] ?? 0n) +
    (values['02-13'] ?? 0n) +
    (values['02-14'] ?? 0n) +
    (values['02-15'] ?? 0n) +
    (values['02-16'] ?? 0n) +
    (values['02-26'] ?? 0n);
  values['02-20'] =
    (values['02-21'] ?? 0n) +
    (values['02-22'] ?? 0n) +
    (values['02-23'] ?? 0n) +
    (values['02-24'] ?? 0n);
  return { values };
}

/**
 * Записите за периода `ггггмм`: издадените в него (анулиран до края му — без стойности) и
 * анулираните в него документи от по-ранен период (същите стойности с обратен знак). Документ с по-късна
 * дата на издаване, анулиран преди нея, още не е вписван — няма какво да се обръща. Кредитното
 * известие намалява основата — стойностите му са с минус (сборовете на дневника са сборовете на
 * справка-декларацията; приложението иска еднакъв знак в един запис).
 */
export function salesJournal(input: {
  vatNumber: string;
  period: string;
  documents: readonly JournalDocument[];
}): JournalResult {
  const { vatNumber, period } = input;
  const cancelMonth = (date: Date) => sofiaToday(date).slice(0, 7).replace('-', '');
  const issueDay = (date: Date) => date.toISOString().slice(0, 7).replace('-', '');
  const lines: string[] = [];
  const manual: JournalResult['manual'] = [];
  const unreadable: string[] = [];
  const totals = Object.fromEntries(AMOUNT_FIELDS.map((f) => [f, 0n])) as Record<
    AmountField,
    bigint
  >;

  type Row = { doc: JournalDocument; mode: 'normal' | 'blank' | 'reverse' };
  const rows = input.documents
    .flatMap((doc): Row[] => {
      const issued = issueDay(doc.issueDate);
      const cancelled = doc.cancelledAt ? cancelMonth(doc.cancelledAt) : null;
      if (issued === period) {
        return [{ doc, mode: cancelled !== null && cancelled <= period ? 'blank' : 'normal' }];
      }
      if (cancelled === period && issued < period && doc.status === 'CANCELLED') {
        return [{ doc, mode: 'reverse' }];
      }
      return [];
    })
    .sort(
      (a, b) =>
        Number(a.mode === 'reverse') - Number(b.mode === 'reverse') ||
        a.doc.issueDate.getTime() - b.doc.issueDate.getTime() ||
        (a.doc.number ?? '').localeCompare(b.doc.number ?? ''),
    );

  for (const { doc, mode } of rows) {
    const number = doc.number ?? '';
    const kind = DOCUMENT_KIND[doc.typeCode];
    if (!kind) {
      manual.push({ number, reason: 'type' });
      continue;
    }
    const parsed = InvoiceInputSchema.parse(doc.input);
    const calc = calculate(parsed);
    if (
      calc.breakdown.some((group) => group.category === 'K') &&
      vodPeriodDiffers(parsed, doc.typeCode)
    ) {
      manual.push({ number, reason: 'period' });
      continue;
    }
    const split = amounts(
      calc.breakdown,
      parsed.currency === 'EUR',
      parsed.vatExemptions,
      parsed.buyer.address.countryCode,
    );
    if ('manual' in split) {
      manual.push({ number, reason: split.manual });
      continue;
    }
    const sign = (doc.typeCode === '381' ? -1n : 1n) * (mode === 'reverse' ? -1n : 1n);
    const values = AMOUNT_FIELDS.map((field) => (split.values[field] ?? 0n) * sign);
    const fields =
      mode === 'blank' ? ' '.repeat(AMOUNT_WIDTH * AMOUNT_FIELDS.length) : amountCells(values);
    if (fields === null) {
      manual.push({ number, reason: 'amount' });
      continue;
    }
    if (mode !== 'blank') AMOUNT_FIELDS.forEach((field, i) => (totals[field] += values[i]!));
    const record = [
      text(vatNumber, 15),
      text(period, 6),
      digits(0, 4),
      digits(lines.length + 1, 15),
      text(kind, 2),
      text(number, 20),
      text(dayText(doc.issueDate), 10),
      text(counterpartyId(parsed.buyer), 15),
      text(parsed.buyer.name, 50),
      text(parsed.lines[0]?.name ?? '', 30),
      fields,
      text('', 2),
    ].join('');
    // Дължината — по знаци (= байтовете в cp1251), не по UTF-16 единици.
    const size = [...record].length;
    if (size !== RECORD_LENGTH) throw new Error(`Запис с дължина ${size}`);
    if (!fitsCp1251(record)) unreadable.push(number);
    lines.push(record);
  }
  return {
    file: encodeCp1251(lines.map((line) => `${line}\r\n`).join('')),
    records: lines.length,
    totals,
    manual,
    unreadable,
  };
}
