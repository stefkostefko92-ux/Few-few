import type { fuelIt } from './fuel.it';

/** The fuel share on the invoice (SPEC inv. 90; art. 83-bis c. 5-bis DL 112/2008) — English. */
export const fuelEn: Record<keyof typeof fuelIt, string> = {
  'fuel.period': 'Q{q} {y}',
  'fuel.class': 'Class {cls}',
  'invoice.fuel.class': 'MIT vehicle class',
  'invoice.fuel.classNone': 'To choose',
  'invoice.fuel.OK': 'Of which fuel share {amount} ({pct}, class {cls}, {period}).',
  'invoice.fuel.CONTRACT_UNKNOWN':
    'Fuel share: Rotta has no transport contract with this customer valid on the date of the trip. Record it in Customers, stating whether it is in writing.',
  'invoice.fuel.CLASS_UNKNOWN':
    'Fuel share: choose the vehicle class. With a trailer, or without the truck’s mass, Rotta does not infer it.',
  'invoice.fuel.MIT_MISSING':
    'Fuel share: Rotta has no MIT minimum value for class {cls}, {period} (not yet published or not yet entered). If you issue now, the invoice goes out without the share and cannot be changed.',
  'invoice.fuel.recalc': 'The fuel share is recalculated when you save the draft.',
  'invoice.fuel.issuedPending':
    'Some lines do not show the fuel share required by art. 83-bis, comma 5-bis, D.L. 112/2008. An issued invoice is not changed: decide with your adviser whether and how to supplement it.',
  'invoice.fuel.pendingLine': 'Fuel share not shown',
  'invoices.fuelPending': 'Fuel to complete',
  'invoices.onlyFuelPending': 'Only fuel to complete',
  'invoices.noFuelPending': 'No invoice this year has a fuel share to complete.',
  'fleet.massKg': 'Gross laden mass (kg)',
  'fleet.massHint':
    'From the registration certificate. It sets the MIT class of the fuel share. For a road tractor the class is chosen on the invoice.',
  'fleet.err.massKg': 'A whole number from 500 to 60,000.',
  'contracts.action': 'Contract',
  'contracts.title': 'Transport contracts with {name}',
  'contracts.lead':
    'For transport services for third parties performed from 24/10/2026 under a contract not in writing, art. 83-bis, comma 5-bis, D.L. 112/2008 (introduced by D.L. 193/2026, awaiting conversion) requires the invoice to show separately the share of the price resulting from MIT’s minimum values. A contract lacking even one of the elements of art. 6, comma 3, D.Lgs. 286/2005 is deemed not made in writing (comma 6).',
  'contracts.empty':
    'No contract recorded: on this customer’s invoices the fuel share stays to be completed.',
  'contracts.validFrom': 'Valid from',
  'contracts.written': 'In writing',
  'contracts.notWritten': 'Not in writing',
  'contracts.elements': 'Elements present (art. 6 c. 3 D.Lgs. 286/2005)',
  'contracts.letter': 'Letter {l}',
  'contracts.letters': 'Letters: {list}',
  'contracts.noLetters': 'No letter given',
  'contracts.missing':
    'Letters {list} are missing. Under art. 6, comma 6, D.Lgs. 286/2005 a contract lacking even one of the elements of comma 3 is deemed not made in writing. For contracts before 24/10/2026 (letter c-bis), check with your adviser.',
  'contracts.markNotWritten': 'Mark as not in writing',
  'contracts.note': 'Note (optional)',
  'contracts.add': 'Record the contract',
  'contracts.delete': 'Delete the contract',
  'contracts.deleteConfirm':
    'The contract is deleted. Drafts recalculate the fuel share; issued invoices do not change.',
  'contracts.err.CONTRACT_EXISTS': 'A contract valid from this date already exists.',
  'contracts.hint':
    'Rotta records your choice and does not judge the contract: if in doubt, ask your adviser.',
  'master.tab.fuel': 'MIT fuel',
  'mfuel.title': 'Minimum and maximum fuel-cost percentages published by MIT',
  'mfuel.lead':
    'Copy MIT’s values by quarter and class by hand (art. 83-bis c. 5-bis DL 112/2008): Rotta never downloads them. Drafts use them at once; issued invoices do not change.',
  'mfuel.year': 'Year',
  'mfuel.quarter': 'Quarter',
  'mfuel.class': 'Class',
  'mfuel.min': 'Minimum (%)',
  'mfuel.max': 'Maximum (%)',
  'mfuel.source': 'Source (MIT https link)',
  'mfuel.published': 'Published on',
  'mfuel.save': 'Save the value',
  'mfuel.saved': 'Value saved.',
  'mfuel.replaces': 'This quarter and class already have a value: you are replacing it.',
  'mfuel.empty': 'No value entered: invoices under an unwritten contract stay to be completed.',
  'mfuel.delete': 'Delete the value',
  'mfuel.deleteConfirm':
    'The value is deleted. Drafts go back to “to complete”; issued invoices do not change.',
  'mfuel.err.pct': 'A percentage from 0 to 100 with at most two decimals, for example 20.50.',
  'mfuel.err.order': 'The minimum cannot be above the maximum.',
  'mfuel.err.url': 'A link starting with https://',
  'mfuel.col.period': 'Period',
  'mfuel.col.range': 'Minimum – maximum',
  'mfuel.col.source': 'Source',
};
