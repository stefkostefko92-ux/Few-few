import type { Block } from '../../contract/document.js';
import { ERROR_LOG_DAYS, SDI_INBOX_MONTHS } from '../../contract/retention.js';
import { SUPPLIER } from '../../contract/supplier.js';
import { TRANSLATED_VERSION, supplierLineEn } from './common.js';
import { dpaMeasuresEn } from './dpa-measures.en.js';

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
    'Storage, organisation, consultation, extraction, transmission, export and deletion of data for: planning and carrying out trips; proofs of delivery and sending them to the Controller’s customers; communication between office and drivers; vehicle checks before departure; register of maintenance jobs on tractors and trailers (date, type, description, workshop, cost, kilometres, photos), also starting from the vehicle check reported by the driver, and their allocation to the margin per vehicle; geolocation of drivers during the trip, including display of the trip path and its estimated reconstruction on roads, if enabled by the Controller; estimated arrival time at stops and arrival near a stop, derived from positions already accepted, if the Controller enables the “Arrivi stimati” function; reading the truck’s positions from the vehicle’s telematics device, through the Controller’s account with its telematics provider, during the trip session opened by the driver, if the Controller enables the “Telematica del veicolo” function; vehicle and driver deadlines with reminders; import of driver card files and indicative analysis of driving times; recording of employed drivers’ working time for payroll processing and the keeping of mobile workers’ working-time records, with indicative warnings on working-time limits, if the Controller enables the “Presenze” module, and, once available and separately enabled, their absences and business trips; transport documents (consignment note, CMR); electronic invoices and trip costs; pallet exchange (pallets per stop and those returned; if the Controller enables the “Buoni pallet” function, pallet vouchers issued and received, return requests, payments and market values entered by the Controller, with indicative deadline reminders); indicative carrier checks for the transport of dangerous goods (ADR); vehicle costs from fuel cards and tolls, if the Controller enables the “Carte carburante e pedaggi” function (refuellings and transits imported from the issuers’ files, allocated to the margin per vehicle with the consumption per 100 km, matched against the issuer’s statements, and an indicative estimate of the diesel excise refund, which is not a return); payments received on invoices and a schedule of receivables from customers and payables to subcontracted carriers, recording the checks the Controller carries out on subcontracted carriers (entry in the Albo, wage, social security and insurance compliance) and the customer’s consent to subcontracting, with indicative warnings; a transmission of trips, stops, orders and proofs of delivery to the systems indicated by the Controller (for example its management software, its warehouse or a principal’s portal, with a key limited to that customer), with the list of customers, and receipt of the orders sent by those systems, with API keys and webhooks, if the Controller enables the “API e webhook” function; sending to the SdI the electronic invoices issued by the Controller, through the electronic invoicing service provider it chooses (the “SdI Provider”, art. 4) and with its key, with the check of the outcome, and consultation of the list of invoices received by the Controller and, on request, of their file, if the Controller enables the “Fatture elettroniche SdI” function; a draft order derived by automated extraction by an artificial intelligence model from an order (PDF or the text of an email) uploaded by an office user, who checks and saves it, if the Controller enables the “Commesse da documenti” function; portal through which the Controller’s customers view their own shipments; access management; technical support.',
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
    'Drivers, through the vehicle’s telematics device, if the Controller enables the “Telematica del veicolo” function:',
    'positions of the truck (latitude and longitude) with the time of the data, read from the Controller’s account with the telematics provider it has chosen (Webfleet or Geotab), only while the driver has opened the trip session in the app and is not on a break, and only for the trip’s vehicle that the Controller has linked to its device. The service queries the provider only if at least one session is open; the provider’s response may include all devices in the account and, with Geotab, other data on the vehicle’s status as well (for example speed and driver): the service uses only the device number, the coordinates, the time and, for Webfleet, the position quality indicator, used only to discard invalid data, and discards everything else, including the positions of devices without an open session, without saving it or writing it to the logs. Accepted positions are processed like the positions from the phone (same frequency and retention rules, same roles that see them, same uses for the trip route and the estimated arrivals), are marked as coming from the truck, and the driver sees in the app that positions may come from the truck and from which provider. To link the vehicles, the office may read on request the list of devices (number, name and plate), which is not kept. The service keeps the link between vehicle and device and, for the account, the provider, the account or database, the user, the encrypted provider credentials and session, the status of the last reading and who saved the credentials. If the Controller disables the function, the provider credentials are deleted at once and the reading is switched off in the geolocation rules; positions already accepted remain until they expire. For employed drivers the reading requires the clause of the agreement or the authorisation under art. 4(1) of Law 300/1970 that provides for it, indicated by the Controller; the information notice to drivers (Art. 13 GDPR), adequate information under art. 4(3) of Law 300/1970 and, where its conditions are met, the information under art. 1-bis of Legislative Decree 152/1997 are the Controller’s responsibility. The service does not use these positions to assess drivers.',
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
    'The Controller’s customers, senders, consignees, their contact persons and other persons named in the orders, through order documents, if the Controller enables the “Commesse da documenti” function:',
    'the document uploaded by an office user (a PDF of up to 10 MB or the text of an email of up to 20,000 characters) with everything it contains: usually the customer’s name and VAT number, names and addresses of the loading and delivery places, dates, times, goods, packages, weights, pallets, price and notes; if present in the document, also names, telephone numbers, emails and signatures of contact persons. The draft derived by the model contains only the order fields and the model’s remarks for the office. The document is sent to the sub-processor in art. 6, which returns the draft; in the service, document and draft stay only in the memory of the request: the service does not keep them, does not write them to logs and does not include them in the export. The order exists only if a user checks and saves it, and from then on follows the rules for orders. An order saved from a draft keeps the “Da bozza IA” mark, visible in the list and in the order’s page, included in the export and noted in the audit log of its creation with the user who saved it; later changes do not remove it and it is not sent with the “API e webhook” function. For each request the audit log records only who and when, the type of document (PDF or text), the size, the number of stops, the warning codes, the outcome and the number of tokens, never the content. The model does not receive the Controller’s customer list, trips or drivers; the customer of the draft is looked up only in the Controller’s customer list. The service does not use documents or drafts to assess people. The audit log shows the user who used the function; the service does not use this data to assess users, and any use towards employees is the Controller’s choice and requires the information under art. 4(3) of Law 300/1970. The Controller does not upload to the function special categories of data or data relating to criminal convictions and offences (arts. 9–10 GDPR). If the Controller disables the function, the service accepts no new documents. Informing the data subjects (arts. 13–14 GDPR) is the Controller’s responsibility.',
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
    'When the Controller enables absences in the “Presenze” module, the service processes special categories of data (art. 9 GDPR): the absence type alone may reveal data concerning the health of the driver or of a family member, for example sickness, injury or leave linked to a disability, while trade union leave may reveal trade union membership. The service records only the type, with the payroll item code chosen by the Controller, and for sickness or injury the certificate protocol number; it processes them for the Controller’s obligations in the field of employment law (art. 9(2)(b) GDPR); never diagnoses, reasons, family members or medical documents. Type and protocol are encrypted and only the roles listed in art. 12 see them. The service does not require other special categories of data or criminal-offence data (art. 10 GDPR); the Controller undertakes not to upload them, including in notes, reasons and in the descriptions and photos of maintenance jobs and in the documents uploaded for orders.',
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
    'assist the Controller with the obligations of arts. 32–36 (security, breaches, impact assessment, prior consultation) by providing the technical description of the processing and a draft impact assessment on geolocation, attendance, absences, business trips and fuel cards and tolls and, for the “Commesse da documenti” function, the technical description useful for the preliminary assessment of whether an impact assessment is needed;',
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
  p(
    '',
    'With the “Telematica del veicolo” function the Controller connects to the service its own account with the telematics provider it has chosen (Webfleet or Geotab), with the credentials of a user it creates for the service, preferably with read-only permissions, under a contract it concludes directly with that provider. The service uses the credentials only to verify them and to read the list of devices and the positions of the linked vehicles during the sessions under art. 3; it writes nothing in the provider’s system, sends it no service data other than the credentials and the read requests, and does not use the credentials for other operations, for other parties or for its own purposes. The Processor has no contract with the provider for the Controller’s data and gives it no instructions: the telematics provider is not a sub-processor of the Processor (art. 6). The choice of provider, the agreement under art. 28 GDPR with it and the information notice to drivers are the Controller’s responsibility.',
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
    'The Controller gives general authorisation for the sub-processors listed. Changes are notified 30 days in advance; the Controller may object on reasonable grounds and, if the objection is not resolved, withdraw with a refund of the unused share of the amount paid, pro rata by days from the date on which the withdrawal takes effect (art. 7.1 of the terms). Each sub-processor is bound by the same obligations (art. 28(4) GDPR).',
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
  li(
    'Google Cloud EMEA Limited (Ireland, EU) — Vertex AI:',
    'only if the Controller enables the “Commesse da documenti” function: the uploaded document, from which Anthropic’s Claude model, run and managed by Google on Vertex AI in the EU multi-region (“eu”), derives the draft. For this multi-region Google commits to storing and processing the data in EU Member States; access by Google’s sub-processors and transfers are governed by art. 7. Google does not use the data to train or fine-tune models without the Processor’s instruction, which it does not give. The Processor does not use prompt caching in the model, keeps the project data cache turned off and does not turn on request and response logging or programmes that involve keeping them at Google or sharing them with Anthropic; it uses only Claude models for which Google does not apply retention for abuse monitoring; Google keeps operational and billing metadata. Otherwise Google Cloud’s terms apply, including the Cloud Data Processing Addendum. Google’s sub-processors are listed on the page published by Google; the Processor informs the Controller of a new Google sub-processor within 5 working days of Google’s notice (instead of the notice in art. 6.1), and the Controller may object by disabling the function or, if that is not enough, withdraw with the refund in art. 6.1. Compliance by Google is verified through the certifications and independent audit reports that Google makes available (for example ISO/IEC 27001 and SOC 2): on request the Processor provides those it may share and for the others asks Google for access for the Controller under Google Cloud’s terms.',
  );

  h('7. Transfers outside the EEA');
  p(
    '',
    'Service data is hosted in the EEA. The Processor does not transfer it outside the EEA on its own initiative, except: (a) the push token in art. 6, if notifications are enabled: the transfer relies on Google LLC’s participation in the EU-US Data Privacy Framework (art. 45 GDPR) and concerns only the token and a signal with no content; (b) with the “Commesse da documenti” function, any transfers to Google’s sub-processors, including Google group companies outside the EEA (for example for support and security), listed and bound in Google Cloud’s terms: transfers to the United States are based on Google LLC’s participation in the EU-US Data Privacy Framework (art. 45 GDPR) and, to other third countries or if that participation ends, on the Commission’s standard contractual clauses included in those terms (art. 46 GDPR). If, with the “API e webhook” function, the Controller connects systems located outside the EEA or, with the “Fatture elettroniche SdI” function, chooses an SdI Provider that processes the data outside the EEA, the transfer takes place on its documented instruction (art. 4(a)). Before indicating them, the Controller ensures that the transfer is covered by a Chapter V GDPR instrument (an adequacy decision under art. 45 or appropriate safeguards under art. 46, for example standard contractual clauses concluded with whoever runs the system or with the SdI Provider) and, where necessary, by supplementary measures, and remains responsible for the choice of the system. The Processor informs the Controller if, in its opinion, the instruction infringes the GDPR (art. 28(3), second subparagraph).',
  );

  h('8. Personal data breaches');
  p(
    '',
    `The Processor informs the Controller without undue delay and in any case within 48 hours of becoming aware, by email to the account holder. It provides the information in art. 33(3) GDPR, in phases if needed, and cooperates on notifications to the supervisory authority (art. 33) and to data subjects (art. 34), which remain the Controller’s responsibility. Processor’s contact: ${SUPPLIER.privacyEmail}.`,
  );

  h('9. Impact assessment and data subject rights');
  p(
    '',
    'The Processor provides the technical description of the processing, the art. 12 measures and the draft impact assessment on geolocation, attendance, absences, business trips and fuel cards and tolls and, for the “Commesse da documenti” function, the technical description useful for the preliminary assessment of whether an impact assessment is needed. The assessment and the decision are for the Controller.',
  );

  h('10. Return and deletion');
  p(
    '10.1',
    'Before termination the account holder can generate the full export (tar.gz archive with JSON data and decrypted files, downloadable once through a link valid for 24 hours).',
  );
  p(
    '10.2',
    'From the termination request, from the date on which a withdrawal under art. 8.2 of the terms or art. 6.1 takes effect, from the date on which the discontinuation of the service by the Supplier (art. 7.1(c) of the terms) takes effect, or from the termination under art. 6.2 of the terms, there are 60 days (up to 30 of transition to another provider and at least 30 for data retrieval, art. 25(2) of Regulation (EU) 2023/2854); then the system deletes all of the Controller’s data, including the audit log, the files and the office user accounts not linked to other companies, and keeps only a deletion record without personal data. This does not affect the data for which the Processor is the controller (art. 9.2 of the terms: acceptances of the Contract and change notices), kept as set out there. Encrypted backups expire within 14 days of deletion. Retention obligations under EU or national law are unaffected.',
  );
  p('10.3', 'On request, the Processor confirms the deletion in writing.');

  h('11. Final provisions');
  p(
    '',
    'Liability: art. 82 GDPR and the Contract. In data protection matters this agreement prevails. Governing law and jurisdiction as in the Contract (art. 10: Bulgarian law, exclusive jurisdiction of the courts having territorial jurisdiction over the city of Sofia).',
  );

  b.push(...dpaMeasuresEn());
  return b;
}
