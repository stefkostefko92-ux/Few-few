import type { paymentsIt } from './payments.it';

/** Payments, receivables and payables, subcontracted carriers (SPEC inv. 95) — English. */
export const paymentsEn: Record<keyof typeof paymentsIt, string> = {
  'nav.carriers': 'Subcontractors',

  'pay.receivedTitle': 'Payments received',
  'pay.due': 'Due',
  'pay.paid': 'Received',
  'pay.outstanding': 'Outstanding',
  'pay.splitHint':
    'Split payment: the customer pays the taxable amount, the VAT goes to the Treasury.',
  'pay.empty': 'No payments recorded.',
  'pay.date': 'Date received',
  'pay.amount': 'Amount received',
  'pay.note': 'Note (optional)',
  'pay.add': 'Record the payment',
  'pay.remove': 'Delete the payment',
  'pay.removeConfirm': 'The payment is removed and the amount goes back to outstanding.',
  'pay.settled': 'Settled on {date}',
  'pay.err.OVERPAID': 'The amount is more than what is outstanding.',
  'pay.err.BEFORE_ISSUE': 'The payment date is before the invoice date.',
  'pay.err.FUTURE_DATE': 'The date cannot be in the future.',
  'pay.err.NOT_ISSUED': 'Payments are recorded only on issued invoices.',
  'pay.warn.DUE_OVER_60':
    'Due date more than 60 days after the invoice date: for road haulage the limit is normally 60 days, unless voluntary sector agreements apply (art. 83-bis(12) DL 112/2008). Indicative, not legal advice.',
  'pay.truncated': 'The 500 oldest invoices are shown: record payments to see the later ones.',

  'pay.receivables': 'To collect',
  'pay.payables': 'To pay',
  'pay.receivables.empty': 'No invoices to collect.',
  'pay.payables.empty': 'No subcontractor invoices to pay.',
  'pay.issuedOn': 'issued on {date}',
  'pay.dueOn': 'due on {date}',
  'pay.stage.OPEN': 'Within terms',
  'pay.stage.OVERDUE': 'Overdue by {n} days',
  'pay.stage.INTEREST': 'Late-payment interest',
  'pay.stage.SANCTION': 'Penalty risk',
  'pay.legalNote':
    'Indicative signals: late-payment interest can run from the day after the agreed due date (art. 4 Legislative Decree 231/2002) and at the latest from day 61 after the invoice date (art. 83-bis(13) DL 112/2008); from day 91 the customer who pays late risks the penalty (para. 14): for “To collect” that is your customer, for “To pay” your company. Rotta does not calculate interest or penalties. Not legal advice.',

  'terms.title': 'Payment terms',
  'terms.days': 'Days from the invoice date',
  'terms.eom': 'End of month',
  'terms.hint': 'New invoices take their due date from here. Empty: no due date.',
  'terms.save': 'Save the terms',
  'terms.saved': 'Terms saved: they apply to new invoices.',
  'terms.warn.DUE_OVER_60':
    'With these terms the due date can go beyond 60 days after the invoice date: for road haulage the limit is normally 60 days, unless voluntary sector agreements apply (art. 83-bis(12) DL 112/2008). Indicative, not legal advice.',

  'invoice.dueAuto': 'Empty: {date} under the customer’s terms.',
  'invoice.dueNone': 'Empty: no due date (the customer has no payment terms).',
  'invoice.err.DUE_BEFORE_ISSUE': 'The due date cannot be before the invoice date.',

  'contracts.consent':
    'The customer allows subcontracting the carriage (art. 6-ter Legislative Decree 286/2005)',
  'contracts.consentChip': 'Subcontracting allowed',

  'cost.carrier': 'Subcontractor',
  'cost.carrier.none': 'Not given',
  'cost.warn.NO_CARRIER': 'Subcontractor not given',
  'cost.warn.NO_ALBO': 'Hauliers’ register (Albo) number not entered',
  'cost.warn.REGULARITY_MISSING':
    'The date of the subcontractor’s compliance certificate is missing',
  'cost.warn.REGULARITY_STALE':
    'Compliance certificate older than 3 months on the trip date (by law the date of the subcontract counts)',
  'cost.warn.NO_CONSENT': 'No consent to subcontracting recorded in the contract with the customer',

  'car.title': 'Subcontractors',
  'car.lead':
    'The carriers you hand trips to. The check is yours to make (Albo portal or DURC): Rotta only records its date and flags, as an indication, a hauliers’ register (Albo) number not entered and a certificate older than 3 months (art. 83-bis(4-bis) and (4-sexies) DL 112/2008; art. 6-ter(1) Legislative Decree 286/2005). Not legal advice.',
  'car.new': 'New subcontractor',
  'car.edit': 'Edit subcontractor',
  'car.empty': 'No subcontractors. Add the first one to link it to subcontracting costs.',
  'car.name': 'Company name',
  'car.vat': 'VAT number',
  'car.albo': 'Hauliers’ register (Albo) number',
  'car.alboShort': 'Albo {n}',
  'car.noAlbo': 'Albo number not entered',
  'car.regularityOn': 'Date of the compliance certificate',
  'car.regularityHint':
    'Date of the certificate of wage, social security and insurance compliance (DURC or Albo portal).',
  'car.regularity.missing': 'Compliance to check',
  'car.regularity.valid': 'Check within 3 months until {date}',
  'car.regularity.stale': 'Check older than 3 months since {date}',
  'car.active': 'Active',
  'car.inactive': 'Inactive',
  'car.invoices': 'Invoices',
  'car.err.FUTURE_DATE': 'The date cannot be in the future.',
  'car.err.BEFORE_ISSUE': 'The payment cannot be before the invoice date.',
  'car.err.DUPLICATE': 'This invoice is already recorded for the subcontractor.',
  'car.err.DUE_BEFORE_ISSUE': 'The due date cannot be before the invoice date.',
  'car.err.IN_USE': 'The subcontractor has costs or invoices: it is not deleted, deactivate it.',
  'car.delete': 'Delete',
  'car.deleteConfirm':
    '{name} is deleted with its data. Only possible when it has no costs or invoices: otherwise deactivate it.',

  'car.inv.title': 'Invoices from {name}',
  'car.inv.empty': 'No invoices recorded.',
  'car.inv.number': 'Invoice number',
  'car.inv.date': 'Invoice date',
  'car.inv.amount': 'Amount including VAT',
  'car.inv.due': 'Due date (optional)',
  'car.inv.dueHint': 'Empty: 60 days after the invoice date.',
  'car.inv.note': 'Note (optional)',
  'car.inv.add': 'Add the invoice',
  'car.inv.markPaid': 'Mark paid today',
  'car.inv.over60': 'Due beyond 60 days',
  'car.inv.paidOn': 'Paid on {date}',
  'car.inv.delete': 'Delete the invoice',
  'car.inv.deleteConfirm': 'The invoice is removed from the schedule.',
};
