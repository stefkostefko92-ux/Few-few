import type { aiIt } from './ai.it';

/** Orders from documents: the AI draft, to check and save (SPEC inv. 108) — English. */
export const aiEn: Record<keyof typeof aiIt, string> = {
  'aid.action': 'From a document',
  'aid.title': 'Order from a document',
  'aid.lead':
    'Upload the customer’s order as a PDF or paste the email text: Rotta prepares a draft order for you to check. Nothing is saved until you press “Save order”.',
  'aid.tab.pdf': 'PDF',
  'aid.tab.text': 'Email text',
  'aid.pdf': 'Order as PDF (up to 10 MB)',
  'aid.text': 'Email text',
  'aid.textHint':
    'Copy the text from your mail program, up to 20,000 characters. Upload an attachment as a PDF.',
  'aid.privacy':
    'The document is read by the Claude model on Google Cloud Vertex AI, in the EU region, only to prepare the draft. Rotta keeps neither the document nor the draft.',
  'aid.run': 'Prepare the draft',
  'aid.running': 'Reading the document: this can take up to a minute.',
  'aid.banner': 'Draft proposed by AI: check every field before saving.',
  'aid.notes': 'From the customer’s document, not checked by the office',
  'aid.stopWarnings': 'Stop {n}: to check',
  'aid.inField': '{field} — {text}',
  'aid.f.windowFrom': 'Time from',
  'aid.f.windowTo': 'Time to',
  'aid.f.packageCount': 'Packages',
  'aid.f.grossWeightGrams': 'Weight',
  'aid.f.palletType': 'Pallets',
  'aid.w.CUSTOMER_NOT_FOUND': 'Customer not found in your registry: pick it from the list.',
  'aid.w.BAD_DATE': 'Invalid date or time: the field is empty.',
  'aid.w.BAD_PRICE': 'Unreadable price: the field is empty.',
  'aid.w.BAD_NUMBER': 'Number out of range: the field is empty.',
  'aid.w.PALLETS_INCOMPLETE': 'Pallets without a type or a count: the fields are empty.',
  'aid.w.STOP_INCOMPLETE': 'A stop without a name or an address was left out: check the document.',
  'aid.w.TOO_MANY_STOPS': 'The document has more than 50 stops: only the first 50 are here.',
  'aid.w.DELIVERY_MISSING': 'The document has no delivery: add one before saving.',
  'aid.w.STOP_OTHER_DAY':
    'The document gives this stop a different day from the order: the time was not filled in.',
  'aid.w.other': 'Check this item in the document.',
  'aid.err.EMPTY': 'Choose a PDF or paste the email text.',
  'aid.err.NOT_PDF': 'The file is not a PDF.',
  'aid.err.TOO_LARGE': 'The PDF is larger than 10 MB.',
  'aid.err.MODULE_OFF':
    'Orders from documents are not active. The owner turns them on in Integrations.',
  'aid.err.AI_NOT_CONFIGURED':
    'The service is not available yet. Enter the order by hand and try again later.',
  'aid.err.AI_REFUSED': 'The model did not process this document. Enter the order by hand.',
  'aid.err.AI_TRUNCATED':
    'The document is too long for one order. Upload part of it or enter the order by hand.',
  'aid.err.AI_UNREADABLE': 'The model’s answer could not be read. Try again.',
  'aid.err.AI_INPUT_REJECTED':
    'The document cannot be read: it may be damaged or password-protected.',
  'aid.err.AI_BUSY': 'The service is busy. Try again in a few minutes.',
  'aid.err.AI_UNAVAILABLE': 'The service is not responding. Try again later.',
  'aid.err.AI_DAILY_LIMIT':
    'Your company has reached the maximum number of documents for today. Try again tomorrow.',
  'aid.err.AI_PLATFORM_LIMIT':
    'The service has reached the maximum number of documents for today. Enter the order by hand or try again tomorrow.',
  'aid.mark': 'From AI draft',
  'aid.markHint': 'Saved from a draft proposed by AI and checked by the office.',
  'aid.mod.title': 'Orders from documents',
  'aid.mod.intro':
    'You upload the customer’s order (a PDF or the email text) and Rotta proposes a draft order to check and save. The document is read by the Claude model on Google Cloud Vertex AI, in the EU region, only to prepare the draft: Google Cloud EMEA Limited is a sub-processor. Rotta keeps neither the document nor the draft; the log only records that a reading took place, without content. The draft is an AI proposal: the person who checks it decides. It is turned on by accepting the version of the data processing agreement that describes it.',
  'aid.mod.enabled': 'Orders from documents active (agreement version {v}).',
  'aid.mod.disableHint':
    'If you turn them off, the “From a document” button disappears; orders already saved stay.',
  'aid.mod.enable': 'Turn on orders from documents',
  'aid.mod.disable': 'Turn off orders from documents',
  'aid.off': 'Orders from documents are not active. The owner turns them on.',
};
