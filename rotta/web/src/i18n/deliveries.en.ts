import type { deliveriesIt } from './deliveries.it';

export const deliveriesEn: Record<keyof typeof deliveriesIt, string> = {
  'deliveries.action': 'Deliveries',
  'deliveries.title': 'Deliveries by {name}',
  'deliveries.lead':
    'Deliveries completed in the calendar month. Only the driver and managers (Manager and above) can see them.',
  'deliveries.prev': 'Previous month',
  'deliveries.next': 'Next month',
  'deliveries.total': 'deliveries this month',
  'deliveries.pending': 'To check: {n}',
  'deliveries.lastCheck': 'Last check: {date}',
  'deliveries.neverChecked': 'Never checked',
  'deliveries.check': 'Reset after checking',
  'deliveries.checkConfirm':
    'Have you checked {n} deliveries by {name}? The “to check” counter goes back to zero; the month’s history stays.',
  'deliveries.checkDone': 'Check recorded.',
  'deliveries.changed':
    'More deliveries arrived in the meantime: check the new number and try again.',
  'deliveries.csv': 'Download CSV',
  'deliveries.empty': 'No deliveries this month.',
  'deliveries.checked': 'checked',
  'deliveries.unchecked': 'to check',
  'deliveries.failed': 'Not delivered: {n} (not counted)',
  'deliveries.checks': 'Checks this month',
  'deliveries.checkCount': '{n} deliveries',
  'deliveries.checkCount.one': '{n} delivery',
  'deliveries.truncated': 'The month has more than 5000 rows: the most recent are shown.',
  'deliveries.trip': 'Trip {ref}',
};
