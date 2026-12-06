import type { Block } from '../../contract/document.js';
import { ERROR_LOG_DAYS, SDI_INBOX_MONTHS } from '../../contract/retention.js';
import { SUPPLIER } from '../../contract/supplier.js';
import { SAMPLING_SECONDS } from '../../domain/tracking.js';
import { TRANSLATED_VERSION, supplierLineEn } from './common.js';

/**
 * Courtesy translation of the Art. 28 GDPR agreement (`src/contract/dpa.ts`, public version). Same blocks and
 * numbering as the Italian; the Italian text prevails. Must be reviewed by a human before launch (not done yet).
 */
export function dpaEn(): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const p = (lead: string, text: string) => b.push({ k: 'p', lead, text });
  const li = (lead: string, text: string) => b.push({ k: 'li', lead, text });

  b.push({ k: 'title', text: 'Data processing agreement' });
  b.push({
    k: 'subtitle',
    text: `Art. 28 of Regulation (EU) 2016/679 (GDPR), version ${TRANSLATED_VERSION}`,
  });
  b.push({ k: 'p', lead: 'Supplier:', text: `${supplierLineEn()} (the “Supplier”).`, left: true });
  b.push({
    k: 'p',
    lead: 'Customer:',
    text: 'the business that accepts these terms online on the “Subscription” page or when activating the account, identified by the VAT number or EIK it provides (the “Customer”).',
  });

  h('1. Subject matter and duration');
  p(
    '1.1',
    'The Supplier (the “Processor”) processes personal data on behalf of the Customer (the “Controller”) only to provide Rotta, as described in the Contract.',
  );
  p(
    '1.2',
    'This agreement lasts as long as the Contract, plus the time needed for return and deletion (art. 10).',
  );

  h('2. Nature and purposes');
  p(
    '',
    'Storage, organisation, consultation, transmission, export and deletion of data for: planning and carrying out trips; proofs of delivery and sending them to the Controller’s customers; communication between office and drivers; vehicle checks before departure; register of maintenance jobs on tractors and trailers (date, type, description, workshop, cost, kilometres, photos), also starting from the vehicle check reported by the driver, and their allocation to the margin per vehicle; geolocation of drivers during the trip, including display of the trip path and its estimated reconstruction on roads, if enabled by the Controller; estimated arrival time at stops and arrival near a stop, derived from positions already accepted, if the Controller enables the “Arrivi stimati” function; vehicle and driver deadlines with reminders; import of driver card files and indicative analysis of driving times; recording of employed drivers’ working time for payroll processing and the keeping of mobile workers’ working-time records, with indicative warnings on working-time limits, if the Controller enables the “Presenze” module, and, once available and separately enabled, their absences and business trips; transport documents (consignment note, CMR); electronic invoices and trip costs; pallet exchange (pallets per stop and those returned; if the Controller enables the “Buoni pallet” function, pallet vouchers issued and received, return requests, payments and market values entered by the Controller, with indicative deadline reminders); indicative carrier checks for the transport of dangerous goods (ADR); vehicle costs from fuel cards and tolls, if the Controller enables the “Carte carburante e pedaggi” function (refuellings and transits imported from the issuers’ files, allocated to the margin per vehicle with the consumption per 100 km, matched against the issuer’s statements, and an indicative estimate of the diesel excise refund, which is not a return); payments received on invoices and a schedule of receivables from customers and payables to subcontracted carriers, recording the checks the Controller carries out on subcontracted carriers (entry in the Albo, wage, social security and insurance compliance) and the customer’s consent to subcontracting, with indicative warnings; a transmission of trips, stops, orders and proofs of delivery to the systems indicated by the Controller (for example its management software, its warehouse or a principal’s portal, with a key limited to that customer), with the list of customers, and receipt of the orders sent by those systems, with API keys and webhooks, if the Controller enables the “API e webhook” function; sending to the SdI the electronic invoices issued by the Controller, through the electronic invoicing service provider it chooses (the “SdI Provider”, art. 4) and with its key, with the check of the outcome, and consultation of the list of invoices received by the Controller and, on request, of their file, if the Controller enables the “Fatture elettroniche SdI” function; portal through which the Controller’s customers view their own shipments; access management; technical support.',
  );

  h('3. Data subjects and categories of data');
  li(
    'Drivers:',
    'first name, surname, phone, sign-in email, app language; device (label, push token, last connection); assigned trips and stops, outcomes, notes, odometer readings, vehicle checks and their link to the maintenance job created by the office, with the negative answers copied into the description; cash on delivery collected; messages with the office (deleted after 90 days); tracking sessions, breaks, positions (latitude and longitude). Speed is not collected. If the Controller uploads them: driver card number, activities recorded on the card (driving, work, availability, rest) and the original card file, kept 395 days; expiry dates of driving licence, CPC, driver card, ADR and medical check (the date only, never the result). If the Controller enables the “Presenze” (attendance) module: payroll number and type of employment; for employees only, start-of-shift, break and end-of-shift punches (phone time and time received, without position); office corrections with the reason; hours of each day by item (driving, other work, availability, break, ordinary, overtime, night, holiday); indicative warnings on working-time limits; acknowledgement of the Controller’s attendance notice (version and date); confirmation or dispute of the month (with the driver’s text), with the hours worked for other employers, declared by the driver per week (art. 4(4) of Legislative Decree 234/2007); absences (period, type with the payroll item code and, for sickness or injury, only the certificate protocol number, never the diagnosis); business trips of employees only, derived from the city, postcode, country and closing time of the completed stops and from the shift times, never from positions, only from the day of enabling (per day: hours away from base and abroad, countries — only to distinguish the daily allowance for Italy from the one for abroad —, overnight stay, band, gross amount proposed with its source, warnings for the payroll consultant; the travelling-worker status and the G1 parameter set by the Controller; office corrections with the reason; the date of acknowledgement of the notice covering business trips). Absences and business trips are processed only from when the related features are available in the service and the Controller enables them separately, accepting the version of this agreement in force at the time of enabling; until then the service does not collect these data. Attendance data are kept until 5 years after the end of the month they refer to (for absences, after the end of the month of their last day) and then deleted automatically; the audit log keeps the particulars of the operations (who, when, on which record), without reasons or values, until the deletion under art. 10. For the acknowledgement of the notice, the latest version with its date is kept for as long as the Contract lasts.',
  );
  li(
    'Controller’s staff and persons it appoints, including the payroll consultant (office users):',
    'name, email, password hash, encrypted TOTP secret, role, sign-in attempts, audit log; name of whoever issues or records a pallet voucher, kept with the voucher also after the user is removed and printed on issued vouchers; author and time of the trip’s ADR checks.',
  );
  li(
    'End customers, senders, consignees:',
    'company or personal name, VAT number, tax code, recipient code or PEC, email, phone, address; signature of receipt (image); photos and scans of documents; data of invoices issued by the Controller, with recorded payments (date, amount, note) and payment terms; date of last access to the portal (the IP address is not stored with the access).',
  );
  li(
    'Controller’s workshops:',
    'name of the workshop entered in maintenance jobs, which may identify a sole trader.',
  );
  li(
    'Controller’s subcontracted carriers:',
    'company or personal name, VAT number, Albo degli autotrasportatori registration number, date of the compliance certificate entered by the Controller, active or not; costs of the trips entrusted to them; invoices received (number, date, amount, due date, payment date, note); the subcontracted carrier may be a sole trader.',
  );
  li(
    'Parties named on pallet vouchers (party obliged to return, beneficiary), including ones that are not customers, if the Controller enables the “Buoni pallet” function:',
    'company or personal name, VAT number or tax code, PEC or email; number, date, type, quantity and quality of the pallets, due date, returns, date of the return request, amount and date of payment, reason for cancellation; they may be sole traders. Vouchers are not deleted one by one (issued vouchers are numbered sequentially without gaps): the Controller may, however, anonymise in the service the identifying data of a closed voucher (company or personal name, VAT number or tax code, PEC or email, name of whoever recorded it, reason for cancellation), which keeps its number, status and quantity. Vouchers are kept until the deletion under art. 10, without prejudice to the Controller’s own retention obligations. If the Controller turns the feature off, the service records no new vouchers; those already recorded are kept as above and are included in the full export. Informing these parties, where they are natural persons (arts. 13–14 GDPR), is the Controller’s responsibility.',
  );
  li(
    'Drivers, indirectly, through the vehicles’ refuellings and transits, if the Controller enables the “Carte carburante e pedaggi” function:',
    'for refuellings: date and time, number plate, product, litres, amount and VAT, country, station, document number and only the last 4 digits of the card; for tolls: date and time, number plate, entry, exit, class, amount and VAT; derived data: costs and litres of diesel per vehicle and period and consumption per 100 km, calculated with the kilometres of the trips in the period. They have no field for the driver, but the time and place together with the vehicle assignments and, if the card is assigned to a driver, the last 4 digits allow the Controller to identify the driver: they are personal data of the drivers. The service does not import the columns about the driver (name, driver PIN or code, kilometres entered at the refuelling), does not show these data per driver and does not use them to assess drivers. The Controller informs the drivers of this processing (arts. 13–14 GDPR); any use concerning them is the Controller’s choice and, for employees, also requires adequate information under art. 4(3) of Law 300/1970. The transactions are kept until the end of the fifth year after the year of the transaction, then deleted automatically; cancelling an import deletes them earlier. They do not replace the Controller’s tax and accounting documents (the suppliers’ electronic invoices), which the Controller keeps for the statutory periods. If the Controller turns the feature off, the service imports no new transactions and does not use them in the margin or in the estimate; those already imported are kept as above, the Controller can cancel their imports and they are included in the full export.',
  );
  li(
    'Drivers, through the accepted positions, if the Controller enables the “Arrivi stimati” function:',
    'for each stop still to be served, the estimated arrival time with the time of the position it is calculated from, and the time of the first position within the radius chosen by the Controller (100 to 1000 m) of the stop; the clause of the agreement or authorisation indicated by the Controller. They are data derived from positions and personal data of the drivers. The estimate is calculated by a routing engine on the Processor’s servers, from the latest recent position. The Controller’s customers (link and portal) and the systems connected with API keys receive only the time rounded up to the quarter hour and, in the link, the indication that the stop is late if the estimated time is after the end of the expected window, never the position, the source of the estimate or the arrival near the stop; the other office roles that consult the day’s trips also see the rounded time; only the office roles that see positions see the arrival near the stop; webhooks do not transmit them. The service does not show them to the driver in the app, does not use them to assess drivers, for attendance, business trips or warnings, and does not change the status of stops and trips with them. They are deleted, within one hour, when the stop is no longer to be served or the trip is completed or cancelled, and in any case at the latest when the position they are derived from expires; if the Controller disables the function or one of the two uses, the related data are deleted at once. While kept, they are included in the full export. For employed drivers these uses of positions require the clause of the agreement or the authorisation under art. 4(1) of Law 300/1970 that provides for them; the information notice to drivers (Art. 13 GDPR), adequate information under art. 4(3) of Law 300/1970 and, where its conditions are met, the information under art. 1-bis of Legislative Decree 152/1997 are the Controller’s responsibility.',
  );
  li(
    'Data transmitted to the systems indicated by the Controller, if the Controller enables the “API e webhook” function:',
    'with a key, within the permissions chosen by the Controller: trips and stops (reference, date, status, customer, vehicle plate, name, address, postcode, city and country of the stop, planned and closing times, outcome, estimated arrival time); the list of customers (name and VAT number); orders and their status (customer, dates, price, notes, stops); for completed deliveries, the proof of delivery PDF (name and address of the recipient, outcome, cash-on-delivery amounts, notes, parcels, signature, photos and scans). The PDF also shows the trip date, the stop number and the delivery time; the notes are those written by the driver when closing the stop. With webhooks, only identifiers, reference, date, type and order of the stop, statuses, outcomes and times of trips and stops. A key or an address limited to one customer receives only what that customer sees in its portal: the trips it ordered, with all their stops, and of other trips only its own stops, without the plate and without the customer who ordered them; in the list of customers only its own name and VAT number; only its own orders and the proofs of delivery of the stops it sees: its own and all deliveries of the trips it ordered, even when the recipient is another customer. The driver’s name, positions, coordinates and the prices and notes of trips are not transmitted; the plate and the times, together with the assignment of vehicles, nevertheless allow the Controller to trace the driver, and may also allow it to whoever receives the data and knows the assignment of vehicles: they are personal data of the drivers, in particular the closing times of stops and the webhook events, which report the progress of the trip almost in real time. The service does not transmit them per driver and does not derive assessments of drivers from them. Informing the drivers about the recipients (arts. 13–14 GDPR) is the Controller’s responsibility; any use concerning employed drivers, including in the connected systems, is the Controller’s choice and requires adequate information under art. 4(3) of Law 300/1970 and, if the connected systems are fully automated decision-making or monitoring systems, the information under art. 1-bis of Legislative Decree 152/1997. The service keeps the name, permissions, customer, expiry, last use and revocation of the keys, with who created or revoked them; the webhook addresses with the chosen events, the customer, who created them and the encrypted signing secret; the webhook deliveries (event, content sent, outcome and type of error, never the response of the receiving system), which are deleted after 30 days. Keys, including revoked or expired ones, remain listed until the deletion under art. 10; webhook addresses, with their deliveries, until the Controller deletes them, at the latest until the deletion under art. 10. If the Controller turns the function off, the keys stop working at once, webhooks are not sent and waiting deliveries are cancelled.',
  );
  li(
    'Customers and suppliers of the Controller, through the SdI Provider, if the Controller enables the “Fatture elettroniche SdI” function:',
    `the XML file of the issued invoices that the Controller asks to send (data of the Controller and of the customer: company name or first name and surname, VAT number or tax code, address, recipient code or PEC; lines and amounts); for each sending, the file sent with its SHA-256 fingerprint, the file name, the identifiers of the SdI Provider and of the SdI, the status and the errors reported by the SdI or by the check (code and description). Of the received invoices the service keeps only the data of the list (supplier name and VAT number, number and date of the documents, file name, date of receipt from the SdI, identifiers of the SdI Provider and of the SdI, test or production environment) and the date and author of the last download of the file; the file of a received invoice is downloaded from the SdI Provider only on request and is not kept. With each new key the list includes the invoices received, or updated at the SdI Provider, in the previous 90 days. If the key belongs to a party that manages several businesses, the entries addressed to other businesses are discarded without being kept. Customers and suppliers may be sole traders or professionals: these are personal data. Of the key, kept encrypted and never shown, the service keeps the type (test or production), the last 4 characters, who entered it and when. Sendings follow the invoice and are kept until the deletion under art. 10; the data of the list of received invoices are deleted automatically ${SDI_INBOX_MONTHS} months after the date of receipt from the SdI or, if the SdI Provider does not state it, after the date on which the service read them. The service does not keep invoices for tax purposes (art. 7.4 of the Contract). Informing customers and suppliers who are natural persons (arts. 13–14 GDPR) is the Controller’s responsibility. If the Controller turns the function off or removes the key, the service starts no new sendings or readings and waiting sendings are cancelled; the data already recorded remain kept as above and are included in the full export; of a removed key only the type and the last 4 characters remain, in the audit log.`,
  );
  li(
    'Third parties (only if the Controller uploads them):',
    'people, other vehicles’ number plates or documents shown in maintenance photos and descriptions, for example after an accident; the service advises against uploading them.',
  );
  li(
    'All users of the service (office, drivers, portal):',
    `IP address, including that of systems connected with API keys, used in memory only to limit repeated requests (the application forgets it 15 minutes after the last attempt; the web server’s table is overwritten by new requests and cleared on restart); the server error log records only critical errors and, if one concerns a request, may contain its IP address and the address of the requested page (for customer links this includes the token), which are deleted automatically within ${ERROR_LOG_DAYS} days.`,
  );
  p(
    '',
    'Maintenance jobs concern the vehicle and have no field for the driver; the link to the reported check, the date and the vehicle assignments nevertheless allow the Controller to trace the driver. Jobs and photos are kept until the Controller deletes them and at the latest until the deletion under art. 10. The service draws no assessments of drivers from them; any use in relation to drivers, including disciplinary use, is the Controller’s choice and requires the information under art. 4(3) of Law 300/1970 (Workers’ Statute) and art. 13 GDPR.',
  );
  p(
    '',
    'Data on subcontracted carriers are entered by the Controller. A subcontracted carrier with no linked costs or invoices can be deleted; otherwise it is deactivated and its data can be corrected. Its invoices and the payments on invoices can be deleted one by one. All are kept at the latest until the deletion under art. 10, without prejudice to the Controller’s retention obligations. Informing subcontracted carriers who are natural persons (arts. 13–14 GDPR) is the Controller’s responsibility.',
  );
  p(
    '',
    'When the Controller enables absences in the “Presenze” module, the service processes special categories of data (art. 9 GDPR): the absence type alone may reveal data concerning the health of the driver or of a family member, for example sickness, injury or leave linked to a disability, while trade union leave may reveal trade union membership. The service records only the type, with the payroll item code chosen by the Controller, and for sickness or injury the certificate protocol number; it processes them for the Controller’s obligations in the field of employment law (art. 9(2)(b) GDPR); never diagnoses, reasons, family members or medical documents. Type and protocol are encrypted and only the roles listed in art. 12 see them. The service does not require other special categories of data or criminal-offence data (art. 10 GDPR); the Controller undertakes not to upload them, including in notes, reasons and in the descriptions and photos of maintenance jobs.',
  );

  h('4. Obligations of the Processor (art. 28(3))');
  li(
    'a)',
    'process the data only on documented instructions from the Controller (the Contract, this agreement and the settings made in the service), including for transfers, and inform the Controller if an instruction appears to infringe data protection law;',
  );
  li('b)', 'ensure that authorised persons are bound by confidentiality;');
  li('c)', 'take the art. 32 measures listed in art. 12;');
  li('d)', 'engage sub-processors only under the conditions of art. 6;');
  li(
    'e)',
    'assist the Controller with data subject requests: the service offers viewing, export and, for closed pallet vouchers, anonymisation; requests received directly are forwarded to the Controller within 5 working days, without answering on the merits;',
  );
  li(
    'f)',
    'assist the Controller with the obligations of arts. 32–36 (security, breaches, impact assessment, prior consultation) by providing the technical description of the processing and a draft impact assessment on geolocation, attendance, absences, business trips and fuel cards and tolls;',
  );
  li('g)', 'at the end, return and delete the data as set out in art. 10;');
  li(
    'h)',
    'make available the necessary information and allow audits with 30 days’ notice, at most once a year unless there is a breach; audit costs are borne by the Controller, unless the audit reveals a serious breach by the Processor.',
  );
  p(
    '',
    'The Controller may give the persons it appoints, for example its payroll consultant, read-only access to employees’ attendance through the “Consulente del lavoro” (payroll consultant) role. The relationship with them, including the art. 28 GDPR agreement where they are its processors, and the related instructions are the Controller’s responsibility; they are not sub-processors of the Processor (art. 6).',
  );
  p(
    '',
    'With the “API e webhook” function the Controller connects to the service its own systems or third-party systems it chooses. The service transmits the data of art. 3 only on its instruction — to the systems using the keys it created, within the permissions and any customer it chose, and to the webhook addresses it indicated — and receives orders only from the systems using those keys. The Controller gives the system of one of its customers a key limited to that customer. The relationship with whoever runs those systems, including the art. 28 GDPR agreement where they are its processors or the legal basis for the disclosure where they are independent controllers, and informing the data subjects are the Controller’s responsibility; they are not sub-processors of the Processor (art. 6).',
  );
  p(
    '',
    'With the “Fatture elettroniche SdI” function the Controller connects to the service the SdI Provider it chooses (Invoicetronic, a trademark of C.I.R. 2000 snc, Ravenna), with the API key of an account held by the Controller or by a party it has appointed, for example its accountant, under a contract that the Controller or that party concludes directly with the SdI Provider. The service uses the key only to verify it, to send the invoices the Controller asks to send, to check their outcome and to read the list and, on request, the file of the invoices received by the Controller; it does not use it for other operations, for other parties or for its own purposes. The Processor has no contract with the SdI Provider for the Controller’s data, gives it no instructions and uses no keys of its own: the SdI Provider is a processor of the Controller or, if the account belongs to the appointed party, a sub-processor of that party, and is not a sub-processor of the Processor (art. 6), even if its terms describe as a sub-processor whoever integrates it into their own software. The choice of the SdI Provider, the art. 28 GDPR agreement with it and informing the data subjects are the Controller’s responsibility. If the Processor offers sending under its own contract or with its own key, the SdI Provider will be listed in art. 6 with the notice provided there.',
  );
  p('', 'The Processor keeps the record required by art. 30(2) GDPR.');

  h('5. Access by the Processor’s staff');
  p(
    '5.1',
    'The Processor’s staff access the Controller’s data only with an authorisation granted by the account holder within the service: at most 72 hours, read-only, revocable; positions and files excluded unless expressly included; files of invoices received through the SdI Provider are always excluded. Without authorisation the system denies access.',
  );
  p(
    '5.2',
    'In an infrastructure emergency (restoring the service, security incident) technical staff may access the database without authorisation, only for the time and to the extent necessary; the intervention is logged and the Controller is informed within 72 hours.',
  );

  h('6. Sub-processors');
  p(
    '6.1',
    'The Controller gives general authorisation for the sub-processors listed. Changes are notified 30 days in advance; the Controller may object on reasonable grounds and, if the objection is not resolved, withdraw with a pro rata refund of the unused Period. Each sub-processor is bound by the same obligations (art. 28(4) GDPR).',
  );
  li('netcup GmbH (Germany, EU):', 'hosting of servers, database and backups.');
  li(
    'Sendinblue SAS — Brevo (France, EU):',
    'sending the service’s emails (proofs of delivery to the Controller’s customers, invitations, notices): recipient address and email content.',
  );
  li(
    'OpenCage GmbH (Germany, EU):',
    'converting stop addresses into coordinates: the address only (street, city, postcode, province, country).',
  );
  li(
    'Register S.p.A. — Register.it (Italy, EU):',
    'the Processor’s mailbox: data subject requests and communications with the Controller.',
  );
  li(
    'Google — Firebase Cloud Messaging:',
    'only if push notifications are enabled: the app’s push token and a synchronisation signal with no content (no name, address or position). Possible transfer to the USA (art. 7).',
  );

  h('7. Transfers outside the EEA');
  p(
    '',
    'Service data is hosted in the EEA. The Processor does not transfer it outside the EEA on its own initiative; the only exception is the push token in art. 6, if notifications are enabled: the transfer relies on Google LLC’s participation in the EU-US Data Privacy Framework (art. 45 GDPR) and concerns only the token and a signal with no content. If, with the “API e webhook” function, the Controller connects systems located outside the EEA or, with the “Fatture elettroniche SdI” function, chooses an SdI Provider that processes the data outside the EEA, the transfer takes place on its documented instruction (art. 4(a)). Before indicating them, the Controller ensures that the transfer is covered by a Chapter V GDPR instrument (an adequacy decision under art. 45 or appropriate safeguards under art. 46, for example standard contractual clauses concluded with whoever runs the system or with the SdI Provider) and, where necessary, by supplementary measures, and remains responsible for the choice of the system. The Processor informs the Controller if, in its opinion, the instruction infringes the GDPR (art. 28(3), second subparagraph).',
  );

  h('8. Personal data breaches');
  p(
    '',
    `The Processor informs the Controller without undue delay and in any case within 48 hours of becoming aware, by email to the account holder. It provides the information in art. 33(3) GDPR, in phases if needed, and cooperates on notifications to the supervisory authority (art. 33) and to data subjects (art. 34), which remain the Controller’s responsibility. Processor’s contact: ${SUPPLIER.privacyEmail}.`,
  );

  h('9. Impact assessment and data subject rights');
  p(
    '',
    'The Processor provides the technical description of the processing, the art. 12 measures and the draft impact assessment on geolocation, attendance, absences, business trips and fuel cards and tolls. The assessment and the decision are for the Controller.',
  );

  h('10. Return and deletion');
  p(
    '10.1',
    'Before termination the account holder can generate the full export (tar.gz archive with JSON data and decrypted files, downloadable once through a link valid for 24 hours).',
  );
  p(
    '10.2',
    'From the termination request there are 60 days (up to 30 of transition to another provider and at least 30 for data retrieval, art. 25(2) of Regulation (EU) 2023/2854); then the system deletes all of the Controller’s data, including the audit log, the files and the office user accounts not linked to other companies, and keeps only a deletion record without personal data. Encrypted backups expire within 14 days of deletion. Retention obligations under EU or national law are unaffected.',
  );
  p('10.3', 'On request, the Processor confirms the deletion in writing.');

  h('11. Final provisions');
  p(
    '',
    'Liability: art. 82 GDPR and the Contract. In data protection matters this agreement prevails. Governing law and jurisdiction as in the Contract (art. 10: Bulgarian law, exclusive jurisdiction of the courts having territorial jurisdiction over the city of Sofia).',
  );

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
    'API and webhooks:',
    'function off by default, can be turned on only by the account holder with password and TOTP code, accepting the version of the agreement in force at the time of activation; creating a key or an address, changing an address and generating a new signing secret require the account holder or an administrator with password and TOTP code, revoking requires the same role, without password or code; up to 20 active keys, one per system (recommended), with limited permissions (reading trips, sending orders, proofs of delivery), optional expiry within 2 years and immediate revocation; up to 5 webhook addresses; keys and addresses can be limited to a single customer, which receives only what it sees in its portal; the key is shown only once and only the SHA-256 hash of the key secret is kept; at most 120 requests per minute per key and, after 20 attempts with an invalid key in 15 minutes, the IP address is refused until the end of the window; logs record the path, the outcome and the beginning of the key identifier, never the key or the content; webhooks are sent only to HTTPS addresses reachable from the internet, checked at every delivery, without following redirects; every delivery is signed (HMAC-SHA256) with a secret encrypted with AES-256-GCM; an address that fails 5 deliveries in a row is paused; the audit log records creation, change, revocation and deletion without secrets, every proof of delivery downloaded and every order received with the key identifier, and the automatic pausing of an address; turning the function off stops the keys at once and queued deliveries are cancelled.',
  );
  li(
    'SdI electronic invoices:',
    'function off by default, can be turned on only by the account holder with password and TOTP code, accepting the version of the agreement in force at the time of activation; the SdI Provider key can be entered only by the account holder or an administrator with password and TOTP code, removing it requires the same role, without password or code; the key is verified with the SdI Provider before being saved, encrypted with AES-256-GCM and bound to the business, and never shown, exported or written to the logs; the service contacts only the HTTPS address of the SdI Provider fixed in the code, without following redirects, and uses the key only for the operations in art. 4; sending and consultation for the manager role and above only; the first sending is the file of the issued invoice exactly as issued, a new sending, after a rejection or a failed sending, changes only the transmission number and the file name (after the rejection for a duplicate file, code 00404, the service does not allow a new sending), and every file sent is kept with its SHA-256 fingerprint; files of received invoices are not kept and are not accessible with the authorisation in art. 5.1; logs record only identifiers and the type of error, never the file or the key; the audit log records entering and removing the key (type and last 4 characters), every sending and every received file downloaded; turning the function off or removing the key cancels waiting sendings.',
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
