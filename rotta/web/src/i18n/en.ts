import type { Messages } from './it';
import { billingEn } from './billing.en';
import { contractEn } from './contract.en';
import { noticeEn } from './notice.en';
import { deadlinesEn } from './deadlines.en';
import { tachoEn } from './tacho.en';
import { documentsEn } from './documents.en';
import { invoicesEn } from './invoices.en';
import { marginEn } from './margin.en';
import { portalEn } from './portal.en';
import { mapEn } from './map.en';
import { assignEn } from './assign.en';
import { deliveriesEn } from './deliveries.en';
import { reportsEn } from './reports.en';
import { registryImportEn } from './registry-import.en';
import { routeEn } from './route.en';
import { commesseEn } from './commesse.en';
import { planningEn } from './planning.en';
import { stopDetailEn } from './stop-detail.en';
import { readReceiptsEn } from './read-receipts.en';
import { depotEn } from './depot.en';
import { fuelEn } from './fuel.en';
import { payrollEn } from './payroll.en';
import { absencesEn } from './absences.en';
import { trasferteEn } from './trasferte.en';
import { maintenanceEn } from './maintenance.en';
import { paymentsEn } from './payments.en';
import { etaEn } from './eta.en';
import { teleEn } from './telematics.en';
import { masterEn } from './master.en';
import { tripsEn } from './trips.en';
import { teamEn } from './team.en';
import { setupEn } from './setup.en';
import { tariffsEn } from './tariffs.en';
import { optimizeEn } from './optimize.en';
import { palletsEn } from './pallets.en';
import { fuelTollEn } from './fueltoll.en';
import { integrationsEn } from './integrations.en';
import { sdiEn } from './sdi.en';
import { aiEn } from './ai.en';

