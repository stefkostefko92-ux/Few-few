import type { Feature } from './types.js';

/** Товарителницата/CMR (SPEC инв. 70): Rotta не е eFTI платформа и не издава eCMR/LVe. */
export const cmr: Feature = {
  it: {
    name: 'Lettera di vettura e CMR',
    summary: 'Il documento di trasporto composto dal viaggio, in tre originali.',
    title: 'Lettera di vettura e CMR dal viaggio — Rotta',
    description:
      'Il PDF della lettera di vettura o del CMR si compone dal viaggio, in tre originali con le firme dell’app. In più i dati JSON per una piattaforma eFTI.',
    keywords: [
      'lettera di vettura',
      'CMR trasporto internazionale',
      'documento di trasporto PDF',
      'eFTI autotrasporto',
      'software CMR',
      'Carbon Stealth',
    ],
    h1: 'Lettera di vettura e CMR, già compilati dal viaggio',
    lead: 'Per ogni consegna Rotta compone il documento di trasporto con i dati che hai già inserito: vettore, mittente, destinatario, luoghi, merce e contrassegno. Esce un PDF in tre originali, con le firme raccolte dall’app.',
    sections: [
      {
        h2: 'CMR o lettera di vettura, in automatico',
        text: 'Se il carico e la consegna sono in Paesi diversi esce il CMR, con la clausola che richiama la Convenzione; se sono nello stesso Paese esce la lettera di vettura (art. 1684 c.c.).',
        points: [
          'Campi della Convenzione CMR, art. 6, par. 1, lettere a–k, e contrassegno (par. 2, lettera c)',
          'Tre originali: mittente, destinatario e vettore (art. 5)',
          'Mittente e luogo di carico dall’ultimo ritiro prima della consegna, salvo diversa indicazione',
          'Dati del vettore dal profilo aziendale: denominazione, codice fiscale, indirizzo, Albo',
        ],
      },
      {
        h2: 'Le firme dal telefono',
        text: 'La firma del destinatario è quella raccolta alla consegna; quella del mittente viene dal carico. Un dato che manca resta una casella vuota da completare a mano. Se il file di una firma risulta alterato, il PDF lo segnala.',
      },
      {
        h2: 'Pronto per eFTI, senza fingere di esserlo',
        text: 'Per ogni viaggio scarichi gli stessi dati in JSON, con l’elenco dei campi obbligatori ancora vuoti, per lo scambio con una piattaforma eFTI certificata (Reg. (UE) 2020/1056). Rotta non è una piattaforma eFTI certificata e non emette CMR elettronico.',
      },
    ],
    howto: {
      h2: 'Come ottenere la lettera di vettura',
      steps: [
        {
          name: 'Completa il profilo',
          text: 'In «Impostazioni» inserisci i dati del vettore: denominazione, codice fiscale, indirizzo e Albo.',
        },
        {
          name: 'Prepara il viaggio',
          text: 'Inserisci il ritiro e la consegna con la merce; il contrassegno, se c’è.',
        },
        {
          name: 'Scarica il PDF',
          text: 'Nel dettaglio del viaggio, alla consegna, apri «Lettera di vettura (PDF)».',
        },
        {
          name: 'Firma e consegna',
          text: 'Stampa i tre originali, oppure riscaricali dopo la consegna con le firme raccolte dall’app.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta emette il CMR elettronico (eCMR)?',
        a: 'No. Rotta compone il PDF e i dati in JSON per una piattaforma eFTI certificata, ma non è una piattaforma eFTI e non emette eCMR.',
      },
      {
        q: 'Quando esce il CMR e quando la lettera di vettura?',
        a: 'Il CMR quando carico e consegna sono in Paesi diversi; altrimenti la lettera di vettura.',
      },
      {
        q: 'Cosa succede se manca un dato?',
        a: 'Il PDF esce comunque, con una casella vuota da completare a mano; il JSON elenca i campi obbligatori mancanti.',
      },
    ],
  },
  en: {
    name: 'Consignment note and CMR',
    summary: 'The transport document built from the trip, in three originals.',
    title: 'CMR consignment notes from your trips — Rotta',
    description:
      'The CMR or domestic consignment note PDF is built from the trip, in three originals with the app signatures. Plus JSON data for an eFTI platform.',
    keywords: [
      'CMR consignment note',
      'international road transport',
      'consignment note PDF',
      'eFTI data',
      'CMR software',
      'Carbon Stealth',
    ],
    h1: 'Consignment notes and CMR, filled in from the trip',
    lead: 'For each delivery Rotta builds the transport document from the data you already entered: carrier, sender, consignee, places, goods and cash on delivery. You get a PDF in three originals, with the signatures collected in the app.',
    sections: [
      {
        h2: 'CMR or domestic note, automatically',
        text: 'If loading and delivery are in different countries you get a CMR, with the clause referring to the Convention; in the same country you get the Italian lettera di vettura (art. 1684 of the Civil Code).',
        points: [
          'CMR Convention fields, art. 6(1)(a)–(k), and cash on delivery (art. 6(2)(c))',
          'Three originals: sender, consignee and carrier (art. 5)',
          'Sender and place of loading from the last pickup before the delivery, unless the stop says otherwise',
          'Carrier details from the company profile: name, tax code, address, haulier register number',
        ],
      },
      {
        h2: 'Signatures from the phone',
        text: 'The consignee’s signature is the one collected at delivery; the sender’s comes from the loading stop. Missing data stays an empty box to fill in by hand. If a signature file has been tampered with, the PDF says so.',
      },
      {
        h2: 'Ready for eFTI, without pretending to be one',
        text: 'For each trip you can download the same data in JSON, with the list of required fields still empty, for exchange with a certified eFTI platform (Regulation (EU) 2020/1056). Rotta is not a certified eFTI platform and does not issue electronic CMRs.',
      },
    ],
    howto: {
      h2: 'How to get the consignment note',
      steps: [
        {
          name: 'Complete the profile',
          text: 'In “Settings”, enter the carrier details: name, tax code, address and haulier register number.',
        },
        {
          name: 'Prepare the trip',
          text: 'Add the pickup and the delivery with the goods, and cash on delivery if any.',
        },
        {
          name: 'Download the PDF',
          text: 'In the trip details, at the delivery, open “Consignment note (PDF)”.',
        },
        {
          name: 'Sign and hand over',
          text: 'Print the three originals, or download them again after delivery with the signatures from the app.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta issue electronic CMRs (eCMR)?',
        a: 'No. Rotta builds the PDF and the JSON data for a certified eFTI platform, but it is not an eFTI platform and does not issue eCMRs.',
      },
      {
        q: 'When do I get a CMR and when a domestic note?',
        a: 'A CMR when loading and delivery are in different countries; otherwise the domestic consignment note.',
      },
      {
        q: 'What if some data is missing?',
        a: 'The PDF is produced anyway, with an empty box to fill in by hand; the JSON lists the missing required fields.',
      },
    ],
  },
  bg: {
    name: 'Товарителница и CMR',
    summary: 'Документът за превоза, сглобен от курса, в три оригинала.',
    title: 'Товарителница и CMR от курса — Rotta',
    description:
      'PDF на товарителницата или CMR се сглобява от данните на курса, в три оригинала с подписите от приложението. Плюс данните в JSON за eFTI платформа.',
    keywords: [
      'товарителница CMR',
      'международен автомобилен превоз',
      'товарителница PDF',
      'eFTI данни',
      'софтуер за CMR',
      'Carbon Stealth',
    ],
    h1: 'Товарителница и CMR, попълнени от курса',
    lead: 'За всяка доставка Rotta сглобява документа за превоза от данните, които вече си въвел: превозвач, изпращач, получател, места, стока и наложен платеж. Излиза PDF в три оригинала, с подписите от приложението.',
    sections: [
      {
        h2: 'CMR или вътрешна товарителница, автоматично',
        text: 'Ако товаренето и доставката са в различни държави, излиза CMR с клаузата, която препраща към Конвенцията; в една държава излиза италианската lettera di vettura (чл. 1684 от Гражданския кодекс).',
        points: [
          'Полетата по Конвенцията CMR, чл. 6, ал. 1, букви a–k, и наложен платеж (ал. 2, буква c)',
          'Три оригинала: за изпращача, получателя и превозвача (чл. 5)',
          'Изпращачът и мястото на товарене са от последното вземане преди доставката, освен ако спирката не казва друго',
          'Данните на превозвача от профила на фирмата: наименование, данъчен номер, адрес, регистър на превозвачите',
        ],
      },
      {
        h2: 'Подписите от телефона',
        text: 'Подписът на получателя е този от доставката; на изпращача идва от товаренето. Липсващо поле остава празна кутия за попълване на ръка. Ако файлът на подпис е бил променен, PDF-ът го отбелязва.',
      },
      {
        h2: 'Готово за eFTI, без да се преструва на такава',
        text: 'За всеки курс сваляш същите данни в JSON, със списък на задължителните полета, които още са празни, за обмен със сертифицирана eFTI платформа (Регламент (ЕС) 2020/1056). Rotta не е сертифицирана eFTI платформа и не издава електронен CMR.',
      },
    ],
    howto: {
      h2: 'Как да получиш товарителницата',
      steps: [
        {
          name: 'Попълни профила',
          text: 'В „Настройки“ въведи данните на превозвача: наименование, данъчен номер, адрес и регистър.',
        },
        {
          name: 'Подготви курса',
          text: 'Добави вземането и доставката със стоката и наложения платеж, ако има.',
        },
        {
          name: 'Свали PDF-а',
          text: 'В детайла на курса, при доставката, отвори „Товарителница (PDF)“.',
        },
        {
          name: 'Подпиши и предай',
          text: 'Разпечатай трите оригинала или ги свали отново след доставката с подписите от приложението.',
        },
      ],
    },
    faq: [
      {
        q: 'Издава ли Rotta електронен CMR (eCMR)?',
        a: 'Не. Rotta сглобява PDF-а и данните в JSON за сертифицирана eFTI платформа, но не е eFTI платформа и не издава eCMR.',
      },
      {
        q: 'Кога излиза CMR и кога вътрешна товарителница?',
        a: 'CMR, когато товаренето и доставката са в различни държави; иначе вътрешната товарителница.',
      },
      {
        q: 'Какво става, ако липсват данни?',
        a: 'PDF-ът излиза въпреки това, с празна кутия за попълване на ръка; JSON-ът изброява липсващите задължителни полета.',
      },
    ],
  },
};
