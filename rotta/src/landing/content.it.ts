import type { LandingText } from './content.js';

export const landingIt: LandingText = {
  locale: 'it-IT',
  ogLocale: 'it_IT',
  title: 'Rotta — TMS per autotrasportatori con app autisti',
  description:
    'Pianifica i viaggi, l’autista li esegue dall’app Android e tu ricevi firme e prove di consegna. FatturaPA, CMR e tachigrafo inclusi. Server in UE.',
  keywords: [
    'TMS autotrasporto',
    'gestionale autotrasportatori',
    'app autisti',
    'prova di consegna',
    'FatturaPA trasporti',
    'lettera di vettura CMR',
    'Carbon Stealth',
  ],
  nav: {
    flow: 'Come funziona',
    pricing: 'Prezzi',
    faq: 'Domande',
  },
  hero: {
    h1: 'Il viaggio è una linea. Ogni tappa, una prova di consegna.',
    lead: 'Rotta è il gestionale per autotrasportatori conto terzi: pianifichi i viaggi in ufficio, l’autista li esegue tappa per tappa dall’app Android e tu ricevi firme, foto e contrassegni mentre succedono.',
    demo: 'Richiedi una prova',
    login: 'Accedi',
    trust: [
      'Server in Germania (UE)',
      'App per Android 8 o successivo',
      'Prova gratuita di 30 giorni',
    ],
    phoneAlt:
      'L’app Rotta sul telefono dell’autista: la tappa in corso con indirizzo, orario richiesto, contrassegno e percorso.',
  },
  flow: {
    h2: 'Dal piano alla fattura, nello stesso posto',
    lead: 'Quattro passaggi, gli stessi di ogni giorno. Nessun foglio da ricopiare a fine giornata.',
    steps: [
      {
        feature: 'planning',
        title: 'Pianifica',
        text: 'Crei il viaggio con tappe, committente e prezzo, oppure importi gli ordini da un file CSV. Rotta calcola chilometri e tempi tra le tappe.',
      },
      {
        feature: 'driver-app',
        title: 'Parti',
        text: 'L’autista vede il viaggio sul telefono, naviga verso la tappa e ti scrive in chat. Senza rete va bene: i dati partono appena torna il segnale.',
        img: {
          src: '/landing/app-oggi.webp',
          alt: 'Schermata «Oggi» dell’app autisti con la prossima tappa',
        },
      },
      {
        title: 'Consegna',
        text: 'Firma del destinatario, foto, scansione del DDT e contrassegno incassato. Il cliente riceve la prova di consegna via email.',
        img: {
          src: '/landing/app-consegna.webp',
          alt: 'Schermata «Completa consegna»: esito, foto, firma del destinatario e contrassegno',
        },
      },
      {
        feature: 'invoicing',
        title: 'Fattura',
        text: 'Dai viaggi consegnati generi la fattura elettronica in XML (FatturaPA), pronta da caricare allo SdI, e vedi il margine di ogni viaggio.',
      },
    ],
  },
  rules: {
    h2: 'Le regole dell’autotrasporto, già dentro',
    lead: 'Scritto per le aziende italiane, con i documenti e le scadenze che chiedono i controlli.',
    items: [
      {
        icon: 'ShieldPerson',
        feature: 'gps',
        title: 'GPS solo durante il viaggio',
        text: 'La posizione si registra solo a viaggio aperto, con pause e informativa per l’autista, che vede i propri dati. Le regole le imposta il titolare.',
      },
      {
        icon: 'History',
        feature: 'tacho',
        title: 'Tachigrafo',
        text: 'Importi il file della carta conducente e vedi tempi di guida, riposi e possibili infrazioni secondo il Reg. (CE) 561/2006, a titolo indicativo.',
      },
      {
        icon: 'Schedule',
        title: 'Scadenzario',
        text: 'Revisioni, assicurazioni, patenti, CQC, carta tachigrafica, ATP e ADR, con promemoria via email a 30, 7 e 0 giorni.',
      },
      {
        icon: 'Description',
        feature: 'cmr',
        title: 'Lettera di vettura e CMR',
        text: 'PDF in tre originali per ogni consegna, CMR quando carico e consegna sono in Paesi diversi; dati strutturati per le piattaforme eFTI.',
      },
      {
        icon: 'Payments',
        feature: 'invoicing',
        title: 'FatturaPA',
        text: 'XML verificato sullo schema ufficiale, numerazione progressiva, scissione dei pagamenti e i regimi IVA del trasporto.',
      },
      {
        icon: 'Storefront',
        title: 'Portale del cliente',
        text: 'Un link segreto con cui il committente segue le sue spedizioni e scarica le prove di consegna, senza vedere autisti né posizioni.',
      },
      {
        icon: 'Route',
        title: 'Mappa e margini',
        text: 'Le tappe del giorno sulla mappa e, per ogni viaggio, carburante, pedaggi e subvezione contro il prezzo concordato.',
      },
      {
        icon: 'Lock',
        title: 'I dati restano tuoi',
        text: 'Server in UE, esportazione completa quando vuoi, cancellazione 60 giorni dopo la fine del contratto.',
      },
    ],
  },
  pricing: {
    h2: 'Prezzi chiari, in base agli autisti',
    lead: 'Abbonamento prepagato, senza costi di attivazione. Prima, 30 giorni di prova gratuita.',
    drivers: 'Fino a {n} autisti',
    unlimited: 'Autisti illimitati',
    months: '{n} mesi',
    perMonth: '{price} al mese',
    vat: 'IVA esclusa',
    onRequest: 'I prezzi dipendono dal numero di autisti: scrivici e ti mandiamo l’offerta.',
    trial: 'Prova gratuita di 30 giorni',
  },
  faq: {
    h2: 'Domande frequenti',
    items: [
      {
        q: 'Rotta invia le fatture allo SdI?',
        a: 'Sì, se lo attivi: con il modulo «Fatture elettroniche SdI» Rotta invia la fattura emessa tramite Invoicetronic, con la chiave del tuo contratto con loro, ne segue l’esito e legge le fatture ricevute. Senza il modulo scarichi il file XML FatturaPA e lo carichi nel portale «Fatture e Corrispettivi» o lo passi al tuo intermediario.',
      },
      {
        q: 'Il GPS degli autisti rispetta le regole sul controllo a distanza?',
        a: 'Rotta registra la posizione solo durante il viaggio, con la frequenza e la base giuridica che imposti tu, mostra l’informativa all’autista e gli fa vedere i propri dati. La valutazione di conformità resta all’azienda.',
      },
      {
        q: 'Che telefono serve all’autista?',
        a: 'Uno smartphone Android 8.0 o successivo. L’app funziona anche senza rete e invia i dati appena torna il segnale.',
      },
      {
        q: 'Dove sono conservati i dati?',
        a: 'Su server in Germania, nell’Unione europea. Puoi esportare tutti i dati quando vuoi; alla fine del contratto vengono cancellati dopo 60 giorni.',
      },
      {
        q: 'Quanto costa?',
        a: 'Un abbonamento prepagato in base al numero di autisti, IVA esclusa. Prima c’è una prova gratuita di 30 giorni.',
      },
    ],
  },
  contact: {
    h2: 'Vuoi provarlo con i tuoi viaggi?',
    text: 'Scrivici: attiviamo la tua azienda e la prova gratuita. Rispondiamo in italiano.',
    mail: 'Scrivi a info@carbonstealth.eu',
    call: 'Chiama +359 877 414 874',
    subject: 'Rotta — richiesta di prova',
  },
};