export const en: Messages = {
  appName: 'Rotta',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.loading': 'Loading…',
  'common.pageFailed':
    'The page could not be loaded: a new version of Rotta has probably been released. Reload to update it.',
  'common.reload': 'Reload',
  'common.retry': 'Try again',
  'common.add': 'Add',
  'common.edit': 'Edit',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.copyFailed': 'Could not copy: select the link and copy it by hand.',
  'common.done': 'Done',
  'common.none': 'None',
  'common.optional': 'optional',
  'common.search': 'Search',
  'common.noMatches': 'No results for “{q}”.',
  'error.generic': 'Something went wrong. Try again shortly.',
  'error.offline': 'No connection to the server.',
  'error.forbidden': 'Your role cannot do this.',
  'error.notFound': 'Not found: a colleague may have removed it.',
  'error.validation': 'Check the highlighted fields.',
  'error.expired': 'Subscription expired: data can be read, not changed.',
  'error.rateLimited': 'Too many attempts. Wait a minute and try again.',

  'login.title': 'Sign in to the office',
  'login.lead': "Plan the trips and follow the day's deliveries.",
  'login.language': 'Language',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.working': 'Signing in…',
  'login.err.invalid': 'Wrong email or password.',
  'login.err.noOffice': 'This account has no office access. Drivers use the Rotta app.',
  'login.err.changePassword': 'This account uses a temporary password: change it in the app first.',
  'login.err.rate': 'Too many attempts. Try again in a few minutes.',
  'totp.title': 'Verification code',
  'totp.lead': 'Open your authenticator app and type the 6-digit code.',
  'totp.setupTitle': 'Turn on two-step verification',
  'totp.setupLead':
    'Scan the code with an authenticator app (for example Google Authenticator), then type the code it shows.',
  'totp.code': 'Code',
  'totp.submit': 'Verify',
  'totp.manualKey': 'Cannot scan the code? Enter this key in the app:',
  'totp.back': 'Go back',
  'totp.err': 'Invalid or already used code. Wait for the next one and try again.',

  'nav.today': 'Today',
  'nav.plan': 'Plan',
  'nav.trips': 'Trips',
  'nav.drivers': 'Drivers',
  'nav.fleet': 'Fleet',
  'nav.customers': 'Customers',
  'nav.settings': 'Settings',
  'nav.logout': 'Sign out',
  'nav.group.work': 'Operations',
  'nav.group.talk': 'Communication',
  'nav.group.records': 'Records',
  'nav.group.checks': 'Checks',
  'nav.group.admin': 'Finance',
  'nav.group.account': 'Account',
  'live.on': 'Live',
  'live.off': 'Reconnecting…',
  'company.switch': 'Switch company',

  'date.prev': 'Previous day',
  'date.next': 'Next day',
  'date.today': 'Today',
  'date.weekPrev': 'Previous week',
  'date.weekNext': 'Next week',
  'date.thisWeek': 'This week',

  'board.title': 'Today',
  'board.stopsDone': 'stops closed',
  'board.late': 'late',
  'board.failed': 'with problems',
  'board.onRoad': 'drivers on the road',
  'board.empty': 'No trips on this day.',
  'board.noDriver': 'No driver',
  'board.noVehicle': 'No vehicle',
  'board.liveHidden': 'Only the roles chosen by the owner see the trip state.',

  'fleet.title': 'Fleet',
  'fleet.vehicles': 'Trucks',
  'fleet.trailers': 'Trailers',
  'fleet.plate': 'Plate',
  'fleet.description': 'Description',
  'fleet.new': 'Add vehicle',
  'fleet.empty': 'No vehicles yet.',
  'fleet.plateHint': '2 to 15 characters: letters, digits, spaces or dashes.',
  'fleet.err.plate': 'Invalid plate: use 2 to 15 letters, digits, spaces or dashes.',
  'fleet.err.PLATE_EXISTS': 'This plate is already registered.',

  'customers.title': 'Customers',
  'customers.new': 'New customer',
  'customers.empty': 'No customers yet.',
  'customers.name': 'Company name',
  'customers.vat': 'VAT number',
  'customers.email': 'Email',
  'customers.phone': 'Phone',
  'customers.address': 'Address',
  'customers.podEmail': 'Email the proof of delivery',
  'customers.podEmailLead':
    'After each delivery the customer gets the PDF with signature and photos at the address above.',
  'nav.km': 'Km',
  'nav.master': 'Master',
  'sub.trial': 'Free trial until {at}.',
  'sub.soon': 'The subscription ends on {at}.',
  'sub.expired': 'Subscription ended on {at}: you can view and export your data, but not add new.',
  'customers.search': 'Search a customer',

  'export.title': 'Export all data',
  'export.lead':
    "An archive with all the company's data (Data Act). It downloads once, within 24 hours.",
  'export.start': 'Prepare the archive',
  'export.QUEUED': 'Queued…',
  'export.RUNNING': 'Preparing…',
  'export.READY': 'Ready to download',
  'export.FAILED': 'Failed. Try again.',
  'export.download': 'Download',
  'export.downloaded': 'Downloaded.',
  'nav.messages': 'Messages',
  'chat.title': 'Messages',
  'chat.pick': 'Pick a driver to read the messages.',
  'chat.empty': 'No messages. Write the first one.',
  'chat.none': 'No drivers yet.',
  'chat.placeholder': 'Write to {name}…',
  'chat.send': 'Send',
  'chat.readOnly': 'Your role can only read the messages.',
  'chat.read': 'Read',
  'chat.delivered': 'Sent',
  'chat.inactive': 'Deactivated driver: no longer receives messages.',
  'chat.retention': 'Messages delete themselves after 90 days.',
  'chat.unread': '{n} unread',
  'chat.unread.one': '{n} unread',
  'chat.open': 'Write to the driver',
  'chat.sendFailed': 'Message not sent. Try again.',
  'chat.keys': 'Enter sends the message, Shift+Enter starts a new line.',
  ...masterEn,
  ...tripsEn,
  ...teamEn,
  ...setupEn,
  ...tariffsEn,
  ...optimizeEn,
  ...palletsEn,
  ...fuelTollEn,
  ...integrationsEn,
  ...sdiEn,
  ...aiEn,
  ...billingEn,
  ...contractEn,
  ...noticeEn,
  ...deadlinesEn,
  ...tachoEn,
  ...documentsEn,
  ...invoicesEn,
  ...marginEn,
  ...portalEn,
  ...mapEn,
  ...assignEn,
  ...deliveriesEn,
  ...reportsEn,
  ...registryImportEn,
  ...routeEn,
  ...commesseEn,
  ...planningEn,
  ...stopDetailEn,
  ...readReceiptsEn,
  ...depotEn,
  ...fuelEn,
  ...payrollEn,
  ...absencesEn,
  ...trasferteEn,
  ...maintenanceEn,
  ...paymentsEn,
  ...etaEn,
  ...teleEn,
};
