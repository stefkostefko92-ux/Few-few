import type { Feature } from './types.js';

/** Сервизът на камионите и ремаркетата (SPEC инв. 94): записи, срокове по дата и километри, разход по камион. */
export const maintenance: Feature = {
  it: {
    name: 'Manutenzione mezzi',
    summary: 'Tagliandi, gomme e revisioni di camion e rimorchi, con scadenze per data e per km.',
    title: 'Manutenzione di camion e rimorchi — Rotta',
    description:
      'Registro della manutenzione di camion e rimorchi: interventi, officina, costi e foto, con prossima scadenza per data o per chilometri e costo per mezzo.',
    keywords: [
      'manutenzione camion',
      'registro manutenzione flotta',
      'scadenze tagliando camion',
      'gestione officina autotrasporto',
      'costi manutenzione mezzi',
      'Carbon Stealth',
    ],
    h1: 'La manutenzione dei mezzi in un solo registro',
    lead: 'Per ogni camion e rimorchio annoti cosa è stato fatto, dove, a quanti chilometri e quanto è costato. Rotta ti ricorda il prossimo intervento per data o per chilometri.',
    sections: [
      {
        h2: 'Cosa si registra',
        text: 'Ogni intervento ha data, chilometri, tipo, officina, descrizione e costo.',
        points: [
          'Tagliando, gomme, freni, revisione, tachigrafo, riparazione, sinistro e altro',
          'Foto della fattura o del pezzo, cifrate come gli altri file',
          'Prossima scadenza per data, che finisce in «Scadenze» con il promemoria',
          'Prossima scadenza per chilometri, avvisata quando il contachilometri si avvicina',
        ],
      },
      {
        h2: 'Dalla segnalazione dell’autista all’officina',
        text: 'Quando l’autista segnala un guasto dall’app, l’ufficio lo trasforma in un intervento con un pulsante: tipo, mezzo e descrizione sono già compilati.',
      },
      {
        h2: 'Quanto costa ogni mezzo',
        text: 'I costi di manutenzione si sommano per camion in una vista a parte dei margini. I viaggi restano come sono: il prezzo concordato e i costi del viaggio non cambiano.',
      },
    ],
    howto: {
      h2: 'Come si registra un intervento',
      steps: [
        {
          name: 'Scegli il mezzo',
          text: 'In «Manutenzione» scegli il camion o il rimorchio.',
        },
        {
          name: 'Compila l’intervento',
          text: 'Data, chilometri, tipo, officina e costo; aggiungi le foto se servono.',
        },
        {
          name: 'Imposta la prossima scadenza',
          text: 'Per data, per chilometri o entrambe: Rotta ti avvisa per tempo.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta sostituisce la revisione obbligatoria?',
        a: 'No. Rotta ti ricorda la scadenza; la revisione la fa l’officina o la motorizzazione autorizzata.',
      },
      {
        q: 'Da dove prende i chilometri?',
        a: 'Dal contachilometri che l’autista inserisce dall’app e dagli interventi registrati.',
      },
      {
        q: 'Chi vede i costi?',
        a: 'Solo chi in azienda vede i margini; l’autista non li vede.',
      },
    ],
  },
  en: {
    name: 'Fleet maintenance',
    summary: 'Services, tyres and inspections for trucks and trailers, due by date and by km.',
    title: 'Truck and trailer maintenance log — Rotta',
    description:
      'A maintenance log for trucks and trailers: work done, workshop, costs and photos, with the next service due by date or by kilometres and cost per vehicle.',
    keywords: [
      'truck maintenance log',
      'fleet maintenance software',
      'truck service reminders',
      'trailer maintenance tracking',
      'fleet maintenance costs',
      'Carbon Stealth',
    ],
    h1: 'Fleet maintenance in one log',
    lead: 'For every truck and trailer you note what was done, where, at what mileage and what it cost. Rotta reminds you of the next service by date or by kilometres.',
    sections: [
      {
        h2: 'What you record',
        text: 'Each job has a date, kilometres, type, workshop, description and cost.',
        points: [
          'Service, tyres, brakes, inspection, tachograph, repair, accident and other',
          'Photos of the invoice or the part, encrypted like every other file',
          'Next due date, which goes into “Deadlines” with a reminder',
          'Next due mileage, flagged as the odometer gets close',
        ],
      },
      {
        h2: 'From the driver’s report to the workshop',
        text: 'When a driver reports a fault in the app, the office turns it into a maintenance job with one button: type, vehicle and description are already filled in.',
      },
      {
        h2: 'What each vehicle costs',
        text: 'Maintenance costs add up per truck in a separate margin view. Trips stay as they are: the agreed price and the trip costs do not change.',
      },
    ],
    howto: {
      h2: 'How to log a job',
      steps: [
        {
          name: 'Pick the vehicle',
          text: 'In “Maintenance” pick the truck or the trailer.',
        },
        {
          name: 'Fill in the job',
          text: 'Date, kilometres, type, workshop and cost; add photos if needed.',
        },
        {
          name: 'Set the next one',
          text: 'By date, by kilometres or both: Rotta warns you in time.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta replace the mandatory inspection?',
        a: 'No. Rotta reminds you of the date; the inspection is done by an authorised workshop or test centre.',
      },
      {
        q: 'Where does the mileage come from?',
        a: 'From the odometer readings the driver enters in the app and from the logged jobs.',
      },
      {
        q: 'Who sees the costs?',
        a: 'Only the people in the company who see margins; drivers do not.',
      },
    ],
  },
  bg: {
    name: 'Сервиз на автопарка',
    summary: 'Обслужване, гуми и прегледи на камиони и ремаркета, със срок по дата и по километри.',
    title: 'Сервизна книга на камиони и ремаркета — Rotta',
    description:
      'Сервизна книга за камиони и ремаркета: ремонти, сервиз, разходи и снимки, със следващ срок по дата или по километри и разход по превозно средство.',
    keywords: [
      'сервизна книга камион',
      'поддръжка на автопарк',
      'напомняне за обслужване камион',
      'ремонти на ремаркета',
      'разходи за поддръжка на камиони',
      'Carbon Stealth',
    ],
    h1: 'Поддръжката на автопарка в една книга',
    lead: 'За всеки камион и ремарке записваш какво е направено, къде, на колко километра и колко е струвало. Rotta напомня за следващото обслужване по дата или по километри.',
    sections: [
      {
        h2: 'Какво се записва',
        text: 'Всеки ремонт има дата, километри, вид, сервиз, описание и цена.',
        points: [
          'Обслужване, гуми, спирачки, преглед, тахограф, ремонт, пътно произшествие и друго',
          'Снимки на фактурата или детайла, шифровани като всички файлове',
          'Следващ срок по дата — влиза в „Срокове“ с напомняне',
          'Следващ срок по километри — сигнал, когато километражът наближи',
        ],
      },
      {
        h2: 'От сигнала на шофьора до сервиза',
        text: 'Когато шофьорът съобщи за повреда от приложението, офисът я превръща в ремонт с един бутон: видът, превозното средство и описанието са попълнени.',
      },
      {
        h2: 'Колко струва всяко превозно средство',
        text: 'Разходите за поддръжка се събират по камион в отделен изглед на маржа. Курсовете остават същите: договорената цена и разходите по курса не се променят.',
      },
    ],
    howto: {
      h2: 'Как се записва ремонт',
      steps: [
        {
          name: 'Избери превозното средство',
          text: 'В „Сервиз“ избери камиона или ремаркето.',
        },
        {
          name: 'Попълни ремонта',
          text: 'Дата, километри, вид, сервиз и цена; добави снимки, ако трябва.',
        },
        {
          name: 'Сложи следващия срок',
          text: 'По дата, по километри или и двете: Rotta напомня навреме.',
        },
      ],
    },
    faq: [
      {
        q: 'Замества ли Rotta задължителния технически преглед?',
        a: 'Не. Rotta напомня за срока; прегледът се прави в оторизиран сервиз или пункт.',
      },
      {
        q: 'Откъде идват километрите?',
        a: 'От показанията на километража, които шофьорът въвежда в приложението, и от записаните ремонти.',
      },
      {
        q: 'Кой вижда разходите?',
        a: 'Само хората във фирмата, които виждат маржа; шофьорите не ги виждат.',
      },
    ],
  },
};
