import type { Block } from '../../contract/document.js';
import { SAMPLING_SECONDS } from '../../domain/tracking.js';

/** Art. 12 of the courtesy translation of Annex A (`src/contract/dpa-measures.ts`); the Italian text prevails. */
export function dpaMeasuresEn(): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const li = (lead: string, text: string) => b.push({ k: 'li', lead, text });

  h('12. Technical and organisational measures (art. 32 GDPR)');
  li(
    'Customer separation:',
    'every request is limited to the company of the session or device; other companies’ resources appear not to exist.',
  );
  li(
    'Access:',
    'argon2id passwords, at least 12 characters; lock after 5 wrong attempts (15 minutes, then doubled up to 24 hours); attempt limit per IP address.',
  );
  li(
    'Two-step verification (TOTP):',
    'mandatory for owner, administrators, payroll consultants and platform administrators; codes cannot be reused; secret encrypted with AES-256-GCM.',
  );
  li(
    'Office sessions:',
    'httpOnly, Secure, SameSite=Strict cookie, 12 hours; closed at sign-out and on password change; the role is re-read from the database on every request.',
  );
  li(
    'Devices:',
    'activation with a single-use QR code (15 minutes, stored as a hash); 15-minute access tokens; refresh token rotated on every use (reuse disables the device); device can be revoked.',
  );
  li(
    'Files:',
    'images only, up to 15 MB, re-encoded without metadata (including EXIF location) and encrypted with AES-256-GCM using a per-company key.',
  );
  li(
    'Geolocation:',
    `positions accepted only with an active compliance profile (union agreement or Labour Inspectorate authorisation recorded); session opened and closed only by the app; breaks; frequency ${SAMPLING_SECONDS.min}–${SAMPLING_SECONDS.max} seconds, below 300 seconds only with a recorded written reason; retention 1–90 days with automatic deletion; speed not accepted.`,
  );
  li(
    'Live positions and trip path:',
    'no role sees positions until the Controller chooses so; every lookup requires a reason chosen from the list allowed by the Controller; path off by default, can be switched on only by the account holder with password and TOTP code and with the clause of the agreement or authorisation stated; the line is broken during breaks, between two sessions and where positions are missing; optional road reconstruction, computed at viewing time by a routing engine on the Processor’s servers (internal address mandatory), not stored, not exported, not logged, shown as an estimate; disciplinary use shown only for positions collected after the Controller declared it; not available with the CCNL Logistica, Trasporto merci e Spedizione, which excludes disciplinary use of satellite devices (default setting).',
  );
  li(
    'Presenze (attendance):',
    'module off by default, can be switched on only by the account holder with password and TOTP code, accepting the version of this agreement in force at the time of enabling, and only if the drivers’ notice has a Controller contact for their rights (otherwise the module accepts no punches); punches without position, separate from geolocation; punches and corrections are not changed and not deleted before the retention period ends, except for deletion when the Contract ends (art. 10): a correction is a new record with a reason and the cancellation stays recorded (the database refuses any other change); corrections, with the reason, are shown to the driver in the app and on the monthly sheet, while the audit log copies neither the reason nor the values; punches only for employees and only after acknowledging the Controller’s notice, which has a version: if the Controller changes it, the driver reviews it before the next shift; disciplinary use of attendance, if the Controller chooses it, requires the full notice and applies only to data collected after it is enabled, a date that is recorded and shown to the driver; a closed month is a snapshot with a SHA-256 fingerprint that the database does not allow to be changed, and reopening produces a new version; the “Consulente del lavoro” role requires the TOTP code and sees only names, payroll numbers and attendance, including corrections with the reason, the confirmation or dispute of the month and hours worked for other employers (no positions, trips, customers, messages or invoices); every read and export of attendance is logged; warnings on working-time limits are indicative and have no automatic effect; the absence type and the certificate protocol are encrypted with AES-256-GCM using a key separate from the one used for files and visible only to the account holder, administrators, the payroll consultant and the driver concerned; the other office roles see only the approved days of absence, without type, status or origin; the payroll files containing the type can be downloaded only by the same roles, and every read of the type in the service and in the payroll files is logged per driver; business trips are a proposal derived only from the city, postcode, country and closing time of the completed stops and from the shift times, never from positions, only from the day of enabling, with no tax calculation and no automatic effect, and are not used for disciplinary purposes; they are seen only by the office roles that read attendance, the payroll consultant and the driver concerned, never with the individual stops or their times, and every read is logged per driver; corrections to business trips, with the reason, follow the rules for attendance corrections and the driver sees them on the monthly sheet; the full data export, reserved to the account holder, is logged as such.',
  );
  li(
    'Fuel cards and tolls:',
    'feature off by default, can be enabled only by the account holder with password and TOTP code; import, consultation and cancellation for the manager role and above only; no view per driver; only the last 4 digits of the card are stored and the full number is not written to the logs; the columns about the driver are not imported; the audit log records imports and cancellations without amounts or card numbers; automatic deletion on expiry.',
  );
  li(
    'Estimated arrivals:',
    'function off by default, which only the account owner can enable with password and TOTP code, accepting the version of the agreement in force at the time of enabling; the two uses are then switched on in the geolocation rules, again by the account owner with password and TOTP code and indicating the clause of the agreement or authorisation; the arrival near the stop requires at least one role that sees positions; viewing the arrival near the stop does not require choosing a reason and is not recorded in the audit log; only positions already accepted by the geolocation rules, no extra or more frequent positions; the estimate uses only a recent position (at most three times the recording interval) and the customer sees it only if calculated in the last 30 minutes; the derived data are in a separate table, which the app synchronisation and webhooks do not read; the routing engine can be reached only from the internal network; automatic deletion.',
  );
  li(
    'Vehicle telematics:',
    'function off by default, which only the account holder can enable with password and TOTP code, accepting the version of the agreement in force at the time of enabling; the reading is then enabled in the geolocation rules, again by the account holder with password and TOTP code and with the clause of the agreement or authorisation; only the account holder enters the provider credentials, with password and TOTP code, and only the account holder removes them, without password or code; they are verified with one reading of the list of devices before being saved, encrypted with AES-256-GCM and bound to the company, and never shown, exported or written to the logs; the service contacts only the provider’s HTTPS addresses fixed in the code (for Geotab also the geotab.com server indicated by Geotab), without following redirects, with a maximum time of 10 seconds and responses up to 5 MB, and performs only read operations (for Webfleet the position report with only the columns for device number, coordinates, time and status; for Geotab sign-in, the list of devices and their status); it reads at most every two minutes, or at the frequency of the geolocation rules if longer, and only if there is at least one open session without a break with a linked vehicle; each position goes through the same rules as the positions from the phone; refused credentials suspend reading until the account holder saves them again, so as not to lock the account with the provider; the list of devices is read on request, at most every 15 seconds, and is not kept; the audit log records the entry and removal of the credentials (provider, account or database, user) and the vehicle links, never the credentials.',
  );
  li(
    'API and webhooks:',
    'function off by default, can be turned on only by the account holder with password and TOTP code, accepting the version of the agreement in force at the time of activation; creating a key or an address, changing an address and generating a new signing secret require the account holder or an administrator with password and TOTP code, revoking requires the same role, without password or code; up to 20 active keys, one per system (recommended), with limited permissions (reading trips, sending orders, proofs of delivery), optional expiry within 2 years and immediate revocation; up to 5 webhook addresses; keys and addresses can be limited to a single customer, which receives only what it sees in its portal; the key is shown only once and only the SHA-256 hash of the key secret is kept; at most 120 requests per minute per key and, after 20 attempts with an invalid key in 15 minutes, the IP address is refused until the end of the window; logs record the path, the outcome and the beginning of the key identifier, never the key or the content; webhooks are sent only to HTTPS addresses reachable from the internet, checked at every delivery, without following redirects; every delivery is signed (HMAC-SHA256) with a secret encrypted with AES-256-GCM; an address that fails 5 deliveries in a row is paused; the audit log records creation, change, revocation and deletion without secrets, every proof of delivery downloaded and every order received with the key identifier, and the automatic pausing of an address; turning the function off stops the keys at once and queued deliveries are cancelled.',
  );
  li(
    'SdI electronic invoices:',
    'function off by default, can be turned on only by the account holder with password and TOTP code, accepting the version of the agreement in force at the time of activation; the SdI Provider key can be entered only by the account holder or an administrator with password and TOTP code, removing it requires the same role, without password or code; the key is verified with the SdI Provider before being saved, encrypted with AES-256-GCM and bound to the business, and never shown, exported or written to the logs; the service contacts only the HTTPS address of the SdI Provider fixed in the code, without following redirects, and uses the key only for the operations in art. 4; sending and consultation for the manager role and above only; the first sending is the file of the issued invoice exactly as issued, a new sending, after a rejection or a failed sending, changes only the transmission number and the file name (after the rejection for a duplicate file, code 00404, the service does not allow a new sending), and every file sent is kept with its SHA-256 fingerprint; files of received invoices are not kept and are not accessible with the authorisation in art. 5.1; logs record only identifiers and the type of error, never the file or the key; the audit log records entering and removing the key (type and last 4 characters), every sending and every received file downloaded; turning the function off or removing the key cancels waiting sendings.',
  );
  li(
    'Commesse da documenti (orders from documents):',
    'function off by default, can be enabled only by the account owner with password and TOTP code, accepting the version of the agreement in force at the time of activation; use only for roles from dispatcher upwards; a PDF of up to 10 MB or a text of up to 20,000 characters per request; at most 10 requests every 10 minutes per user and a daily limit per company; the document is sent to the model as data, not as instructions, the model has no tools and no access to other service data, and its response must follow a schema and is checked before being shown; the draft is marked in the service as an AI proposal, the model’s remarks are shown only as text and nothing is saved until a user checks and saves the order, which remains marked as “Da bozza IA”; document and draft are not kept by the service or written to its logs, and the audit log records each request without content; the Google project data cache is turned off and request and response logging is not turned on, checked at every configuration change and at least every three months; the service account has only the “Vertex AI User” role; document and draft travel only to the HTTPS address of the Vertex AI EU multi-region fixed in the code; the Google service account key is entered only by the platform administrator with password and TOTP code, is encrypted with AES-256-GCM and is never shown, exported or written to logs.',
  );
  li(
    'Payments and subcontracted carriers:',
    'for the manager role and above only; the audit log records the operations without amounts or notes; warnings are indicative and have no automatic effect.',
  );
  li(
    'Audit:',
    'the log accepts additions only (changes and deletions are refused by the database); every lookup of live and historical positions is logged with the reason, every export with date and author.',
  );
  li('Application logs:', 'never coordinates, emails, tokens or invalid input values.');
  li(
    'Network:',
    'HTTPS with HSTS, Content-Security-Policy, nosniff; the service pages (private area, customer portal and links) are not indexed.',
  );
  li(
    'Hosting and backup:',
    'EU (Germany); nightly backup of database and files, encrypted (GPG AES-256) with a separate key, kept 14 days.',
  );
  li('Push notifications:', 'off by default; when on, without content.');
  li(
    'Development:',
    'list of components (CycloneDX SBOM), check for vulnerable dependencies and secret scanning on every change; incident response procedure with the notice in art. 8.',
  );
  return b;
}
