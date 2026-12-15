import type { tachoIt } from './tacho.it';

export const tachoEn: Record<keyof typeof tachoIt, string> = {
  'nav.tacho': 'Tachograph',
  'tacho.title': 'Tachograph and driving times',
  'tacho.driver': 'Driver',
  'tacho.from': 'From',
  'tacho.to': 'To',
  'tacho.upload': 'Upload the card file',
  'tacho.uploadHint':
    'File downloaded from the driver card (.ddd, .c1b, .tgd, .esm). The download deadline moves forward by 28 days on its own.',
  'tacho.uploading': 'Uploading…',
  'tacho.imported': 'Uploaded: {n} activities from {from} to {to}.',
  'tacho.nameMismatch':
    'Careful: the card belongs to {holder}, not to this driver. Check that you chose the right driver.',
  'tacho.err.NOT_DRIVER_CARD':
    'This is not a driver card file (it may be a vehicle file or another type).',
  'tacho.err.CARD_FILE': 'The card file is incomplete or damaged. Download it again.',
  'tacho.err.TOO_LARGE': 'The file is over 2 MB: it is not a driver card file.',
  'tacho.err.span': 'Maximum period: {n} days.',
  'tacho.pickDriver': 'Choose the driver first: the file is linked to their card.',
  'tacho.err.ALREADY_IMPORTED': 'This file has already been uploaded.',
  'tacho.none': 'No data for this period. Upload the driver’s card file.',
  'tacho.lastImport': 'Last upload: {at}',
  'tacho.total': 'Driving in the period: {h}',
  'tacho.disclaimer':
    'Indicative calculation under Regulation (EC) 561/2006, for planning: the official tachograph analysis prevails.',
  'tacho.days': '{n} days',
  'tacho.days.one': '{n} day',
  'tacho.ok': 'No possible infringements in the period.',
  'tacho.infringements': 'Possible infringements',
  'tacho.kind.DRIVING': 'Driving',
  'tacho.kind.WORK': 'Other work',
  'tacho.kind.AVAILABLE': 'Availability',
  'tacho.kind.REST': 'Rest',
  'tacho.kind.UNKNOWN': 'Card not inserted',
  'tacho.inf.CONTINUOUS_DRIVING':
    'Continuous driving of {value} without the 45-minute break (max 4 h 30)',
  'tacho.inf.DAILY_DRIVING': 'Daily driving of {value} (max 10 h)',
  'tacho.inf.DAILY_DRIVING_EXTENSIONS': '{n} days over 9 h in the same week (max 2)',
  'tacho.inf.WEEKLY_DRIVING': 'Weekly driving of {value} (max 56 h)',
  'tacho.inf.FORTNIGHT_DRIVING': 'Driving over two weeks of {value} (max 90 h)',
  'tacho.inf.DAILY_REST': 'Daily rest of only {value} within 24 hours (min 9 h)',
  'tacho.inf.WEEKLY_REST': 'Weekly rest {value} after the previous one (max 6 days)',
};
