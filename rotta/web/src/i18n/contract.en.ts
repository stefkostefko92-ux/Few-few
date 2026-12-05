import type { contractIt } from './contract.it';

export const contractEn: Record<keyof typeof contractIt, string> = {
  'contract.button': 'Contract',
  'contract.blank': 'Contract for a company not created yet',
  'contract.title': 'Subscription contract',
  'contract.titleFor': 'Contract — {name}',
  'contract.lead':
    'Carbon Stealth VCC’s details are already in the contract: fill in only the customer company. The PDF holds the terms, the Art. 28 GDPR agreement and the signature lines.',
  'contract.ragioneSociale': 'Company name',
  'contract.partitaIva': 'VAT number or EIK',
  'contract.partitaIvaHint':
    'E.g. IT01234567890; for Bulgarian companies without VAT, the 9-digit EIK.',
  'contract.sedeLegale': 'Registered address (in full)',
  'contract.codiceFiscale': 'Tax code (if different)',
  'contract.email': 'Email',
  'contract.pec': 'Certified email (PEC, optional)',
  'contract.rappresentante': 'Legal representative',
  'contract.qualifica': 'Acting as',
  'contract.download': 'Download the contract (PDF)',
  'contract.err':
    'Check the details: the VAT number must be an EU one with the country prefix, or a Bulgarian EIK.',
  'contract.useBuiltIn': 'Use Rotta’s texts (version {version})',

  'closure.title': 'End of contract',
  'closure.lead':
    'Ask to end the contract: for 60 days you can still export the data and move to another provider; then all the company’s data is deleted. Until then you can cancel.',
  'closure.name': 'Type the company name: {name}',
  'closure.request': 'Ask to end the contract',
  'closure.scheduled':
    'Ending requested: the data will be deleted on {at}. Export what you need first.',
  'closure.cancel': 'Cancel the ending',
  'closure.err.name': 'The name does not match.',
  'closure.err.reauth': 'Wrong password or code.',
  'closure.err.already': 'The ending has already been requested.',
};
