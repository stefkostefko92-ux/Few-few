import type { Feature } from './types.js';

/** App за шофьора (SPEC инв. 88; android/SPEC.md). */
export const driverApp: Feature = {
  it: {
    name: 'App autisti',
    summary: 'Le tappe sul telefono, con firma, foto, DDT e contrassegno.',
    title: 'App autisti per consegne e firme — Rotta',
    description:
      'App Android per autisti: tappe del giorno, firma del destinatario, foto, DDT e contrassegno, chat con l’ufficio. Funziona anche senza rete.',
    keywords: [
      'app autisti',
      'app consegne Android',
      'firma digitale consegna',
      'contrassegno autista',
      'prova di consegna',
      'Carbon Stealth',
    ],
    h1: 'L’app che l’autista usa davvero, tappa per tappa',
    lead: 'L’autista trova sul telefono i viaggi del giorno. A ogni tappa registra l’esito, la firma del destinatario, le foto, il DDT e il contrassegno; in ufficio lo vedi mentre succede.',
    sections: [
      {
        h2: 'Cosa registra l’autista a ogni tappa',
        text: 'Per ogni fermata vede indirizzo, orario richiesto, merce, caratteristiche del luogo, note dell’ufficio e contrassegno da incassare, e apre il navigatore per arrivarci.',
        points: [
          'Esito: consegnato, parziale, rifiutato o destinatario assente',
          'Firma del destinatario sullo schermo',
          'Foto della merce e scansione del DDT',
          'Contrassegno incassato, confrontato con quello previsto',
          'Segnalazione di ritardo con il nuovo orario',
          'Chilometri del mezzo e chat con l’ufficio',
        ],
      },
      {
        h2: 'Senza rete non si ferma',
        text: 'Ogni azione resta sul telefono e parte da sola quando torna il segnale, nell’ordine in cui è stata fatta. L’ufficio riceve subito l’aggiornamento e il nuovo viaggio arriva al telefono con una notifica.',
      },
      {
        h2: 'Nella lingua dell’autista',
        text: 'L’app è in italiano, inglese, bulgaro, rumeno e spagnolo, con tema chiaro o scuro e testi che si adattano al carattere grande. Serve un telefono Android 8.0 o successivo.',
      },
    ],
    howto: {
      h2: 'Come collegare il telefono dell’autista',
      steps: [
        { name: 'Crea l’autista', text: 'In «Autisti» inserisci nome, telefono e lingua.' },
        {
          name: 'Scegli l’accesso',
          text: 'Crea un account con email e password temporanea, oppure mostra il codice QR di collegamento.',
        },
        {
          name: 'Collega il telefono',
          text: 'L’autista apre l’app e inquadra il codice QR, oppure entra con email e password e ne sceglie una nuova.',
        },
        {
          name: 'Assegna il viaggio',
          text: 'Il viaggio arriva sul telefono con una notifica e l’autista lo esegue tappa per tappa.',
        },
      ],
    },
    faq: [
      {
        q: 'L’app funziona senza connessione?',
        a: 'Sì. Firme, foto ed esiti restano sul telefono e partono appena torna il segnale, nell’ordine giusto.',
      },
      {
        q: 'In quali lingue è l’app per gli autisti?',
        a: 'Italiano, inglese, bulgaro, rumeno e spagnolo. L’autista sceglie la sua; l’ufficio lavora in italiano, inglese o bulgaro.',
      },
      {
        q: 'Il committente riceve la prova di consegna?',
        a: 'Sì. Dopo la consegna Rotta gli invia da sola via email il PDF con firma e foto, se ha un indirizzo; lo trova anche nel suo portale.',
      },
    ],
    img: {
      src: '/landing/f/completa-it.webp',
      alt: 'Schermata «Completa consegna»: esito, foto, scansione del DDT, firma del destinatario e contrassegno',
      width: 520,
      height: 1127,
    },
  },
  en: {
    name: 'Driver app',
    summary: 'Stops on the phone, with signature, photos, delivery note and cash on delivery.',
    title: 'Driver app for deliveries and signatures — Rotta',
    description:
      'Android app for drivers: the day’s stops, recipient signature, photos, delivery note, cash on delivery and chat with the office. Works offline.',
    keywords: [
      'driver app',
      'delivery app Android',
      'electronic proof of delivery',
      'cash on delivery app',
      'haulage driver app',
      'Carbon Stealth',
    ],
    h1: 'The app drivers actually use, stop by stop',
    lead: 'Drivers find the day’s trips on their phone. At each stop they record the outcome, the recipient’s signature, photos, the delivery note and cash on delivery; the office sees it as it happens.',
    sections: [
      {
        h2: 'What the driver records at each stop',
        text: 'For each stop the driver sees the address, requested time, goods, site requirements, office notes and the cash to collect, and opens the navigator to get there.',
        points: [
          'Outcome: delivered, partial, refused or recipient absent',
          'Recipient signature on the screen',
          'Photos of the goods and a scan of the delivery note',
          'Cash collected, checked against the expected amount',
          'Delay report with the new time',
          'Vehicle kilometres and chat with the office',
        ],
      },
      {
        h2: 'No signal, no problem',
        text: 'Every action stays on the phone and is sent automatically when the signal returns, in the order it was made. The office is updated at once, and a new trip reaches the phone with a notification.',
      },
      {
        h2: 'In the driver’s language',
        text: 'The app speaks Italian, English, Bulgarian, Romanian and Spanish, with a light or dark theme and layouts that adapt to large text. It needs Android 8.0 or later.',
      },
    ],
    howto: {
      h2: 'How to connect a driver’s phone',
      steps: [
        { name: 'Add the driver', text: 'In “Drivers”, enter the name, phone and language.' },
        {
          name: 'Choose how they sign in',
          text: 'Create an account with an email and a temporary password, or show the pairing QR code.',
        },
        {
          name: 'Connect the phone',
          text: 'The driver opens the app and scans the QR code, or signs in with email and password and picks a new one.',
        },
        {
          name: 'Assign the trip',
          text: 'The trip reaches the phone with a notification and the driver works through it stop by stop.',
        },
      ],
    },
    faq: [
      {
        q: 'Does the app work without a connection?',
        a: 'Yes. Signatures, photos and outcomes stay on the phone and are sent when the signal returns, in the right order.',
      },
      {
        q: 'Which languages does the driver app support?',
        a: 'Italian, English, Bulgarian, Romanian and Spanish. Each driver picks one; the office works in Italian, English or Bulgarian.',
      },
      {
        q: 'Does the customer get the proof of delivery?',
        a: 'Yes. After the delivery Rotta emails them the PDF with signature and photos, if they have an address; it is also in their portal.',
      },
    ],
    img: {
      src: '/landing/f/completa-en.webp',
      alt: '“Complete delivery” screen: outcome, photos, delivery note scan, recipient signature and cash on delivery',
      width: 520,
      height: 1127,
    },
  },
  bg: {
    name: 'Приложение за шофьори',
    summary: 'Спирките в телефона: подпис, снимки, товарителница и наложен платеж.',
    title: 'Приложение за шофьори: доставки и подписи — Rotta',
    description:
      'Android приложение за шофьори: спирките за деня, подпис на получателя, снимки, товарителница, наложен платеж и чат с офиса. Работи и без мрежа.',
    keywords: [
      'приложение за шофьори',
      'приложение за доставки Android',
      'електронно доказателство за доставка',
      'наложен платеж шофьор',
      'софтуер за превозвачи',
      'Carbon Stealth',
    ],
    h1: 'Приложението, което шофьорът наистина ползва — спирка по спирка',
    lead: 'Шофьорът вижда курсовете за деня в телефона си. На всяка спирка записва резултата, подписа на получателя, снимки, товарителницата и наложения платеж, а офисът го вижда веднага.',
    sections: [
      {
        h2: 'Какво записва шофьорът на всяка спирка',
        text: 'За всяка спирка вижда адреса, часа, стоката, изискванията за мястото, бележките на офиса и сумата за наложения платеж и отваря навигацията до нея.',
        points: [
          'Резултат: доставено, частично, отказано или няма получател',
          'Подпис на получателя на екрана',
          'Снимки на стоката и сканиране на товарителницата',
          'Събраният наложен платеж, сверен с очаквания',
          'Сигнал за закъснение с новия час',
          'Километрите на камиона и чат с офиса',
        ],
      },
      {
        h2: 'Без мрежа не спира',
        text: 'Всяко действие остава в телефона и тръгва само, когато сигналът се върне, в реда, в който е направено. Офисът се обновява веднага, а новият курс идва в телефона с известие.',
      },
      {
        h2: 'На езика на шофьора',
        text: 'Приложението е на италиански, английски, български, румънски и испански, със светла или тъмна тема и с оформление за едър шрифт. Трябва Android 8.0 или по-нов.',
      },
    ],
    howto: {
      h2: 'Как да свържеш телефона на шофьора',
      steps: [
        { name: 'Добави шофьора', text: 'В „Шофьори“ въведи име, телефон и език.' },
        {
          name: 'Избери входа',
          text: 'Създай акаунт с имейл и временна парола или покажи QR кода за свързване.',
        },
        {
          name: 'Свържи телефона',
          text: 'Шофьорът отваря приложението и сканира QR кода или влиза с имейл и парола и избира нова.',
        },
        {
          name: 'Дай му курс',
          text: 'Курсът идва в телефона с известие и шофьорът го минава спирка по спирка.',
        },
      ],
    },
    faq: [
      {
        q: 'Работи ли приложението без връзка?',
        a: 'Да. Подписите, снимките и резултатите остават в телефона и тръгват, щом сигналът се върне, в правилния ред.',
      },
      {
        q: 'На какви езици е приложението за шофьори?',
        a: 'Италиански, английски, български, румънски и испански. Всеки шофьор избира своя; офисът работи на италиански, английски или български.',
      },
      {
        q: 'Получава ли клиентът доказателството за доставка?',
        a: 'Да. След доставката Rotta сама му праща по имейл PDF с подписа и снимките, ако има адрес; намира го и в портала си.',
      },
    ],
    img: {
      src: '/landing/f/completa-bg.webp',
      alt: 'Екран „Приключи доставката“: резултат, снимки, сканиране на товарителницата, подпис на получателя и наложен платеж',
      width: 520,
      height: 1127,
    },
  },
};
