import { filledRows } from './form.js';

/**
 * Пътят на грешката (от схемата или правилата) → полето във формата, както го вижда човекът: етикетът, номерът
 * на реда и атрибутът `name`. Редовете във входа са без празните — тук се връща мястото във формата.
 */
export type IssueField = { labelKey: string | null; row: number | null; field: string | null };

const LINE: Array<[RegExp, string, string]> = [
  [/^name$/, 'name', 'app.doc.lineName'],
  [/^quantity$/, 'quantity', 'app.doc.quantity'],
  [/^unitCode$/, 'unitCode', 'app.doc.unit'],
  [/^netPrice$/, 'netPrice', 'app.doc.price'],
  [/^vat\.category$|^vat$/, 'category', 'app.doc.category'],
  [/^vat\.rate$/, 'rate', 'app.doc.vatRate'],
  [/^allowanceCharges\b/, 'discount', 'app.doc.discount'],
];

const FIELDS: Record<string, [field: string, labelKey: string]> = {
  typeCode: ['typeCode', 'app.doc.type'],
  seriesId: ['seriesId', 'app.doc.series'],
  issueDate: ['issueDate', 'app.doc.issueDate'],
  taxPointDate: ['taxPointDate', 'app.doc.taxPointDate'],
  dueDate: ['dueDate', 'app.doc.dueDate'],
  currency: ['currency', 'app.doc.currency'],
  eurExchangeRate: ['eurExchangeRate', 'app.doc.rate'],
  buyerReference: ['buyerReference', 'app.doc.buyerReference'],
  orderReference: ['orderReference', 'app.doc.orderReference'],
  paymentTerms: ['paymentTerms', 'app.doc.terms'],
  annulReason: ['annulReason', 'app.annul.reason'],
  sendPeppol: ['sendPeppol', 'app.peppol.sendOnIssue'],
  'preceding.reason': ['preceding[reason]', 'app.doc.noteReason'],
  'advance.number': ['advance[number]', 'app.doc.advanceNumber'],
  precedingInvoices: ['preceding[number]', 'app.doc.precedingNumber'],
  'precedingInvoices.0.number': ['preceding[number]', 'app.doc.precedingNumber'],
  'precedingInvoices.0.issueDate': ['preceding[issueDate]', 'app.doc.precedingDate'],
  vatExemptions: ['exemption[reason]', 'app.doc.exemptionReason'],
  'vatExemptions.0.category': ['exemption[category]', 'app.doc.exemptionCategory'],
  'vatExemptions.0.reason': ['exemption[reason]', 'app.doc.exemptionReason'],
  'vatExemptions.0.reasonCode': ['exemption[code]', 'app.doc.exemptionCode'],
  'buyer.name': ['buyer[name]', 'app.doc.buyerName'],
  'buyer.legalId': ['buyer[legalId]', 'app.doc.buyerEik'],
  'buyer.vatId': ['buyer[vatId]', 'app.doc.buyerVat'],
  'buyer.address.street': ['buyer[street]', 'app.doc.street'],
  'buyer.address.city': ['buyer[city]', 'app.doc.city'],
  'buyer.address.postalCode': ['buyer[postalCode]', 'app.doc.postalCode'],
  'buyer.address.countryCode': ['buyer[countryCode]', 'app.doc.country'],
  'buyer.contact.email': ['buyer[email]', 'app.doc.buyerEmail'],
  'buyer.electronicAddress': ['buyer[eValue]', 'app.peppol.eValue'],
  'buyer.electronicAddress.scheme': ['buyer[eScheme]', 'app.peppol.eScheme'],
  'buyer.electronicAddress.value': ['buyer[eValue]', 'app.peppol.eValue'],
  'payment.meansCode': ['payment[meansCode]', 'app.doc.means'],
  'payment.accountId': ['payment[accountId]', 'app.doc.iban'],
  'payment.bic': ['payment[bic]', 'app.doc.bic'],
  'delivery.date': ['delivery[date]', 'app.doc.delivery.date'],
  'delivery.address.countryCode': ['delivery[countryCode]', 'app.doc.delivery.countryCode'],
  'delivery.address.street': ['delivery[street]', 'app.doc.delivery.street'],
  'delivery.address.city': ['delivery[city]', 'app.doc.delivery.city'],
  'delivery.address.postalCode': ['delivery[postalCode]', 'app.doc.delivery.postalCode'],
};

export function issueField(path: string, body: unknown): IssueField {
  const line = /^lines\.(\d+)(?:\.(.+))?$/.exec(path);
  if (line) {
    const at = filledRows(body)[Number(line[1])]?.at;
    const row = at === undefined ? null : at + 1;
    const known = LINE.find(([pattern]) => pattern.test(line[2] ?? ''));
    if (!known) return { labelKey: null, row, field: null };
    return {
      labelKey: known[2],
      row,
      field: at === undefined ? null : `lines[${at}][${known[1]}]`,
    };
  }
  if (path.startsWith('notes')) return { labelKey: 'app.doc.note', row: null, field: 'note' };
  const known = FIELDS[path];
  return known
    ? { labelKey: known[1], row: null, field: known[0] }
    : { labelKey: null, row: null, field: null };
}
