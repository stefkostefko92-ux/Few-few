import type { Feature } from './types.js';

/** Тахографът (SPEC инв. 69): изчисленията са ориентировъчни — важи официалният анализ. */
export const tacho: Feature = {
  it: {
    name: 'Tachigrafo',
    summary: 'Il file della carta conducente diventa tempi di guida e riposi.',
    title: 'Carta tachigrafica e tempi di guida — Rotta',
    description:
      'Importi il file della carta conducente e vedi per giorno guida, riposi e possibili infrazioni al Reg. (CE) 561/2006. Originale cifrato, tenuto 395 giorni.',
    keywords: [
      'carta tachigrafica',
      'scarico tachigrafo',
      'tempi di guida e riposo',
      'Regolamento 561/2006',
      'file DDD autista',
      'Carbon Stealth',
    ],
    h1: 'La carta del conducente, letta in ufficio',
    lead: 'Importi il file scaricato dalla carta del conducente e Rotta mostra giorno per giorno guida, lavoro, disponibilità e riposi, con le possibili infrazioni ai tempi di guida. È un’indicazione: fa fede l’analisi ufficiale.',
    sections: [
      {
        h2: 'Cosa legge Rotta',
        text: 'Le carte di prima e seconda generazione: titolare, numero e scadenza della carta, ultimo scarico e attività. Se il nome sulla carta non corrisponde all’autista, te lo dice; lo stesso file importato due volte viene riconosciuto.',
      },
      {
        h2: 'Le possibili infrazioni che segnala',
        text: 'Secondo il Reg. (CE) 561/2006, calcolate in UTC sul periodo scelto, fino a 62 giorni.',
        points: [
          'Guida continua oltre 4 h 30 senza 45 minuti di pausa, anche divisa in 15 + 30',
          'Guida giornaliera oltre 10 ore, o oltre 9 ore più di due volte a settimana',
          'Guida settimanale oltre 56 ore e oltre 90 ore in due settimane',
          'Riposo giornaliero sotto le 9 ore e riposo settimanale dopo più di sei periodi di 24 ore',
        ],
      },
      {
        h2: 'Conservazione e scadenze',
        text: 'Il file originale resta cifrato e si scarica identico; file e attività si conservano 395 giorni, poi si cancellano. Ogni importazione sposta di 28 giorni la scadenza del prossimo scarico nello scadenzario.',
      },
    ],
    howto: {
      h2: 'Come importare la carta del conducente',
      steps: [
        {
          name: 'Scarica la carta',
          text: 'Con il tuo lettore salva il file della carta, di solito con estensione .DDD.',
        },
        {
          name: 'Importa il file',
          text: 'In «Tachigrafo» scegli l’autista e carica il file, fino a 2 MB.',
        },
        {
          name: 'Scegli il periodo',
          text: 'Indica le date, fino a 62 giorni, e vedi i totali per giorno.',
        },
        {
          name: 'Verifica',
          text: 'Controlla le possibili infrazioni segnalate con il tuo software di analisi ufficiale.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta sostituisce il software di analisi del tachigrafo?',
        a: 'No. I calcoli sono indicativi e servono a vedere subito cosa controllare; fa fede l’analisi ufficiale.',
      },
      {
        q: 'Legge anche la memoria del tachigrafo del veicolo?',
        a: 'No, oggi solo il file della carta del conducente, di prima o seconda generazione.',
      },
      {
        q: 'Per quanto tempo restano i file?',
        a: '395 giorni, poi si cancellano. Il Reg. (UE) 165/2014 chiede di conservarli almeno 12 mesi.',
      },
    ],
  },
  en: {
    name: 'Tachograph',
    summary: 'The driver card file turned into driving and rest times.',
    title: 'Driver card download and driving times — Rotta',
    description:
      'Import the driver card file and see driving, rest and possible infringements of Regulation 561/2006 per day. The original is encrypted and kept 395 days.',
    keywords: [
      'driver card download',
      'tachograph analysis',
      'driving and rest times',
      'Regulation 561/2006',
      'DDD file',
      'Carbon Stealth',
    ],
    h1: 'The driver card, read in the office',
    lead: 'Import the file downloaded from the driver card and Rotta shows driving, work, availability and rest day by day, with possible driving-time infringements. It is indicative: the official analysis prevails.',
    sections: [
      {
        h2: 'What Rotta reads',
        text: 'First- and second-generation cards: holder, card number and expiry, last download and activities. If the name on the card does not match the driver, Rotta says so; a file imported twice is recognised.',
      },
      {
        h2: 'The possible infringements it flags',
        text: 'Under Regulation (EC) 561/2006, calculated in UTC over the chosen period, up to 62 days.',
        points: [
          'Continuous driving over 4 h 30 without a 45-minute break, also split 15 + 30',
          'Daily driving over 10 hours, or over 9 hours more than twice a week',
          'Weekly driving over 56 hours and over 90 hours in two weeks',
          'Daily rest under 9 hours and weekly rest after more than six 24-hour periods',
        ],
      },
      {
        h2: 'Retention and deadlines',
        text: 'The original file stays encrypted and downloads unchanged; files and activities are kept 395 days, then deleted. Each import moves the next download deadline in the deadline planner 28 days ahead.',
      },
    ],
    howto: {
      h2: 'How to import a driver card',
      steps: [
        {
          name: 'Download the card',
          text: 'Save the card file with your reader, usually with a .DDD extension.',
        },
        {
          name: 'Import the file',
          text: 'In “Tachograph”, pick the driver and upload the file, up to 2 MB.',
        },
        {
          name: 'Pick the period',
          text: 'Set the dates, up to 62 days, and see the totals per day.',
        },
        {
          name: 'Verify',
          text: 'Check the flagged infringements with your official analysis software.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta replace tachograph analysis software?',
        a: 'No. The figures are indicative and show you at once what to check; the official analysis prevails.',
      },
      {
        q: 'Does it read the vehicle unit as well?',
        a: 'No, today only the driver card file, first or second generation.',
      },
      {
        q: 'How long are the files kept?',
        a: '395 days, then they are deleted. Regulation (EU) 165/2014 requires keeping them for at least 12 months.',
      },
    ],
  },
  bg: {
    name: 'Тахограф',
    summary: 'Файлът от картата на водача става време на шофиране и почивки.',
    title: 'Карта на водача и време на шофиране — Rotta',
    description:
      'Внасяш файла от картата на водача и виждаш по дни шофиране, почивки и възможни нарушения по Рег. 561/2006. Оригиналът е шифрован и се пази 395 дни.',
    keywords: [
      'карта на водача',
      'сваляне на тахограф',
      'време на шофиране и почивка',
      'Регламент 561/2006',
      'DDD файл',
      'Carbon Stealth',
    ],
    h1: 'Картата на водача, прочетена в офиса',
    lead: 'Внасяш файла от картата на водача и Rotta показва по дни шофиране, работа, готовност и почивки, с възможните нарушения на времето за шофиране. Това е ориентир: важи официалният анализ.',
    sections: [
      {
        h2: 'Какво чете Rotta',
        text: 'Карти от първо и второ поколение: титуляр, номер и срок на картата, последно сваляне и дейности. Ако името на картата не съвпада с шофьора, Rotta го казва; един и същ файл, внесен два пъти, се разпознава.',
      },
      {
        h2: 'Възможните нарушения, които показва',
        text: 'По Регламент (ЕО) 561/2006, изчислени в UTC за избрания период, до 62 дни.',
        points: [
          'Непрекъснато шофиране над 4 ч 30 мин без 45 минути почивка, и разделена на 15 + 30',
          'Дневно шофиране над 10 часа или над 9 часа повече от два пъти седмично',
          'Седмично шофиране над 56 часа и над 90 часа за две седмици',
          'Дневна почивка под 9 часа и седмична почивка след повече от шест периода по 24 часа',
        ],
      },
      {
        h2: 'Пазене и срокове',
        text: 'Оригиналният файл остава шифрован и се сваля непроменен; файловете и дейностите се пазят 395 дни, после се трият. Всеки внос мести срока за следващото сваляне в сроковете с 28 дни напред.',
      },
    ],
    howto: {
      h2: 'Как да внесеш картата на водача',
      steps: [
        {
          name: 'Свали картата',
          text: 'Запази файла от картата с четеца си, обикновено с разширение .DDD.',
        },
        {
          name: 'Внеси файла',
          text: 'В „Тахограф“ избери шофьора и качи файла, до 2 MB.',
        },
        {
          name: 'Избери периода',
          text: 'Задай датите, до 62 дни, и виж сборовете по дни.',
        },
        {
          name: 'Провери',
          text: 'Сравни показаните нарушения с официалния си софтуер за анализ.',
        },
      ],
    },
    faq: [
      {
        q: 'Заменя ли Rotta софтуера за анализ на тахографа?',
        a: 'Не. Изчисленията са ориентировъчни и показват веднага какво да провериш; важи официалният анализ.',
      },
      {
        q: 'Чете ли и паметта на тахографа в камиона?',
        a: 'Не, днес само файла от картата на водача, първо или второ поколение.',
      },
      {
        q: 'Колко време се пазят файловете?',
        a: '395 дни, после се трият. Регламент (ЕС) 165/2014 изисква да се пазят поне 12 месеца.',
      },
    ],
  },
};
