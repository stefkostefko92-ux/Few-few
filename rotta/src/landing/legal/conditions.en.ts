import type { Block } from '../../contract/document.js';
import { SUPPLIER } from '../../contract/supplier.js';
import { TRANSLATED_VERSION, supplierLineEn } from './common.js';

/**
 * Courtesy translation of the subscription conditions (`src/contract/conditions.ts`, public version without client
 * data). Same blocks and numbering as the Italian; the Italian text prevails. Must be reviewed by a human before launch (not done yet).
 */
export function conditionsEn(): Block[] {
  const b: Block[] = [];
  const h = (text: string) => b.push({ k: 'h2', text });
  const p = (lead: string, text: string) => b.push({ k: 'p', lead, text });

  b.push({ k: 'title', text: 'Rotta subscription agreement' });
  b.push({ k: 'subtitle', text: `General terms, version ${TRANSLATED_VERSION}` });
  b.push({
    k: 'p',
    lead: 'Supplier:',
    text: `${supplierLineEn()} (the “Supplier”).`,
    left: true,
  });
  b.push({
    k: 'p',
    lead: 'Customer:',
    text: 'the business that accepts these terms online on the “Subscription” page or when activating the account, identified by the VAT number or EIK it provides (the “Customer”).',
  });

  h('1. Subject matter and conclusion of the contract');
  p(
    '1.1',
    'The Supplier makes Rotta available to the Customer: a cloud transport management system with an Android app for drivers, in the version available at the time of use. Rotta is a business-to-business (B2B) service: consumer protection rules, including the 14-day right of withdrawal, do not apply.',
  );
  p(
    '1.2',
    'Subscriptions are open to businesses with a VAT number valid in the European Commission’s VIES system at the time of the order, Bulgarian or from another EU Member State, and to Bulgarian businesses not registered for VAT, identified by their EIK.',
  );
  p(
    '1.3',
    'The Contract is concluded when the account holder, having seen the summary (plan, Period, amounts, VAT treatment, invoicing details) and ticked acceptance of these terms and of the Art. 28 GDPR agreement, pays and Revolut confirms the payment (art. 4.3). Until payment, details can be corrected in the form. The Supplier archives the accepted version with date and time.',
  );
  p(
    '1.4',
    'The same terms and the Art. 28 GDPR agreement are accepted by the account holder when the account is activated (invitation), before any data is processed. Language of the contract: Italian.',
  );
  p(
    '1.5',
    '“Contract” means the relationship governed by these terms; “Period” means the time paid in advance under a plan. The “account holder” is the user who has the “Owner” role in the service and acts for the Customer; it is not the “Controller” of the processing, which is the Customer.',
  );

  h('2. Free trial');
  p(
    '2.1',
    'The Customer’s account is created from the Supplier’s invitation. The trial lasts 30 days from the invitation, unless the invitation states another duration, and requires no payment details.',
  );
  p(
    '2.2',
    'The trial is a time-limited evaluation version: the switching obligations in art. 6.4–6.6 do not apply during the trial (art. 31(2)–(3) of Regulation (EU) 2023/2854). Data export remains available in any case.',
  );
  p(
    '2.3',
    'At the end of the trial, without a paid Period, the service becomes read-only (art. 6).',
  );

  h('3. Plans and prices');
  p(
    '3.1',
    'Each plan states the maximum number of active drivers, the duration (from 1 to 36 months) and the price of the whole Period, excluding VAT. The prices shown on the “Subscription” page at the time of the order apply.',
  );
  p(
    '3.2',
    'A plan with fewer drivers than those currently active cannot be chosen. A plan’s driver limit applies from the first day of its Period: a Period bought in advance does not change the limit of the current Period.',
  );
  p(
    '3.3',
    'The subscription is prepaid and does not renew automatically: at expiry the Customer decides whether to buy a new Period.',
  );

  h('4. Payment');
  p(
    '4.1',
    'Payment takes place on the Revolut page (Revolut Bank UAB), with the methods Revolut offers. Card details do not pass through the Supplier’s systems.',
  );
  p(
    '4.2',
    'The amount is calculated by the Supplier: the plan price plus any VAT due (art. 5). The payment order is valid for 1 hour.',
  );
  p(
    '4.3',
    'The Period is activated when Revolut confirms payment of the exact amount. If a Period or a trial is running, the new Period starts when it ends; otherwise it starts immediately. The account holder receives an email confirmation with plan, Period, amounts, VAT treatment, invoicing details and the version of the terms accepted.',
  );
  p(
    '4.4',
    'If the payment differs from the order, arrives after the order has expired or the account is being closed, the Period is not activated automatically: the Supplier checks the case within 5 working days and either activates the Period or refunds the amount.',
  );

  h('5. VAT and invoice');
  p(
    '5.1',
    'VAT number of another Member State valid in VIES: the service is invoiced under the reverse charge (art. 21(2) ZDDS; arts. 44 and 196 of Directive 2006/112/EC), without stating the tax or the rate (art. 114(4) ZDDS); the Customer accounts for VAT in its own State. The Supplier keeps the VIES consultation number.',
  );
  p(
    '5.2',
    'Bulgarian VAT number valid in VIES, or Bulgarian business not registered for VAT: Bulgarian VAT at 20 % (art. 66(1) ZDDS); for a non-registered business the invoice shows the EIK (art. 114(1)(8) ZDDS).',
  );
  p(
    '5.3',
    'The Supplier issues the invoice within 5 days of receiving payment (art. 113(4) ZDDS), with the details the Customer gives in the order; the Customer is responsible for their accuracy.',
  );

  h('6. Expiry, read-only mode, switching provider');
  p(
    '6.1',
    'After the Period expires, the office can view and export data but cannot create or change trips. Drivers can finish trips already started. A new payment reactivates the service immediately.',
  );
  p(
    '6.2',
    'On expiry the Contract stays in force in read-only mode for 12 months. 30 days before the end the Supplier notifies the account holder by email; without a new Period the Contract ends and art. 6.4 applies. Until deletion the account holder can cancel the termination and renew.',
  );
  p(
    '6.3',
    'The Customer may request termination of the service at any time (“Settings” page, with password and verification code).',
  );
  p(
    '6.4',
    'From the termination request, from the date on which a withdrawal under art. 8.2 or art. 6.1 of Annex A takes effect, from the date on which the discontinuation of the service by the Supplier (art. 7.1(c)) takes effect, or from the termination under art. 6.2, there is a transition of up to 30 days, during which the service stays available and the Supplier assists the switch to another provider or to the Customer’s own systems, followed by at least 30 more days for data retrieval: 60 days in total, after which the data is deleted as set out in art. 10 of Annex A (art. 25(2) of Regulation (EU) 2023/2854). Switching requires no notice.',
  );
  p(
    '6.5',
    'Exportable data: master data (drivers, vehicles, trailers, customers), trips and stops, orders (commesse) and transport contracts, proofs of delivery and files, recorded positions with their source (phone or truck), estimated arrival times and arrivals near stops still kept, messages, pre-departure checks and driver reports, deadlines, driver card files and activities (the originals in the tacho/ folder), invoices (including the XML files in the fatture/ folder) and their payments, trip costs, subcontracted carriers and their invoices, imported fuel card refuellings and toll transits, maintenance work, tariffs and their rules, pallet vouchers issued and received with returns, return requests, payments and cancellations, pallet market values, optional features turned on with the accepted version, API keys (without the secret) and webhook addresses (without the signing secret), webhook deliveries of the last 30 days (event, content sent, outcome and type of error), invoices sent to the SdI (status, errors and XML file sent), list of the invoices received through the electronic invoicing service provider chosen by the Customer (the “SdI Provider”, art. 7.4), without the files, which remain with the SdI Provider, type and last 4 characters of the SdI Provider key, links between vehicles and telematics devices and the telematics provider account (without the credentials), working time records (clock-ins, corrections, closed and confirmed months), absences, business trips (trasferte) and their corrections, audit log. Format: tar.gz archive with the data.json file (JSON, UTF-8, one section per data type) and files in WebP format; the company logo as brand/logo.webp. Excluded: password hashes, TOTP secrets, API key hashes and secrets, webhook signing secrets, the SdI Provider key (the Customer obtains it from the account with the SdI Provider), the telematics provider credentials and session, encryption keys and access tokens (art. 25(2)(f) of Regulation (EU) 2023/2854).',
  );
  p(
    '6.6',
    'Switching and export are free of charge. If the Customer switches before expiry, the unused prepaid Period is not refunded, except in the cases of art. 7.1 (art. 29(4) of Regulation (EU) 2023/2854).',
  );
  p(
    '6.7',
    'The service infrastructure is located in the European Union (Germany, netcup GmbH); with the “Commesse da documenti” function, documents are also processed by Google Cloud EMEA Limited in the Vertex AI EU multi-region (art. 6 of Annex A). The Supplier is established in Bulgaria; requests for access to data from authorities of third countries are refused unless an applicable international agreement exists and, where the law allows, are notified to the Customer (arts. 28 and 32 of Regulation (EU) 2023/2854). Google Cloud EMEA Limited belongs to a group headquartered in the United States, whose law may require the disclosure of data even when processed in the EU; requests addressed to Google are handled under Google Cloud’s terms. The service does not keep documents or drafts at Google (arts. 3 and 6 of Annex A). With the “Telematica del veicolo” function the service reads positions from the Customer’s account with its telematics provider, which processes them under its contract with the Customer (art. 4 of Annex A).',
  );

  h('7. Refunds, disputes, liability');
  p(
    '7.1',
    `Paid Periods are not refundable, except for: a) service availability below 99 % in a calendar month, excluding maintenance announced at least 48 hours in advance. Availability covers the office area, the drivers’ app and their interfaces, provided by the systems of the Supplier and of its sub-processors, and is measured by the Supplier, which provides the month’s data on request; interruptions caused by the SdI and by third-party services chosen and contracted by the Customer (the SdI Provider and the telematics provider, arts. 7.4 and 7.6) are not counted, nor is the “Commesse da documenti” function, which depends on the model provider and is subject to the limits of art. 7.5; b) withdrawal by the Customer because of a change it does not accept (art. 8.2) or an objection to a sub-processor (art. 6.1 of Annex A); c) discontinuation of the service by the Supplier. In these cases the refund is made to the same payment method: in case a, the share of the amount paid corresponding to the calendar month concerned, pro rata by days and by the price of each Period covering the month, if the Customer requests it at ${SUPPLIER.email} within 30 days of the end of the month; in cases b and c, the unused share of the amount paid, pro rata by the days remaining from the date on which the withdrawal or the termination takes effect, and the full amount of Periods paid but not yet started (art. 8.2; art. 6.1 of Annex A). A request for the month’s data made within the same period also counts as a refund request.`,
  );
  p(
    '7.2',
    'If a payment dispute with the bank ends with the amount being returned to the Customer, the Supplier may end the Period paid with that amount from the date of the chargeback; the service becomes read-only (art. 6) and export remains available. The Supplier informs the account holder by email.',
  );
  p(
    '7.3',
    'Except for wilful misconduct or gross negligence, and without prejudice to the rights of data subjects (art. 82 GDPR), the Supplier’s liability is limited to the amount paid by the Customer in the 12 months before the event.',
  );
  p(
    '7.4',
    'With the “Fatture elettroniche SdI” function the service sends to the SdI, through the SdI Provider and with the key provided by the Customer, including that of an account of a party it has appointed, the file of the invoice issued in the service exactly as issued (a new sending, after a rejection or a failed sending, changes only the transmission number and the file name; after the rejection for a duplicate file, code 00404, the service does not allow a new sending) and reads the list of invoices received. The Supplier does not issue or transmit invoices on the Customer’s behalf, is not its intermediary with the Agenzia delle Entrate and does not keep them for tax purposes: electronic preservation (Ministerial Decree of 17 June 2014), for example with the free service of the Agenzia delle Entrate, is the Customer’s responsibility. The contract with the SdI Provider and its costs, including those for downloading the files, are borne by the Customer. The status shown in the service reports what the SdI Provider communicates and may not be up to date: the Customer checks the outcome in the SdI Provider’s service or in its own reserved area of the Agenzia delle Entrate and, in the event of a rejection, other than one for a duplicate file, sends the invoice again within the legal deadlines. Except for wilful misconduct or gross negligence, the Supplier is not liable for delays, rejections or malfunctions of the SdI Provider or of the SdI; art. 7.3 remains unaffected.',
  );

  p(
    '7.5',
    'With the “Commesse da documenti” function the service proposes a draft order derived by an artificial intelligence model (Anthropic’s Claude, on Google Cloud Vertex AI in the EU) from the document uploaded by the Customer. The draft is marked in the service as an AI proposal, may contain errors or omissions and is not saved until a user checks and saves it: the Customer checks every field, in particular customer, dates, addresses, price and dangerous goods, and is responsible for the saved order, which remains marked in the service as “Da bozza IA”. The service does not take decisions, does not assess people and does not send document or draft to third parties, except the document to the sub-processor in art. 6 of Annex A. The Customer ensures that whoever uses the function knows that the draft is produced by AI and must be checked (art. 4 of Regulation (EU) 2024/1689, as amended by Regulation (EU) 2026/1744). The service limits requests per user (10 every 10 minutes), the number of documents per company per day and the total number of documents per day for all customers of the service: once a daily limit is reached, the function is unavailable until the next day; the order can always be entered manually. The function also depends on the availability of the model provider. The Customer uses the function only for transport orders and does not upload special categories of data or data relating to criminal convictions and offences (art. 3 of Annex A).',
  );

  p(
    '7.6',
    'With the “Telematica del veicolo” function the service reads the positions of the linked vehicles from the Customer’s account with Webfleet or Geotab, only during the trip sessions opened by the drivers. The contract with the telematics provider and its costs are the Customer’s, who creates a dedicated user for the service, preferably with read-only permissions, and is responsible for the correct link between vehicles and devices. Reading depends on the provider’s availability and on the limits of its interfaces; if the provider refuses the credentials, the service suspends reading until the Customer saves them again. Except for wilful misconduct or gross negligence, the Supplier is not liable for missing, delayed or incorrect positions supplied by the telematics provider, nor for interruptions of reading caused by changes to its interfaces or to its contract with the Customer; art. 7.3 remains unaffected.',
  );

  h('8. Changes');
  p('8.1', 'Price changes apply to subsequent orders; Periods already paid do not change.');
  p(
    '8.2',
    'Changes to these terms or to Annex A are notified to the account holder by email at least 30 days before the effective date stated in the notice; if the notice is sent to a Customer later, for that Customer the effective date is the thirtieth day after sending. Changes require new acceptance at the next payment. If the Customer does not accept them, it may withdraw on or before its effective date, with a refund of the unused Period (art. 7.1): the withdrawal takes effect on that date or, at the Customer’s request, on an earlier date, and until then the service continues under the previous terms. Changes do not alter the price, the duration or the maximum number of drivers of the current Period or of Periods already paid, unless required by law. For sub-processors, art. 6.1 of Annex A applies.',
  );
  p(
    '8.3',
    'Optional features that involve new personal data or new sub-processors are off by default. The account holder may turn them on, with password and verification code, by accepting the most recent version of these terms and of Annex A published in the service at the time of activation: for the Customer that version applies from that moment to the whole service, without waiting for the notice of art. 8.2. If the Customer has accepted different versions, the most recent one prevails. The Supplier records the accepted version with date and time and keeps the proof as set out in art. 9.2, also after the feature is turned off and after termination. Turning a feature off does not delete data already recorded, unless Annex A provides for their deletion; the data remain kept as set out in Annex A.',
  );

  h('9. Personal data');
  p(
    '9.1',
    'Processing of data on behalf of the Customer is governed by the Art. 28 GDPR agreement (Annex A).',
  );
  p(
    '9.2',
    `For data about the business and its contact persons (account holder, legal representative: name, email, role, provided by the Customer; acceptances of the Contract (version, feature, date and time) with the name of the person accepting; notices of changes to the Contract (version, effective date, email address and date sent)) the Supplier is the controller. Purposes: performance of the Contract, invoicing and tax obligations. Legal bases: the Supplier’s legitimate interest in managing the relationship with the Customer (art. 6(1)(f) GDPR); where the Customer is a sole trader, performance of the Contract to which they are party (point (b)); for invoicing and keeping records, a legal obligation (point (c)). Recipients: netcup GmbH (hosting), Revolut Bank UAB (payments, as an independent controller), Sendinblue SAS — Brevo (sending emails), Register S.p.A. — Register.it (the Supplier’s mailbox), the Supplier’s accounting and tax advisers and, where the law requires, the tax authorities. Retention: invoice and accounting data for the period required by Bulgarian tax and accounting law (art. 121(1) ZDDS); other data, including acceptances and change notices, for the term of the Contract and then for 5 years from the deletion of the Customer’s data (art. 6.4) to protect legal claims (general limitation period, art. 110 ZZD). Data subjects have the rights in arts. 15–22 GDPR, including the right to object to processing based on legitimate interest (art. 21), and may lodge a complaint with the Italian Data Protection Authority (Garante per la protezione dei dati personali) or the Bulgarian Commission for Personal Data Protection. Contact: ${SUPPLIER.privacyEmail}.`,
  );

  h('10. Governing law and jurisdiction');
  p(
    '10.1',
    'The Contract is governed by Bulgarian law, without prejudice to the mandatory rules of EU law (including Regulation (EU) 2023/2854).',
  );
  p(
    '10.2',
    'The courts having territorial jurisdiction over the city of Sofia (Sofia-grad), Bulgaria, have exclusive jurisdiction over any dispute (art. 25 of Regulation (EU) No 1215/2012).',
  );
  p(
    '10.3',
    'Contract documents: these terms and Annex A. For data protection matters, Annex A prevails.',
  );
  return b;
}
