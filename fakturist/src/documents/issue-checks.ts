import type { Calculated, InvoiceInput, Issue } from '../einvoice/index.js';
import { cmp, dec, isNegative, type Dec } from '../einvoice/decimal.js';
import { sofiaToday } from '../time.js';
import { IssueRejected } from './issue-parts.js';

/**
 * Проверките на издателя над EN 16931 (одитът от 22.12.2026): грешки при въвеждане, които стандартът
 * допуска, а издаденият документ вече не може да се поправи. Само за нашите документи — получените
 * е-фактури (src/incoming/) минават единствено през правилата на ядрото.
 */
type Text = { bg: string; en: string };

const issue = (
  rule: string,
  path: string,
  message: Text,
  severity: Issue['severity'] = 'fatal',
): Issue => ({ rule, severity, path, message });

/** Ставките по чл. 66 ЗДДС — стандартната и намалената. */
const BG_VAT_RATES = ['20', '9'].map(dec);

/** Таван на сумите в документ: колоните пазят стотинки в BIGINT; над него базата би отказала. */
const MAX_TOTAL = dec('9999999999999.99');

const tooBig = (value: Dec): boolean =>
  cmp(value, MAX_TOTAL) > 0 || cmp(value, dec(`-9999999999999.99`)) < 0;

/** Документ не се издава с утрешна дата: датата на издаване е денят, в който той е съставен. */
export function futureIssueDate(issueDate: string, today: string): Issue | null {
  if (issueDate <= today) return null;
  return issue('BG-DATE', 'issueDate', {
    bg: 'Датата на издаване е в бъдещето — документът се издава с днешна дата.',
    en: 'The issue date is in the future — a document is issued with today’s date.',
  });
}

export function issueChecks(input: InvoiceInput, calc: Calculated): Issue[] {
  const found: Issue[] = [];
  const t = calc.totals;
  if ([t.lineExtension, t.taxExclusive, t.vat, t.taxInclusive, t.payable].some(tooBig)) {
    found.push(
      issue('BG-MAX', 'lines', {
        bg: 'Сумата на документа е твърде голяма — проверете количествата и цените.',
        en: 'The document total is too large — check the quantities and prices.',
      }),
    );
  }
  if (input.typeCode === '381' && isNegative(t.taxExclusive)) {
    found.push(
      issue('BG-SIGN', 'lines', {
        bg: 'В кредитното известие сумите се въвеждат с плюс — то само намалява фактурата.',
        en: 'Amounts in a credit note are entered as positive — the note itself reduces the invoice.',
      }),
    );
  }
  const earliest =
    input.taxPointDate && input.taxPointDate < input.issueDate
      ? input.taxPointDate
      : input.issueDate;
  if (input.dueDate && input.dueDate < earliest) {
    found.push(
      issue(
        'BG-DUE',
        'dueDate',
        {
          bg: 'Падежът е преди датата на документа — проверете го.',
          en: 'The due date is before the document date — please check it.',
        },
        'warning',
      ),
    );
  }
  if (input.seller.address.countryCode === 'BG' && input.buyer.address.countryCode === 'BG') {
    input.lines.forEach((line, index) => {
      const rate = line.vat.rate;
      if (line.vat.category !== 'S' || rate === undefined) return;
      if (BG_VAT_RATES.some((known) => cmp(known, dec(rate)) === 0)) return;
      found.push(
        issue('BG-RATE', `lines.${index}.vat.rate`, {
          bg: 'Ставката на ДДС в България е 20 % или 9 % (чл. 66 ЗДДС).',
          en: 'The Bulgarian VAT rate is 20% or 9% (Art. 66 of the VAT Act).',
        }),
      );
    });
  }
  const intraCommunity = input.lines.some((line) => line.vat.category === 'K');
  if (
    intraCommunity &&
    (input.buyer.vatId?.toUpperCase().startsWith('BG') ||
      input.delivery?.address?.countryCode === 'BG')
  ) {
    found.push(
      issue('BG-ICS', 'buyer.vatId', {
        bg: 'Вътреобщностната доставка е до друга държава членка: получателят е с ДДС номер от нея и стоката се доставя извън България (чл. 7 ЗДДС).',
        en: 'An intra-Community supply goes to another member state: the buyer has a VAT number there and the goods are delivered outside Bulgaria (Art. 7 of the VAT Act).',
      }),
    );
  }
  return found;
}

/** Отказът при бъдеща дата — по външните граници (формата, API-то, проформата), с деня в България. */
export function rejectFutureDate(issueDate: string, today = sofiaToday()): void {
  const found = futureIssueDate(issueDate, today);
  if (found) throw new IssueRejected([found]);
}

/** Отказва документа при грешка на издателя; връща само предупрежденията. */
export function assertIssuable(input: InvoiceInput, calc: Calculated): Issue[] {
  const checks = issueChecks(input, calc);
  const refused = checks.filter((found) => found.severity === 'fatal');
  if (refused.length > 0) throw new IssueRejected(refused);
  return checks;
}
