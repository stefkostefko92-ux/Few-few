import { COMMON_UNITS } from '../einvoice/codes.js';
import { LINE_DISCOUNT, list, NOTE_REASON_PREFIX, record } from './form.js';

/**
 * Обратното: записаният вход на документ → стойностите на формата (за „Анулирай и издай нов“ — новият
 * документ започва като копие на анулирания). Датите и номерът не се пренасят: новият е днешен.
 */
export function inputToFormValues(input: unknown): Record<string, unknown> {
  const doc = record(input);
  const buyer = record(doc['buyer']);
  const address = record(buyer['address']);
  const payment = record(doc['payment']);
  const notes = Array.isArray(doc['notes']) ? doc['notes'] : [];
  const preceding = list(doc['precedingInvoices'])[0] ?? {};
  const exemption = list(doc['vatExemptions'])[0] ?? {};
  const str = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    typeCode: str(doc['typeCode']),
    dueDate: '',
    currency: str(doc['currency']),
    eurExchangeRate: str(doc['eurExchangeRate']),
    buyerReference: str(doc['buyerReference']),
    orderReference: str(doc['orderReference']),
    paymentTerms: str(doc['paymentTerms']),
    note: str(notes.find((n) => typeof n === 'string' && !n.startsWith(NOTE_REASON_PREFIX))),
    preceding: {
      number: str(preceding['number']),
      issueDate: str(preceding['issueDate']),
      reason: str(
        notes.find((n) => typeof n === 'string' && n.startsWith(NOTE_REASON_PREFIX)),
      ).slice(NOTE_REASON_PREFIX.length),
    },
    buyer: {
      name: str(buyer['name']),
      legalId: str(buyer['legalId']),
      vatId: str(buyer['vatId']),
      street: str(address['street']),
      city: str(address['city']),
      postalCode: str(address['postalCode']),
      countryCode: str(address['countryCode']),
      email: str(record(buyer['contact'])['email']),
      eScheme: str(record(buyer['electronicAddress'])['scheme']),
      eValue: str(record(buyer['electronicAddress'])['value']),
    },
    payment: {
      meansCode: str(payment['meansCode']),
      accountId: str(payment['accountId']),
      bic: str(payment['bic']),
    },
    exemption: {
      category: str(exemption['category']),
      reason: str(exemption['reason']),
      code: str(exemption['reasonCode']),
    },
    delivery: {
      date: str(record(doc['delivery'])['date']),
      ...Object.fromEntries(
        ['countryCode', 'street', 'city', 'postalCode'].map((key) => [
          key,
          str(record(record(doc['delivery'])['address'])[key]),
        ]),
      ),
    },
    lines: list(doc['lines']).map((line) => {
      const vat = record(line['vat']);
      const discount = list(line['allowanceCharges']).find((a) => a['isCharge'] === false);
      return {
        name: str(line['name']),
        itemCode: str(line['sellerItemId']),
        quantity: str(line['quantity']),
        unitCode: str(line['unitCode']),
        netPrice: str(line['netPrice']),
        category: str(vat['category']),
        rate: str(vat['rate']),
        discount: discount ? str(discount['percent']) : '',
      };
    }),
  };
}

/** Начините на плащане в списъка на формата (views/app/document-new.ejs). */
const FORM_MEANS = ['30', '10', '48'];

export type LostField =
  | 'lineAmountDiscount'
  | 'documentAllowances'
  | 'prepaidAmount'
  | 'priceBaseQuantity'
  | 'description'
  | 'otherNotes'
  | 'contractReference'
  | 'moreExemptions'
  | 'invoicingPeriod'
  | 'other';

/**
 * Данните от записания вход, за които формата няма поле (документ от API-то, фактура за план с прихващане):
 * „Анулирай и издай нов“ ги назовава, вместо новият документ да излезе с друга сума без предупреждение.
 */
export function lostInForm(input: unknown): LostField[] {
  const doc = record(input);
  const lines = list(doc['lines']);
  const buyer = record(doc['buyer']);
  const payment = record(doc['payment']);
  const has = (from: Record<string, unknown>, ...keys: string[]) =>
    keys.some((key) => from[key] !== undefined && from[key] !== '');
  const some = (value: unknown) => list(value).length > 0;
  const freeNotes = (Array.isArray(doc['notes']) ? doc['notes'] : []).filter(
    (note) => typeof note === 'string' && !note.startsWith(NOTE_REASON_PREFIX),
  );
  const charges = lines.map((line) => list(line['allowanceCharges']));
  // Процентът влиза във формата; сума, база, надбавка или втора отстъпка на реда — не.
  const amountDiscount = charges.some(
    (all) =>
      all.length > 1 ||
      all.some(
        (c) => c['isCharge'] === true || !has(c, 'percent') || has(c, 'amount', 'baseAmount'),
      ),
  );
  const other =
    has(doc, 'roundingAmount') ||
    has(buyer, 'tradingName', 'identifier') ||
    has(record(buyer['address']), 'additionalStreet') ||
    has(record(record(doc['delivery'])['address']), 'additionalStreet') ||
    has(record(buyer['contact']), 'name', 'phone') ||
    has(payment, 'remittanceInformation', 'accountName') ||
    (has(payment, 'meansCode') && !FORM_MEANS.includes(String(payment['meansCode']))) ||
    list(doc['precedingInvoices']).length > 1 ||
    charges
      .flat()
      .some((c) => has(c, 'reasonCode') || (has(c, 'reason') && c['reason'] !== LINE_DISCOUNT)) ||
    lines.some(
      (line) =>
        has(line, 'note', 'classification', 'period') ||
        some(line['attributes']) ||
        !(COMMON_UNITS as readonly string[]).includes(String(line['unitCode'])),
    );
  const checks: Array<[LostField, boolean]> = [
    ['lineAmountDiscount', amountDiscount],
    ['documentAllowances', some(doc['allowanceCharges'])],
    ['prepaidAmount', has(doc, 'prepaidAmount')],
    ['priceBaseQuantity', lines.some((line) => has(line, 'priceBaseQuantity'))],
    ['description', lines.some((line) => has(line, 'description'))],
    ['otherNotes', freeNotes.length > 1],
    ['contractReference', has(doc, 'contractReference')],
    ['moreExemptions', list(doc['vatExemptions']).length > 1],
    ['invoicingPeriod', has(doc, 'invoicingPeriod')],
    ['other', other],
  ];
  return checks.filter(([, lost]) => lost).map(([code]) => code);
}
