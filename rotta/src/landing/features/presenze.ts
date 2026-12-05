import type { Feature } from './types.js';

/**
 * Часовете за заплатите (SPEC инв. 91), отсъствията (инв. 92) и командировките (инв. 93). Rotta не смята
 * заплати и не е LUL: дава входа за консултанта.
 */
export const presenze: Feature = {
  it: {
    name: 'Presenze e ore',
    summary:
      'Le ore di ogni autista dal tachigrafo e dall’app, pronte per il consulente del lavoro.',
    title: 'Presenze e ore degli autisti per le paghe — Rotta',
    description:
      'Ore di guida, altre mansioni e disponibilità dal tachigrafo e dall’app, mese chiuso e confermato dall’autista, export per il consulente del lavoro.',
    keywords: [
      'presenze autisti',
      'ore autisti buste paga',
      'orario di lavoro autotrasporto',
      'CCNL logistica trasporto merci',
      'consulente del lavoro export',
      'Carbon Stealth',
    ],
    h1: 'Le ore degli autisti, pronte per le buste paga',
    lead: 'Rotta mette insieme il file del tachigrafo e le timbrature dall’app: per ogni autista e ogni giorno vedi guida, altre mansioni, disponibilità e pause. A fine mese chiudi, l’autista conferma e il consulente del lavoro scarica il file.',
    sections: [
      {
        h2: 'Da dove vengono le ore',
        text: 'La base è il file .DDD del tachigrafo. Dove manca la carta o il mezzo, l’autista timbra «Inizio turno», «Pausa» e «Fine turno» nell’app, anche senza rete. La timbratura non registra la posizione.',
        points: [
          'Giorni divisi a mezzanotte, ora di Roma, anche al cambio dell’ora legale',
          'Ordinarie, straordinarie, notturne e festive secondo il CCNL Logistica, trasporto merci e spedizione, modificabile per azienda',
          'Correzioni dell’ufficio solo con motivo, nel registro delle modifiche',
          'Avvisi indicativi su 60 ore settimanali, media di 48 e 6 ore senza pausa: nessuna azione automatica',
        ],
      },
      {
        h2: 'Assenze e trasferte nello stesso mese',
        text: 'Ferie, permessi e malattia entrano nel giorno con il codice voce del consulente. Per la malattia Rotta tiene solo le date e il numero di protocollo, mai la diagnosi, e il tipo di assenza lo vedono solo titolare, amministratore e consulente. Le trasferte mostrano ore fuori sede, Paesi e pernottamenti come proposta: il trattamento fiscale lo decide il consulente.',
      },
      {
        h2: 'Il consulente entra solo per le paghe',
        text: 'Il ruolo «Consulente del lavoro» accede con codice dell’app di autenticazione e vede solo ore, assenze e trasferte dei dipendenti: niente GPS, viaggi, clienti o fatture. Scarica CSV con i codici del suo software, Excel e il PDF mensile confermato dall’autista. Rotta non calcola le buste paga e non sostituisce il Libro unico del lavoro.',
      },
    ],
    howto: {
      h2: 'Come si chiude un mese',
      steps: [
        {
          name: 'Carica i tachigrafi',
          text: 'Importa i file .DDD; le timbrature dall’app arrivano da sole.',
        },
        {
          name: 'Controlla gli avvisi',
          text: 'In «Presenze» guarda la griglia autisti per giorni e correggi con un motivo dove serve.',
        },
        {
          name: 'Chiudi il mese',
          text: 'L’amministratore chiude il mese: l’autista lo conferma o segnala un errore dall’app.',
        },
        {
          name: 'Passa i dati',
          text: 'Il consulente scarica CSV, Excel o PDF, oppure lo fai tu e glielo mandi.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta calcola le buste paga?',
        a: 'No. Rotta raccoglie e verifica le ore, le assenze e le trasferte; il calcolo e le scelte restano al consulente del lavoro.',
      },
      {
        q: 'L’app registra dove si trova l’autista quando timbra?',
        a: 'No. La timbratura salva solo l’ora e il tipo, senza posizione, e non accende il GPS.',
      },
      {
        q: 'Quanto restano conservate le ore?',
        a: 'Fino alla fine del mese più cinque anni, poi si cancellano da sole. I file del tachigrafo restano 395 giorni.',
      },
    ],
  },
  en: {
    name: 'Working hours',
    summary:
      'Each driver’s hours from the tachograph and the app, ready for the payroll consultant.',
    title: 'Driver working hours for payroll — Rotta',
    description:
      'Driving, other work and availability from the tachograph and the app, a month closed and confirmed by the driver, and an export for the payroll consultant.',
    keywords: [
      'driver working hours',
      'truck driver payroll hours',
      'mobile workers working time',
      'Italian payroll export',
      'tachograph hours report',
      'Carbon Stealth',
    ],
    h1: 'Driver hours, ready for payroll',
    lead: 'Rotta combines the tachograph file with clock-ins from the app: for every driver and every day you see driving, other work, availability and breaks. At the end of the month you close it, the driver confirms and the payroll consultant downloads the file.',
    sections: [
      {
        h2: 'Where the hours come from',
        text: 'The base is the tachograph .DDD file. Where the card or the truck has none, the driver taps “Start shift”, “Break” and “End shift” in the app, even offline. A clock-in records no location.',
        points: [
          'Days split at midnight, Rome time, including the daylight saving change',
          'Ordinary, overtime, night and holiday hours under the Italian logistics and freight collective agreement, adjustable per company',
          'Office corrections only with a reason, in the change log',
          'Indicative alerts for 60 hours a week, a 48-hour average and 6 hours without a break: no automatic action',
        ],
      },
      {
        h2: 'Absences and trips away in the same month',
        text: 'Holidays, leave and sickness enter the day with the consultant’s pay code. For sickness Rotta keeps only the dates and the certificate number, never the diagnosis, and only the owner, the administrator and the consultant see the type of absence. Trips away show hours away from base, countries and nights out as a proposal: the tax treatment is the consultant’s call.',
      },
      {
        h2: 'The consultant only sees payroll',
        text: 'The “Payroll consultant” role signs in with an authenticator app code and sees only employees’ hours, absences and trips away: no GPS, trips, customers or invoices. They download a CSV with their software’s codes, Excel and the monthly PDF confirmed by the driver. Rotta does not calculate payslips and does not replace the Italian employment register (LUL).',
      },
    ],
    howto: {
      h2: 'How a month is closed',
      steps: [
        {
          name: 'Upload the tachographs',
          text: 'Import the .DDD files; clock-ins from the app arrive on their own.',
        },
        {
          name: 'Check the alerts',
          text: 'In “Hours” look at the drivers-by-days grid and correct with a reason where needed.',
        },
        {
          name: 'Close the month',
          text: 'The administrator closes the month: the driver confirms it or reports an error in the app.',
        },
        {
          name: 'Hand over the data',
          text: 'The consultant downloads CSV, Excel or PDF, or you do it and send it.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta calculate payslips?',
        a: 'No. Rotta collects and checks hours, absences and trips away; the calculation and the choices stay with the payroll consultant.',
      },
      {
        q: 'Does the app record where the driver is when clocking in?',
        a: 'No. A clock-in saves only the time and the type, with no location, and does not turn on GPS.',
      },
      {
        q: 'How long are the hours kept?',
        a: 'Until the end of the month plus five years, then they are deleted automatically. Tachograph files are kept for 395 days.',
      },
    ],
  },
  bg: {
    name: 'Работно време',
    summary:
      'Часовете на всеки шофьор от тахографа и приложението, готови за счетоводителя по заплатите.',
    title: 'Работно време на шофьорите за заплатите — Rotta',
    description:
      'Шофиране, друга работа и разположение от тахографа и приложението, месец, затворен и потвърден от шофьора, и износ за консултанта по заплатите.',
    keywords: [
      'работно време шофьори',
      'часове за заплати шофьори',
      'отчет на работното време транспорт',
      'износ за счетоводител по заплати',
      'тахограф часове отчет',
      'Carbon Stealth',
    ],
    h1: 'Часовете на шофьорите, готови за заплатите',
    lead: 'Rotta събира файла от тахографа и отметките от приложението: за всеки шофьор и всеки ден виждаш шофиране, друга работа, разположение и почивки. В края на месеца го затваряш, шофьорът потвърждава, а консултантът по заплатите сваля файла.',
    sections: [
      {
        h2: 'Откъде идват часовете',
        text: 'Основата е файлът .DDD от тахографа. Където няма карта или тахограф, шофьорът натиска „Начало на смяната“, „Почивка“ и „Край на смяната“ в приложението, и без мрежа. Отметката не записва местоположение.',
        points: [
          'Дните се делят в полунощ по римско време, и при смяната на лятното часово време',
          'Обикновени, извънредни, нощни и празнични часове по италианския колективен договор за логистика и превоз на товари, с настройки по фирма',
          'Поправките от офиса са само с причина и остават в дневника на промените',
          'Ориентировъчни сигнали за 60 часа седмично, средно 48 и 6 часа без почивка — без автоматично действие',
        ],
      },
      {
        h2: 'Отсъствия и командировки в същия месец',
        text: 'Отпуск, разрешения и болничен влизат в деня с кода на перото на консултанта. За болничния Rotta пази само датите и номера на протокола, никога диагнозата, а вида на отсъствието виждат само собственикът, администраторът и консултантът. Командировките показват часове извън седалището, държави и нощувки като предложение — данъчното третиране решава консултантът.',
      },
      {
        h2: 'Консултантът влиза само за заплатите',
        text: 'Ролята „Консултант по заплатите“ влиза с код от приложение за удостоверяване и вижда само часовете, отсъствията и командировките на служителите — без GPS, курсове, клиенти и фактури. Сваля CSV с кодовете на своя софтуер, Excel и месечния PDF, потвърден от шофьора. Rotta не смята заплати и не замества италианския трудов регистър (LUL).',
      },
    ],
    howto: {
      h2: 'Как се затваря месец',
      steps: [
        {
          name: 'Качи тахографите',
          text: 'Внеси файловете .DDD; отметките от приложението идват сами.',
        },
        {
          name: 'Провери сигналите',
          text: 'В „Часове“ виж решетката шофьори × дни и поправи с причина, където трябва.',
        },
        {
          name: 'Затвори месеца',
          text: 'Администраторът затваря месеца, а шофьорът го потвърждава или съобщава за грешка от приложението.',
        },
        {
          name: 'Предай данните',
          text: 'Консултантът сваля CSV, Excel или PDF — или ти ги сваляш и му ги пращаш.',
        },
      ],
    },
    faq: [
      {
        q: 'Смята ли Rotta заплатите?',
        a: 'Не. Rotta събира и проверява часовете, отсъствията и командировките; сметката и решенията остават на консултанта по заплатите.',
      },
      {
        q: 'Записва ли приложението къде е шофьорът, когато отбелязва?',
        a: 'Не. Отметката пази само часа и вида, без местоположение, и не включва GPS.',
      },
      {
        q: 'Колко дълго се пазят часовете?',
        a: 'До края на месеца плюс пет години, после се трият сами. Файловете от тахографа се пазят 395 дни.',
      },
    ],
  },
};
