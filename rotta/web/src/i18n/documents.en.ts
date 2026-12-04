import type { documentsIt } from './documents.it';

export const documentsEn: Record<keyof typeof documentsIt, string> = {
  'settings.company': 'Company details',
  'company.lead':
    'They appear as the carrier on the consignment note and the CMR. The VAT number is changed from the subscription.',
  'company.name': 'Name in Rotta',
  'company.vatNumber': 'VAT number',
  'company.legalName': 'Legal name',
  'company.taxCode': 'Tax code',
  'company.address': 'Address',
  'company.postalCode': 'Postcode',
  'company.city': 'Town',
  'company.province': 'Province',
  'company.country': 'Country (ISO, 2 letters)',
  'company.phone': 'Phone',
  'company.email': 'Email',
  'company.pec': 'PEC',
  'company.alboNumber': 'Road haulage register number (Albo)',
  'company.save': 'Save company details',
  'company.saved': 'Company details saved.',
  'company.err.INFO_CONTACT_MISSING':
    'The Attendance module uses this e-mail or PEC as the contact for the drivers’ rights: first enter a privacy contact in Settings → Payroll.',
  'company.invalid': 'Check the highlighted fields: {fields}.',
  'company.err.taxCode':
    'Invalid tax code: 11 digits for a company, 16 characters for a person. Check the last character too.',
  'company.err.iban':
    'Invalid IBAN: check the digits (Italian IBANs have 27 characters, e.g. IT60 X054 …).',
  'company.err.province': 'Write the province code, e.g. MI.',
  'company.err.postalCode': 'An Italian postcode has 5 digits.',
  'company.err.country': 'Two letters, e.g. IT.',
  'company.err.email': 'Invalid email address.',
  'company.err.reaOffice': 'Province code of the Chamber of Commerce, e.g. MI.',
  'company.err.other': 'Invalid value.',
  'editor.cmr': 'Consignment note / CMR details',
  'editor.cmrHint':
    'If left empty, the sender is the trip’s previous pickup and the consignee is this stop. Empty boxes are filled in by hand on paper.',
  'editor.consignorName': 'Sender',
  'editor.consignorAddress': 'Sender’s address',
  'editor.consigneeName': 'Consignee (if different)',
  'editor.packaging': 'Packing',
  'editor.marks': 'Marks and numbers',
  'editor.weightKg': 'Gross weight (kg)',
  'editor.dangerousGoods': 'Dangerous goods (UN number and name)',
  'detail.consignment': 'Consignment note (PDF)',
  'detail.documents': 'Transport documents',
  'detail.documentsLead':
    'The consignment note prints in three originals; it becomes a CMR when pickup and delivery are in different countries.',
  'detail.eftiJson': 'Data for an eFTI platform (JSON)',
  'detail.eftiNote':
    'Rotta is not a certified eFTI platform: the file is for exchange with a certified platform.',
};
