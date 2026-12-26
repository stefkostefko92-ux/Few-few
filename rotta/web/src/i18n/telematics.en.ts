import type { teleIt } from './telematics.it';

/** Vehicle telematics (SPEC inv. 109, TELEMATICS module) — English. */
export const teleEn: Record<keyof typeof teleIt, string> = {
  'tele.title': 'Vehicle telematics',
  'tele.off': 'The “Vehicle telematics” module is off. Only the owner can switch it on.',
  'tele.mod.intro':
    'With the module on, Rotta reads the truck’s position from your Webfleet or Geotab account, only while the driver has opened the trip session in the app and is not on a break. These positions follow the same rules as those from the phone (frequency, retention, who sees them) and are marked “from the truck”. Rotta only reads: the device number, coordinates and time; no driver, speed, fuel or mileage. The contract with the telematics provider is yours: the provider is not our sub-processor. You need a clause of the union agreement or of the authorisation that covers this reading, and the notice to drivers (Art. 13 GDPR, Art. 4 Law 300/1970, Art. 1-bis Legislative Decree 152/1997). It is switched on by accepting the version of the data processing agreement that describes it.',
  'tele.mod.enabled': 'Vehicle telematics on (agreement version {v}).',
  'tele.mod.disableHint':
    'If you switch it off, the provider credentials are deleted at once and reading from the truck is turned off in the GPS rules. Positions already accepted stay until they expire.',
  'tele.mod.enable': 'Switch telematics on',
  'tele.mod.disable': 'Switch telematics off',
  'tele.account.title': 'Provider account',
  'tele.account.none': 'No account connected.',
  'tele.account.current': '{provider}, account {label}, user {username}: saved on {date}.',
  'tele.account.lastOk': 'Last successful read: {date}.',
  'tele.account.paused':
    'Reading paused: the provider refused the credentials. Save them again to resume.',
  'tele.account.err.RATE_LIMITED':
    'The last read hit the provider’s limit: Rotta tries again in 5 minutes.',
  'tele.account.err.UNAVAILABLE': 'The last read failed: the provider did not answer.',
  'tele.account.err.BAD_RESPONSE': 'The last read failed: the provider’s answer was not valid.',
  'tele.account.err.AUTH_FAILED': 'The last read failed: credentials refused.',
  'tele.provider': 'Provider',
  'tele.f.account': 'Account',
  'tele.f.database': 'Database',
  'tele.f.username': 'API user',
  'tele.f.password': 'API user password',
  'tele.f.apiKey': 'API key',
  'tele.f.hint':
    'Use a user dedicated to Rotta with read-only permissions. Rotta checks the credentials with one read of the devices, keeps them encrypted and never shows them again.',
  'tele.account.save': 'Check and save',
  'tele.account.replace': 'Replace the credentials',
  'tele.account.saved': 'Credentials checked and saved.',
  'tele.account.ownerOnly': 'Only the owner saves the credentials.',
  'tele.account.remove': 'Remove the credentials',
  'tele.account.removeTitle': 'Remove the provider credentials?',
  'tele.account.removeText':
    'Rotta stops reading from the truck at once. Positions already accepted stay until they expire.',
  'tele.units.title': 'Trucks and devices',
  'tele.units.hint':
    'Link each truck to its device. From the provider Rotta reads only the number, name and plate of the devices, without positions, and does not keep them.',
  'tele.units.read': 'Read the devices',
  'tele.units.empty': 'The provider returned no devices.',
  'tele.units.none': 'Not linked',
  'tele.units.for': 'Device of {plate}',
  'tele.units.linked': 'Linked to {unit}',
  'tele.units.saved': 'Link saved.',
  'tele.units.noTrucks': 'No trucks in Vehicles.',
  'tele.gps.legend': 'Positions from the truck’s device',
  'tele.gps.moduleOff':
    'First switch on the “Vehicle telematics” module in Integrations, then save the provider credentials.',
  'tele.gps.hint':
    'Only during the session opened by the driver and never during a break, with the same rules as positions from the phone. No assessment of the driver.',
  'tele.gps.flag': 'Read positions from the truck’s device during the driver’s session',
  'tele.gps.clause':
    'Clause of the agreement or authorisation that covers reading from the truck’s device',
  'tele.gps.summaryOn': 'Positions from the truck’s device on ({clause}).',
  'tele.gps.summaryOff': 'Positions from the truck’s device off.',
  'tele.err.TELEMATICS_AUTH_FAILED':
    'The provider refused the credentials: check account, user, password and key.',
  'tele.err.TELEMATICS_UNREACHABLE': 'The provider does not answer: try again in a few minutes.',
  'tele.err.TELEMATICS_BUSY': 'The provider limits reads: try again in a few seconds.',
  'tele.err.TELEMATICS_UNIT_TAKEN': 'This device is already linked to another truck.',
  'tele.err.TELEMATICS_CLAUSE_REQUIRED':
    'Reading from the truck’s device needs the clause of the agreement or authorisation.',
  'tele.err.MODULE_OFF': 'The “Vehicle telematics” module is off: switch it on and try again.',
};
