import type { Feature } from './types.js';

/** GPS на шофьора (SPEC инв. 12–17, 83). Оценката за съответствие остава за фирмата — не е правен съвет. */
export const gps: Feature = {
  it: {
    name: 'GPS autisti',
    summary: 'Posizione solo a viaggio aperto, con le regole scritte prima.',
    title: 'GPS autisti solo durante il viaggio — Rotta',
    description:
      'La posizione si registra solo a viaggio aperto, mai in pausa, con frequenza, conservazione e base giuridica scelte dal titolare. L’autista vede i suoi dati.',
    keywords: [
      'GPS autisti',
      'geolocalizzazione dipendenti',
      'localizzazione mezzi aziendali',
      'controllo a distanza art. 4',
      'privacy autisti',
      'Carbon Stealth',
    ],
    h1: 'GPS solo durante il viaggio, con regole scritte prima',
    lead: 'Rotta registra la posizione dell’autista solo tra «Inizia viaggio» e «Fine viaggio», mai durante le pause. Frequenza, conservazione e chi può vedere le posizioni li decide il titolare, prima di raccogliere un solo dato.',
    sections: [
      {
        h2: 'Quando si registra la posizione',
        text: 'Il viaggio lo apre e lo chiude l’autista dal telefono; l’ufficio non può accendere il GPS a distanza.',
        points: [
          'Una posizione ogni 2–15 minuti, 5 di default; sotto i 5 minuti serve una motivazione scritta',
          'Precisione di circa 10 metri, senza velocità',
          'Cancellazione automatica dopo 1–90 giorni, 30 di default',
          'Nessuna posizione senza una base giuridica registrata',
        ],
      },
      {
        h2: 'Chi vede le posizioni e perché',
        text: 'Il titolare sceglie i ruoli che vedono le posizioni e le finalità dell’accordo: organizzazione del servizio, sicurezza dell’autista, mezzo e merce, reclamo di un cliente. Ogni consultazione resta nel registro. Il percorso del viaggio è spento di default e si accende solo con la clausola dell’accordo che lo prevede.',
      },
      {
        h2: 'L’autista sa e vede',
        text: 'Prima di partire l’autista legge nella sua lingua chi registra la posizione, quando, per quanto e chi la vede. Nell’app trova le proprie posizioni. L’uso disciplinare vale solo se dichiarato prima della raccolta (art. 4, c. 3, L. 300/1970).',
      },
    ],
    howto: {
      h2: 'Come attivare il GPS',
      steps: [
        {
          name: 'Registra la base giuridica',
          text: 'Nelle impostazioni inserisci l’accordo sindacale o l’autorizzazione dell’Ispettorato del lavoro: numero, data e documento.',
        },
        {
          name: 'Scegli le regole',
          text: 'Frequenza, giorni di conservazione, ruoli che vedono le posizioni e finalità.',
        },
        {
          name: 'Conferma',
          text: 'Solo il titolare conferma, con password e codice dell’app di autenticazione. La modifica resta nel registro.',
        },
        {
          name: 'L’autista parte',
          text: 'Legge l’informativa e avvia il viaggio: la registrazione parte e si ferma con lui.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta segue l’autista fuori dal viaggio?',
        a: 'No. La posizione si registra solo tra «Inizia viaggio» e «Fine viaggio», mai nelle pause, e il viaggio lo apre e lo chiude l’autista.',
      },
      {
        q: 'Serve l’accordo sindacale per usare il GPS?',
        a: 'Rotta non accetta posizioni senza una base giuridica registrata: accordo sindacale o autorizzazione dell’Ispettorato del lavoro. Quale serve lo valuta l’azienda con il suo consulente.',
      },
      {
        q: 'Per quanto tempo restano le posizioni?',
        a: 'Da 1 a 90 giorni, 30 di default. Lo decide il titolare e ogni posizione si cancella da sola alla scadenza.',
      },
    ],
    img: {
      src: '/landing/f/informativa-it.webp',
      alt: 'Schermata «Prima di iniziare il viaggio»: quando si registra la posizione, ogni quanto, per quanto tempo e chi la vede',
      width: 520,
      height: 1127,
    },
  },
  en: {
    name: 'Driver GPS',
    summary: 'Location only while a trip is open, under rules set in advance.',
    title: 'Driver GPS tracking only during trips — Rotta',
    description:
      'Location is recorded only while a trip is open, never during breaks, with frequency, retention and legal basis set by the owner. Drivers see their own data.',
    keywords: [
      'driver GPS tracking',
      'employee location privacy',
      'fleet tracking GDPR',
      'Italian remote monitoring rules',
      'GPS during working hours',
      'Carbon Stealth',
    ],
    h1: 'GPS only during the trip, under rules written in advance',
    lead: 'Rotta records the driver’s location only between “Start trip” and “End trip”, never during breaks. The owner decides frequency, retention and who may see positions before a single point is collected.',
    sections: [
      {
        h2: 'When the location is recorded',
        text: 'The driver opens and closes the trip from the phone; the office cannot switch the GPS on remotely.',
        points: [
          'One position every 2–15 minutes, 5 by default; under 5 minutes needs a written reason',
          'Accuracy of about 10 metres, no speed',
          'Automatic deletion after 1–90 days, 30 by default',
          'No positions without a recorded legal basis',
        ],
      },
      {
        h2: 'Who sees positions, and why',
        text: 'The owner chooses which roles see positions and the purposes allowed by the agreement: running the service, driver safety, vehicle and goods, a customer complaint. Every lookup is logged. The trip path is off by default and can only be switched on with the clause of the agreement that allows it.',
      },
      {
        h2: 'The driver knows and sees',
        text: 'Before starting, the driver reads in their own language who records the location, when, for how long and who sees it. The app shows them their own positions. Disciplinary use applies only if it was declared before collection (Italian Law 300/1970, art. 4(3)).',
      },
    ],
    howto: {
      h2: 'How to switch on GPS',
      steps: [
        {
          name: 'Record the legal basis',
          text: 'In the settings, enter the union agreement or the Labour Inspectorate authorisation: number, date and document.',
        },
        {
          name: 'Choose the rules',
          text: 'Frequency, days of retention, roles that see positions and purposes.',
        },
        {
          name: 'Confirm',
          text: 'Only the owner confirms, with password and authenticator code. The change is logged.',
        },
        {
          name: 'The driver sets off',
          text: 'They read the notice and start the trip: recording starts and stops with them.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta follow drivers outside a trip?',
        a: 'No. Location is recorded only between “Start trip” and “End trip”, never during breaks, and the driver opens and closes the trip.',
      },
      {
        q: 'Is a union agreement needed to use GPS?',
        a: 'Rotta accepts no positions without a recorded legal basis: a union agreement or a Labour Inspectorate authorisation. Which one applies is for the company and its adviser to assess.',
      },
      {
        q: 'How long are positions kept?',
        a: 'From 1 to 90 days, 30 by default. The owner decides, and each position is deleted automatically when it expires.',
      },
    ],
    img: {
      src: '/landing/f/informativa-en.webp',
      alt: '“Before you start the trip” screen: when the location is recorded, how often, for how long and who sees it',
      width: 520,
      height: 1127,
    },
  },
  bg: {
    name: 'GPS на шофьорите',
    summary: 'Позиция само при отворен курс, по правила, записани предварително.',
    title: 'GPS на шофьорите само по време на курса — Rotta',
    description:
      'Позицията се записва само при отворен курс, никога в почивка, с честота, срок и правно основание, избрани от собственика. Шофьорът вижда своите данни.',
    keywords: [
      'GPS на шофьорите',
      'проследяване на служители',
      'GPS и GDPR',
      'проследяване на автопарк',
      'поверителност на шофьорите',
      'Carbon Stealth',
    ],
    h1: 'GPS само по време на курса, по правила, записани предварително',
    lead: 'Rotta записва позицията на шофьора само между „Започни курса“ и „Край на курса“, никога в почивките. Честотата, срока и кой вижда позициите решава собственикът, преди да се събере и една точка.',
    sections: [
      {
        h2: 'Кога се записва позицията',
        text: 'Курса го отваря и затваря шофьорът от телефона; офисът не може да пусне GPS-а отдалеч.',
        points: [
          'Една позиция на 2–15 минути, по подразбиране 5; под 5 минути трябва писмена обосновка',
          'Точност около 10 метра, без скорост',
          'Изтриване само след 1–90 дни, по подразбиране 30',
          'Никаква позиция без записано правно основание',
        ],
      },
      {
        h2: 'Кой вижда позициите и защо',
        text: 'Собственикът избира кои роли виждат позициите и целите по споразумението: организация на услугата, безопасност на шофьора, камион и товар, оплакване на клиент. Всяко четене остава в дневника. Пътят на курса е изключен по подразбиране и се включва само с клаузата от споразумението, която го позволява.',
      },
      {
        h2: 'Шофьорът знае и вижда',
        text: 'Преди да тръгне, шофьорът прочита на своя език кой записва позицията, кога, за колко време и кой я вижда. В приложението вижда собствените си позиции. Дисциплинарна употреба важи само ако е обявена преди събирането (чл. 4, ал. 3 от италианския Закон 300/1970).',
      },
    ],
    howto: {
      h2: 'Как да включиш GPS',
      steps: [
        {
          name: 'Запиши правното основание',
          text: 'В настройките въведи синдикалното споразумение или разрешението на инспекцията по труда: номер, дата и документ.',
        },
        {
          name: 'Избери правилата',
          text: 'Честота, дни за пазене, роли, които виждат позициите, и цели.',
        },
        {
          name: 'Потвърди',
          text: 'Потвърждава само собственикът, с парола и код от приложението за удостоверяване. Промяната остава в дневника.',
        },
        {
          name: 'Шофьорът тръгва',
          text: 'Прочита информацията и започва курса: записът тръгва и спира с него.',
        },
      ],
    },
    faq: [
      {
        q: 'Следи ли Rotta шофьора извън курса?',
        a: 'Не. Позицията се записва само между „Започни курса“ и „Край на курса“, никога в почивките, а курса го отваря и затваря шофьорът.',
      },
      {
        q: 'Трябва ли синдикално споразумение за GPS?',
        a: 'Rotta не приема позиции без записано правно основание: синдикално споразумение или разрешение от инспекцията по труда. Кое трябва, преценява фирмата с консултанта си.',
      },
      {
        q: 'Колко време се пазят позициите?',
        a: 'От 1 до 90 дни, по подразбиране 30. Решава собственикът и всяка позиция се изтрива сама, когато срокът ѝ изтече.',
      },
    ],
    img: {
      src: '/landing/f/informativa-bg.webp',
      alt: 'Екран „Преди да започнеш курса“: кога се записва позицията, колко често, колко време се пази и кой я вижда',
      width: 520,
      height: 1127,
    },
  },
};
