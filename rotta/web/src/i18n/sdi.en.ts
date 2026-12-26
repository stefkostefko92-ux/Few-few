import type { sdiIt } from './sdi.it';

/** SdI e-invoices through Invoicetronic with the company’s key (SPEC inv. 106) — English. */
export const sdiEn: Record<keyof typeof sdiIt, string> = {
  'sdi.title': 'SdI e-invoices',
  'sdi.mod.intro':
    'Rotta sends issued invoices to SdI through Invoicetronic, with the API key from your own contract with them, tracks the outcome and reads the invoices your suppliers send you (supplier name and VAT number, document numbers and dates, file name and date received; the list data is kept for 24 months, the file is downloaded when you need it and does not stay in Rotta). You choose Invoicetronic and it is your own provider: Rotta is not a channel accredited to SdI, not an intermediary and not an archiving system. It is turned on by accepting the version of the data processing agreement that describes it.',
  'sdi.mod.enabled': 'SdI e-invoices active (agreement version {v}).',
  'sdi.mod.disableHint':
    'If you turn them off, queued sends are cancelled; those already sent stay, and their outcome is updated again only when you turn them back on.',
  'sdi.mod.enable': 'Turn on SdI e-invoices',
  'sdi.mod.disable': 'Turn off SdI e-invoices',
  'sdi.off': 'SdI e-invoices are not active. The owner turns them on in Integrations.',

  'sdi.key.title': 'Invoicetronic key',
  'sdi.key.none': 'No key yet. Enter the API key of your Invoicetronic account.',
  'sdi.key.current': '{mode} key ending in …{last4}, entered on {date}.',
  'sdi.mode.LIVE': 'Production',
  'sdi.mode.TEST': 'Test',
  'sdi.key.sandbox':
    'Test environment: invoices do not reach the real SdI. Do not use real customer data.',
  'sdi.key.label': 'API key (ik_live_… or ik_test_…)',
  'sdi.key.hint':
    'It is stored encrypted and never shown again. Rotta uses it only to send invoices, read their outcome and read the invoices you receive.',
  'sdi.key.save': 'Check and save the key',
  'sdi.key.replace': 'Replace the key',
  'sdi.key.saved': 'Key checked and saved.',
  'sdi.key.remove': 'Remove the key',
  'sdi.key.removeTitle': 'Remove the key?',
  'sdi.key.removeText':
    'Queued invoices will not be sent. Those already sent stay, but their outcome is not updated until you enter a key for the same environment.',
  'sdi.address':
    'To receive your suppliers’ invoices, give them the Invoicetronic recipient code or register it with the Revenue Agency service. A registered address applies to all incoming invoices, including those you receive today through your accountant. Rotta does not register or change this address.',

  'sdi.seq.title': 'File numbering',
  'sdi.seq.lead':
    'The file name is unique across the whole SdI, from any channel. If you used to send with another program for the same VAT number, enter the last sequence number used there: Rotta continues from the next one.',
  'sdi.seq.next': 'The next file will have sequence number {p}.',
  'sdi.seq.label': 'Last sequence number used elsewhere (up to 5 characters, 0–9 and A–Z)',
  'sdi.seq.save': 'Update the numbering',
  'sdi.seq.saved': 'Numbering updated: the next sequence number is {p}.',

  'sdi.err.SDI_KEY_FORMAT': 'The key starts with ik_live_ or ik_test_ and has no spaces.',
  'sdi.err.SDI_KEY_INVALID': 'Invoicetronic does not recognise the key.',
  'sdi.err.SDI_UNREACHABLE': 'Invoicetronic is not answering. Try again shortly.',
  'sdi.err.SEQ_BACKWARDS':
    'Numbering only moves forward: this value is before the last sequence number Rotta used.',
  'sdi.err.MODULE_OFF': 'SdI e-invoices are not active.',
  'sdi.err.NOT_ISSUED': 'The invoice is not issued.',
  'sdi.err.SDI_NO_KEY':
    'The Invoicetronic key is missing: an administrator enters it in Integrations.',
  'sdi.err.SDI_ALREADY_SENT': 'There is already a send in progress or with an outcome.',
  'sdi.err.SDI_FILE_NAME_TAKEN':
    'The file name is already used. Update the numbering in Integrations and try again.',
  'sdi.err.SDI_KEY_CHANGED': 'The current key is for another environment (test or production).',
  'sdi.err.MARKED_SENT':
    'The invoice is marked as sent: confirm it was not transmitted to SdI through another channel.',
  'sdi.err.SDI_MANAGED':
    'The “sent” state comes from SdI: a send is in progress or has an outcome.',

  'sdi.send.title': 'Sending to SdI',
  'sdi.send.button': 'Send to SdI',
  'sdi.send.again': 'Send again',
  'sdi.send.confirmTitle': 'Send the invoice to SdI?',
  'sdi.send.confirmText':
    'Rotta sends the file through Invoicetronic with your {mode} key. Number, date and amounts stay as issued.',
  'sdi.send.markedText':
    'This invoice is marked as sent. If it was already transmitted to SdI through another channel, do not send it: SdI would reject it as a duplicate.',
  'sdi.send.markedConfirm': 'This invoice was NOT transmitted to SdI through another channel',
  'sdi.send.queued': 'Invoice queued for SdI.',
  'sdi.send.late':
    'More than 12 days have passed since the invoice date (art. 21(4) DPR 633/1972). You can still send it: the assessment stays with you and your advisor.',
  'sdi.attempt': 'Attempt {n}',
  'sdi.identifier': 'SdI identifier {id}',
  'sdi.status.QUEUED': 'Queued',
  'sdi.status.SENT': 'Sent, awaiting outcome',
  'sdi.status.DELIVERED': 'Delivered',
  'sdi.status.NOT_DELIVERABLE': 'Not delivered, but issued',
  'sdi.status.REJECTED': 'Rejected',
  'sdi.status.DUPLICATE': 'Already at SdI',
  'sdi.status.INVALID': 'Invalid file',
  'sdi.status.FAILED': 'Send failed',
  'sdi.hint.REJECTED':
    'SdI rejected the file: the invoice counts as not issued. Fix the problem and send it again by {date} (5 days from the rejection receipt), with the same number and date. If the rejection is about the invoice data, a new send will be rejected again: talk to your advisor.',
  'sdi.hint.NOT_DELIVERABLE':
    'SdI could not deliver it, but the invoice is issued and available to the customer in their reserved area (Fatture e Corrispettivi). You must tell the customer and send them a copy.',
  'sdi.notify': 'Tell the customer: download the PDF copy',
  'sdi.hint.DUPLICATE':
    'SdI already has this invoice from another channel (code 00404): it is issued and no further send is needed. You can mark it as sent.',
  'sdi.hint.INVALID':
    'The file did not pass the Invoicetronic check. The errors are below; if they concern the invoice data, talk to your advisor.',
  'sdi.hint.FAILED': 'The send failed: {reason}.',
  'sdi.fail.COMPANY_ELSEWHERE': 'your VAT number is registered on another Invoicetronic account',
  'sdi.fail.REQUEST': 'Invoicetronic refused the request',
  'sdi.fail.KEY': 'the key is not valid or lacks permissions',
  'sdi.fail.USAGE_LIMIT': 'you reached the limit of your Invoicetronic plan',
  'sdi.fail.KEY_CHANGED': 'the current key is for another environment',
  'sdi.fail.UNREACHABLE': 'Invoicetronic did not answer after several attempts',
  'sdi.fail.NAME_TAKEN': 'the file name is already used: update the numbering in Integrations',
  'sdi.fail.NO_KEY': 'the key was removed',
  'sdi.fail.MODULE_OFF': 'the module was turned off',
  'sdi.fail.NOT_FOUND': 'Invoicetronic no longer finds the send',
  'sdi.fail.OTHER': 'unknown error',
  'sdi.pollStopped': 'The outcome can no longer be read ({reason}): check it in Invoicetronic.',
  'sdi.pollEnded': 'No outcome after 15 days: check it in Invoicetronic.',
  'sdi.errors': 'SdI codes',
  'sdi.managed': 'The “sent” state comes from SdI.',

  'sdi.inbox.link': 'Received invoices',
  'sdi.inbox.title': 'Received invoices',
  'sdi.inbox.lead':
    'Supplier invoices that reached SdI for your VAT number, read from Invoicetronic every hour. Rotta keeps only the list data, for 24 months; the file is downloaded from Invoicetronic when you need it and does not stay in Rotta.',
  'sdi.inbox.empty': 'No invoices received.',
  'sdi.inbox.received': 'Received on {date}',
  'sdi.inbox.doc': 'no. {number} of {date}',
  'sdi.inbox.carrier': 'Subcontractor',
  'sdi.inbox.test': 'Test',
  'sdi.inbox.download': 'Download the file',
  'sdi.inbox.downloaded': 'Downloaded on {date}',
  'sdi.inbox.confirmTitle': 'Download the file?',
  'sdi.inbox.confirmText':
    'The file comes from Invoicetronic: the first download may count as an operation of your plan. Rotta does not keep it.',
  'sdi.inbox.supportNo': 'Platform support does not download received invoice files.',
};
