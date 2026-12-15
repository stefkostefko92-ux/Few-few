import type { Feature } from './types.js';

/** Commesse (SPEC инв. 84) и „Piano“ по часове (инв. 85). */
export const planning: Feature = {
  it: {
    name: 'Pianificazione viaggi',
    summary: 'Commesse dei clienti trascinate su autista e ora.',
    title: 'Pianificazione viaggi per autista e ora — Rotta',
    description:
      'Le commesse dei clienti in un elenco, il piano del giorno per autista e ora: trascini una commessa e finisce nel viaggio giusto, con il mezzo dell’autista.',
    keywords: [
      'pianificazione viaggi',
      'gestione commesse trasporto',
      'pianificazione autisti',
      'pianificazione commesse autotrasporto',
      'piano dei viaggi',
      'Carbon Stealth',
    ],
    h1: 'Le commesse sul piano del giorno, autista per autista',
    lead: 'Inserisci le commesse dei clienti, poi le trascini sul piano del giorno: una riga per autista, una colonna per ora. Rotta le mette nel viaggio di quell’autista o ne apre uno nuovo con il suo mezzo.',
    sections: [
      {
        h2: 'La commessa, come la manda il cliente',
        text: 'Ogni commessa ha il cliente, il suo riferimento, le date di carico e consegna, il prezzo e da 1 a 50 fermate. Il numero progressivo per anno lo dà Rotta.',
        points: [
          'Stato calcolato: da pianificare, pianificata, in corso, chiusa o annullata',
          'Import da file CSV, fino a 500 righe, tutto o niente',
          'Una commessa entra intera in un solo viaggio, con le sue fermate in ordine',
          'Due persone non possono prendere la stessa commessa nello stesso momento',
        ],
      },
      {
        h2: 'Il piano del giorno',
        text: 'Ogni viaggio è una barra dall’ora di partenza alla fine stimata: i tempi del percorso tra le fermate più 30 minuti a fermata. Accanto: la settimana con il numero di viaggi per giorno, la colonna «Senza ora» e la riga «Da assegnare».',
      },
      {
        h2: 'Trascini, e il viaggio si compone',
        text: 'Se l’autista ha già un viaggio quel giorno, la commessa entra lì; altrimenti nasce un viaggio nuovo con il mezzo che gli hai assegnato. Il committente e la somma dei prezzi passano al viaggio. Senza trascinare, da tastiera o da tablet, c’è il pulsante «Pianifica».',
      },
    ],
    howto: {
      h2: 'Come pianificare una giornata',
      steps: [
        {
          name: 'Inserisci le commesse',
          text: 'In «Commesse» crea la commessa con le fermate, oppure importale da un file CSV.',
        },
        {
          name: 'Apri il piano',
          text: 'In «Piano» scegli il giorno: a destra trovi le commesse da pianificare.',
        },
        {
          name: 'Trascina',
          text: 'Porta ogni commessa sulla riga dell’autista, all’ora di partenza.',
        },
        {
          name: 'L’autista riceve',
          text: 'Il viaggio arriva sul telefono dell’autista con una notifica.',
        },
      ],
    },
    faq: [
      {
        q: 'Posso pianificare senza trascinare?',
        a: 'Sì. Ogni commessa ha il pulsante «Pianifica»: scegli autista e ora da tastiera o con il dito.',
      },
      {
        q: 'Come calcola Rotta la fine del viaggio?',
        a: 'Somma i tempi del percorso tra le fermate e 30 minuti a fermata; senza percorso conta un’ora a fermata.',
      },
      {
        q: 'Posso togliere una commessa da un viaggio?',
        a: 'Sì, finché il viaggio non è partito e nessuna delle sue fermate è chiusa. La commessa torna da pianificare.',
      },
    ],
  },
  en: {
    name: 'Trip planning',
    summary: 'Customer orders dragged onto a driver and an hour.',
    title: 'Trip planning by driver and hour — Rotta',
    description:
      'Customer orders in one list, the day’s plan by driver and hour: drag an order and it lands in the right trip, with the driver’s vehicle.',
    keywords: [
      'trip planning',
      'transport order management',
      'driver scheduling',
      'haulage order planning',
      'dispatch planning',
      'Carbon Stealth',
    ],
    h1: 'Customer orders on the day’s plan, driver by driver',
    lead: 'Enter your customers’ orders, then drag them onto the day’s plan: one row per driver, one column per hour. Rotta puts them in that driver’s trip or opens a new one with their vehicle.',
    sections: [
      {
        h2: 'The order, as the customer sends it',
        text: 'Each order has the customer, their reference, loading and delivery dates, the price and 1 to 50 stops. Rotta gives it a sequential number per year.',
        points: [
          'Computed status: to plan, planned, in progress, closed or cancelled',
          'CSV import, up to 500 rows, all or nothing',
          'An order goes whole into a single trip, with its stops in order',
          'Two people cannot take the same order at the same moment',
        ],
      },
      {
        h2: 'The day’s plan',
        text: 'Each trip is a bar from its start time to the estimated end: route times between stops plus 30 minutes per stop. Alongside: the week with the number of trips per day, the “No time” column and the “Unassigned” row.',
      },
      {
        h2: 'Drag, and the trip builds itself',
        text: 'If the driver already has a trip that day, the order goes into it; otherwise a new trip starts with the vehicle you assigned to them. The customer and the sum of the prices carry over to the trip. Without dragging, by keyboard or on a tablet, there is the “Plan” button.',
      },
    ],
    howto: {
      h2: 'How to plan a day',
      steps: [
        {
          name: 'Enter the orders',
          text: 'In “Orders”, create the order with its stops, or import them from a CSV file.',
        },
        {
          name: 'Open the plan',
          text: 'In “Plan”, pick the day: the orders to plan are on the right.',
        },
        {
          name: 'Drag',
          text: 'Move each order onto the driver’s row, at the start time.',
        },
        {
          name: 'The driver receives it',
          text: 'The trip reaches the driver’s phone with a notification.',
        },
      ],
    },
    faq: [
      {
        q: 'Can I plan without dragging?',
        a: 'Yes. Each order has a “Plan” button: pick driver and time by keyboard or by touch.',
      },
      {
        q: 'How does Rotta estimate the end of a trip?',
        a: 'It adds the route times between stops and 30 minutes per stop; without a route it counts one hour per stop.',
      },
      {
        q: 'Can I take an order out of a trip?',
        a: 'Yes, as long as the trip has not started and none of its stops is closed. The order goes back to “to plan”.',
      },
    ],
  },
  bg: {
    name: 'Планиране на курсове',
    summary: 'Поръчките на клиентите, пуснати върху шофьор и час.',
    title: 'Планиране на курсове по шофьор и час — Rotta',
    description:
      'Поръчките на клиентите в един списък, планът на деня по шофьор и час: пускаш поръчка и тя влиза в правилния курс, с камиона на шофьора.',
    keywords: [
      'планиране на курсове',
      'поръчки за превоз',
      'разпределение на шофьори',
      'планиране на поръчки за превоз',
      'диспечерски план',
      'Carbon Stealth',
    ],
    h1: 'Поръчките в плана на деня, шофьор по шофьор',
    lead: 'Въвеждаш поръчките на клиентите и ги пускаш в плана на деня: ред на шофьор, колона на час. Rotta ги слага в курса на този шофьор или отваря нов с неговия камион.',
    sections: [
      {
        h2: 'Поръчката, както я праща клиентът',
        text: 'Всяка поръчка има клиент, неговия номер, дати на товарене и доставка, цена и от 1 до 50 спирки. Поредния номер за годината го дава Rotta.',
        points: [
          'Сметнато състояние: за планиране, планирана, в ход, приключена или отказана',
          'Внос от CSV файл, до 500 реда, всичко или нищо',
          'Поръчката влиза цялата в един курс, със спирките си по ред',
          'Двама души не могат да вземат една и съща поръчка едновременно',
        ],
      },
      {
        h2: 'Планът на деня',
        text: 'Всеки курс е лента от часа на тръгване до сметнатия край: времената по маршрута между спирките плюс 30 минути на спирка. Отстрани: седмицата с броя курсове на ден, колоната „Без час“ и редът „Неразпределени“.',
      },
      {
        h2: 'Пускаш и курсът се сглобява',
        text: 'Ако шофьорът вече има курс този ден, поръчката влиза в него; иначе започва нов курс с камиона, който си му дал. Клиентът и сборът на цените минават в курса. Без влачене, от клавиатура или таблет, има бутон „Планирай“.',
      },
    ],
    howto: {
      h2: 'Как да планираш деня',
      steps: [
        {
          name: 'Въведи поръчките',
          text: 'В „Поръчки“ създай поръчката със спирките или ги внеси от CSV файл.',
        },
        {
          name: 'Отвори плана',
          text: 'В „План“ избери деня: поръчките за планиране са вдясно.',
        },
        {
          name: 'Пусни',
          text: 'Премести всяка поръчка на реда на шофьора, в часа на тръгване.',
        },
        {
          name: 'Шофьорът получава',
          text: 'Курсът идва в телефона на шофьора с известие.',
        },
      ],
    },
    faq: [
      {
        q: 'Мога ли да планирам без влачене?',
        a: 'Да. Всяка поръчка има бутон „Планирай“: избираш шофьор и час от клавиатурата или с пръст.',
      },
      {
        q: 'Как Rotta смята края на курса?',
        a: 'Събира времената по маршрута между спирките и 30 минути на спирка; без маршрут брои един час на спирка.',
      },
      {
        q: 'Мога ли да махна поръчка от курс?',
        a: 'Да, докато курсът не е тръгнал и нито една от спирките ѝ не е приключена. Поръчката отново е за планиране.',
      },
    ],
  },
};
