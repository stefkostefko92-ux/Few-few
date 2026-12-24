import type { LandingText } from './content.js';

export const landingEn: LandingText = {
  locale: 'en-GB',
  ogLocale: 'en_GB',
  title: 'Rotta — TMS for road hauliers with a driver app',
  description:
    'Plan trips, drivers run them in the Android app and you get signatures and proof of delivery. FatturaPA, CMR and tachograph included. EU servers.',
  keywords: [
    'TMS for road hauliers',
    'transport management software',
    'driver app',
    'proof of delivery',
    'FatturaPA e-invoicing',
    'CMR consignment note',
    'Carbon Stealth',
  ],
  nav: {
    flow: 'How it works',
    pricing: 'Pricing',
    faq: 'Questions',
  },
  hero: {
    h1: 'A trip is a line. Every stop, a proof of delivery.',
    lead: 'Rotta is the management software for Italian road hauliers: you plan trips in the office, drivers run them stop by stop in the Android app, and you receive signatures, photos and cash on delivery as they happen.',
    demo: 'Ask for a trial',
    login: 'Sign in',
    trust: ['Servers in Germany (EU)', 'App for Android 8 or later', '30-day free trial'],
    phoneAlt:
      'The Rotta app on the driver’s phone: the current stop with address, requested time, cash on delivery and route.',
  },
  flow: {
    h2: 'From plan to invoice, in one place',
    lead: 'Four steps, the same as every day. No paper to copy out at the end of the day.',
    steps: [
      {
        feature: 'planning',
        title: 'Plan',
        text: 'Create the trip with stops, customer and price, or import orders from a CSV file. Rotta works out kilometres and times between stops.',
      },
      {
        feature: 'driver-app',
        title: 'Drive',
        text: 'The driver sees the trip on the phone, navigates to the stop and chats with the office. No signal is fine: data is sent as soon as it returns.',
        img: {
          src: '/landing/app-oggi.webp',
          alt: 'The driver app’s “Today” screen with the next stop',
        },
      },
      {
        title: 'Deliver',
        text: 'Consignee signature, photos, delivery note scan and cash collected. The customer gets the proof of delivery by email.',
        img: {
          src: '/landing/app-consegna.webp',
          alt: 'The “Complete delivery” screen: outcome, photos, consignee signature and cash on delivery',
        },
      },
      {
        feature: 'invoicing',
        title: 'Invoice',
        text: 'From delivered trips you generate the Italian e-invoice XML (FatturaPA), ready to upload to SdI, and see each trip’s margin.',
      },
    ],
  },
  rules: {
    h2: 'Road haulage rules, built in',
    lead: 'Made for Italian companies, with the documents and deadlines that inspections ask for.',
    items: [
      {
        icon: 'ShieldPerson',
        feature: 'gps',
        title: 'GPS only during the trip',
        text: 'Position is recorded only while a trip is open, with breaks and a notice for the driver, who can see their own data. The employer sets the rules.',
      },
      {
        icon: 'History',
        feature: 'tacho',
        title: 'Tachograph',
        text: 'Import the driver card file and see driving times, rests and possible infringements under Regulation (EC) 561/2006, as an indication.',
      },
      {
        icon: 'Schedule',
        title: 'Deadlines',
        text: 'Inspections, insurance, licences, CQC, tachograph card, ATP and ADR, with email reminders at 30, 7 and 0 days.',
      },
      {
        icon: 'Description',
        feature: 'cmr',
        title: 'Consignment note and CMR',
        text: 'A PDF in three originals for every delivery, a CMR when pickup and delivery are in different countries; structured data for eFTI platforms.',
      },
      {
        icon: 'Payments',
        feature: 'invoicing',
        title: 'FatturaPA',
        text: 'XML checked against the official schema, sequential numbering, split payment and the VAT treatments used in transport.',
      },
      {
        icon: 'Storefront',
        title: 'Customer portal',
        text: 'A secret link for the customer to follow their shipments and download proofs of delivery, without seeing drivers or positions.',
      },
      {
        icon: 'Route',
        title: 'Map and margins',
        text: 'The day’s stops on the map and, for each trip, fuel, tolls and subcontracting against the agreed price.',
      },
      {
        icon: 'Lock',
        title: 'Your data stays yours',
        text: 'EU servers, a full export whenever you want, deletion 60 days after the contract ends.',
      },
    ],
  },
  pricing: {
    h2: 'Clear prices, by number of drivers',
    lead: 'A prepaid subscription with no set-up fee. First, a 30-day free trial.',
    drivers: 'Up to {n} drivers',
    unlimited: 'Unlimited drivers',
    months: '{n} months',
    perMonth: '{price} a month',
    vat: 'excluding VAT',
    onRequest: 'Prices depend on the number of drivers: write to us and we will send you an offer.',
    trial: '30-day free trial',
  },
  faq: {
    h2: 'Frequently asked questions',
    items: [
      {
        q: 'Does Rotta send invoices to SdI?',
        a: 'Yes, if you turn it on: with the “SdI e-invoices” module Rotta sends the issued invoice through Invoicetronic, with the key from your own contract with them, tracks the outcome and reads the invoices you receive. Without the module you download the FatturaPA XML file and upload it to the “Fatture e Corrispettivi” portal or hand it to your intermediary.',
      },
      {
        q: 'Does driver GPS follow the rules on remote monitoring?',
        a: 'Rotta records position only during the trip, at the frequency and on the legal basis you set, shows the notice to the driver and lets them see their own data. The compliance assessment stays with the company.',
      },
      {
        q: 'What phone does the driver need?',
        a: 'An Android 8.0 or later smartphone. The app also works without signal and sends data as soon as it returns.',
      },
      {
        q: 'Where is the data stored?',
        a: 'On servers in Germany, in the European Union. You can export all data whenever you want; after the contract ends it is deleted within 60 days.',
      },
      {
        q: 'How much does it cost?',
        a: 'A prepaid subscription by number of drivers, excluding VAT. There is a 30-day free trial first.',
      },
    ],
  },
  contact: {
    h2: 'Want to try it with your own trips?',
    text: 'Write to us: we set up your company and the free trial.',
    mail: 'Email info@carbonstealth.eu',
    call: 'Call +359 877 414 874',
    subject: 'Rotta — trial request',
  },
};
