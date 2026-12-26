import type { Feature } from './types.js';

/**
 * Плащанията и подизпълнителите (SPEC инв. 95): падежът по условията, етапите по чл. 83-bis DL 112/2008 като
 * сигнали, проверките на подизпълнителя. Не е правен или данъчен съвет.
 */
export const payments: Feature = {
  it: {
    name: 'Pagamenti e scadenze',
    summary: 'Incassi, scadenze oltre 60 giorni e subvettori verificati, in un solo elenco.',
    title: 'Pagamenti e scadenze nell’autotrasporto — Rotta',
    description:
      'Scadenza dai termini del cliente, avviso oltre 60 giorni, fatture scadute per fase e subvettori con Albo, regolarità contributiva e consenso.',
    keywords: [
      'scadenze pagamento autotrasporto',
      'art. 83-bis termini di pagamento',
      'incassi fatture trasporto',
      'subvettori verifica regolarità',
      'crediti e debiti autotrasportatori',
      'Carbon Stealth',
    ],
    h1: 'Incassi e scadenze, senza fogli a parte',
    lead: 'Ogni fattura emessa prende la scadenza dai termini del cliente. Rotta segna i pagamenti, anche parziali, e mostra cosa è scaduto e da quanto, per i tuoi clienti e per i tuoi subvettori.',
    sections: [
      {
        h2: 'La scadenza nasce con la fattura',
        text: 'Nel cliente imposti i giorni di pagamento, anche a fine mese. Alla fattura Rotta propone la scadenza; se supera i 60 giorni dalla data della fattura lo segnala, perché l’art. 83-bis del DL 112/2008 fissa quel limite per l’autotrasporto.',
        points: [
          'Pagamenti registrati come righe, anche più acconti sulla stessa fattura',
          'Con lo split payment il dovuto è l’imponibile, come nel file XML',
          'La fattura emessa non cambia: i pagamenti sono righe a parte e il saldato non supera il dovuto',
        ],
      },
      {
        h2: 'Le fatture scadute, per fase',
        text: 'Le fatture non pagate finiscono in «Scadenze» con la loro fase. Sono segnali per decidere, non calcoli: Rotta non calcola interessi né sanzioni.',
        points: [
          'Scaduta: oltre la data di scadenza',
          'Interessi: dal 61° giorno dalla data della fattura',
          'Rischio sanzione: dal 91° giorno',
        ],
      },
      {
        h2: 'Subvettori verificati sul viaggio',
        text: 'Per ogni subvettore registri partita IVA, numero di iscrizione all’Albo e data del certificato di regolarità contributiva. Quando registri il costo di subvezione di un viaggio, Rotta avvisa se manca l’Albo, se il certificato ha più di 3 mesi o se manca il consenso del committente alla subvezione. Le fatture dei subvettori seguono le stesse scadenze, dal lato dei debiti.',
      },
    ],
    howto: {
      h2: 'Come si segue un incasso',
      steps: [
        {
          name: 'Imposta i termini',
          text: 'Nella scheda del cliente indica i giorni di pagamento e se sono a fine mese.',
        },
        {
          name: 'Emetti la fattura',
          text: 'La scadenza arriva dai termini; puoi cambiarla prima dell’emissione.',
        },
        {
          name: 'Registra i pagamenti',
          text: 'Segna importo e data di ogni pagamento; il saldo si aggiorna da solo.',
        },
        {
          name: 'Controlla le scadenze',
          text: 'In «Scadenze», tra «Da incassare» e «Da pagare», vedi le fatture per fase e solleciti in tempo.',
        },
      ],
    },
    faq: [
      {
        q: 'Rotta calcola gli interessi di mora?',
        a: 'No. Rotta indica da quale giorno decorrono; l’importo lo calcoli tu o il tuo consulente.',
      },
      {
        q: 'Posso mettere una scadenza oltre 60 giorni?',
        a: 'Sì, ma Rotta lo segnala: per l’autotrasporto il limite dell’art. 83-bis vale anche se il contratto dice altro.',
      },
      {
        q: 'Il subvettore deve avere un account in Rotta?',
        a: 'No. Il subvettore è una scheda con i suoi dati e le sue fatture; non entra nel tuo gestionale.',
      },
    ],
  },
  en: {
    name: 'Payments and due dates',
    summary: 'Collections, due dates over 60 days and checked subcontractors in one list.',
    title: 'Payments and due dates for hauliers — Rotta',
    description:
      'Due date from the customer’s terms, a warning past 60 days, overdue invoices by stage and subcontractors with register, contribution status and consent.',
    keywords: [
      'haulage payment terms',
      'Italian 60-day payment limit transport',
      'freight invoice collections',
      'subcontractor carrier checks',
      'haulier receivables and payables',
      'Carbon Stealth',
    ],
    h1: 'Collections and due dates, without a side spreadsheet',
    lead: 'Every invoice you issue takes its due date from the customer’s terms. Rotta records payments, partial ones too, and shows what is overdue and by how long, for your customers and for your subcontractors.',
    sections: [
      {
        h2: 'The due date comes with the invoice',
        text: 'On the customer you set the payment days, end of month too. On the invoice Rotta proposes the due date; if it is more than 60 days after the invoice date it flags it, because art. 83-bis of Italian Decree-Law 112/2008 sets that limit for road haulage.',
        points: [
          'Payments recorded as lines, several instalments on one invoice too',
          'With split payment the amount due is the taxable amount, as in the XML file',
          'An issued invoice does not change: payments are separate lines and never exceed the amount due',
        ],
      },
      {
        h2: 'Overdue invoices, by stage',
        text: 'Unpaid invoices go into “Deadlines” with their stage. They are signals for a decision, not calculations: Rotta does not calculate interest or penalties.',
        points: [
          'Overdue: past the due date',
          'Interest: from day 61 after the invoice date',
          'Penalty risk: from day 91',
        ],
      },
      {
        h2: 'Subcontractors checked on the trip',
        text: 'For each subcontracted carrier you record the VAT number, the Italian haulage register (Albo) number and the date of the contribution status certificate. When you record a subcontracting cost on a trip, Rotta warns if the register number is missing, the certificate is more than 3 months old or the customer’s consent to subcontracting is missing. Subcontractors’ invoices follow the same due dates, on the payables side.',
      },
    ],
    howto: {
      h2: 'How to follow a payment',
      steps: [
        {
          name: 'Set the terms',
          text: 'On the customer’s card enter the payment days and whether they run from the end of the month.',
        },
        {
          name: 'Issue the invoice',
          text: 'The due date comes from the terms; you can change it before issuing.',
        },
        {
          name: 'Record the payments',
          text: 'Enter the amount and date of each payment; the balance updates on its own.',
        },
        {
          name: 'Check the deadlines',
          text: 'In “Deadlines” you see overdue invoices by stage and can chase them in time.',
        },
      ],
    },
    faq: [
      {
        q: 'Does Rotta calculate late payment interest?',
        a: 'No. Rotta shows the day from which it runs; you or your adviser calculate the amount.',
      },
      {
        q: 'Can I set a due date beyond 60 days?',
        a: 'Yes, but Rotta flags it: for road haulage the art. 83-bis limit applies even if the contract says otherwise.',
      },
      {
        q: 'Does the subcontractor need a Rotta account?',
        a: 'No. A subcontractor is a card with their details and invoices; they do not enter your system.',
      },
    ],
  },
  bg: {
    name: 'Плащания и падежи',
    summary: 'Плащания, падежи над 60 дни и проверени подизпълнители в един списък.',
    title: 'Плащания и падежи в автотранспорта — Rotta',
    description:
      'Падеж по условията на клиента, сигнал над 60 дни, просрочени фактури по етапи и подизпълнители с регистър, осигурителна редовност и съгласие.',
    keywords: [
      'падеж на плащане транспорт',
      'срок за плащане 60 дни Италия',
      'вземания по транспортни фактури',
      'проверка на подизпълнители превозвачи',
      'вземания и задължения превозвач',
      'Carbon Stealth',
    ],
    h1: 'Плащанията и падежите, без отделна таблица',
    lead: 'Всяка издадена фактура взима падежа от условията на клиента. Rotta записва плащанията, и частичните, и показва какво е просрочено и от колко време — за клиентите и за подизпълнителите ти.',
    sections: [
      {
        h2: 'Падежът се ражда с фактурата',
        text: 'В клиента задаваш дните за плащане, и от края на месеца. Във фактурата Rotta предлага падежа; ако е след 60 дни от датата на фактурата, го отбелязва, защото чл. 83-bis от италианския DL 112/2008 поставя тази граница за автотранспорта.',
        points: [
          'Плащанията се записват като редове, и няколко вноски по една фактура',
          'При split payment дължимото е основата, както в XML файла',
          'Издадената фактура не се променя: плащанията са отделни редове и не минават дължимото',
        ],
      },
      {
        h2: 'Просрочените фактури, по етапи',
        text: 'Неплатените фактури влизат в „Срокове“ с етапа си. Това са сигнали за решение, не сметки: Rotta не смята лихви и санкции.',
        points: [
          'Просрочена: след падежа',
          'Лихви: от 61-вия ден от датата на фактурата',
          'Риск от санкция: от 91-вия ден',
        ],
      },
      {
        h2: 'Подизпълнителите — проверени по курса',
        text: 'За всеки подизпълнител записваш ДДС номер, номер в италианския регистър на превозвачите (Albo) и датата на удостоверението за осигурителна редовност. Когато запишеш разход за подизпълнител по курс, Rotta предупреждава, ако липсва Albo, ако удостоверението е по-старо от 3 месеца или ако няма съгласие на възложителя за преотстъпването. Фактурите на подизпълнителите следват същите падежи, от страната на задълженията.',
      },
    ],
    howto: {
      h2: 'Как се следи едно плащане',
      steps: [
        {
          name: 'Задай условията',
          text: 'В картата на клиента въведи дните за плащане и дали текат от края на месеца.',
        },
        {
          name: 'Издай фактурата',
          text: 'Падежът идва от условията; можеш да го смениш преди издаването.',
        },
        {
          name: 'Запиши плащанията',
          text: 'Въведи сумата и датата на всяко плащане; остатъкът се обновява сам.',
        },
        {
          name: 'Провери сроковете',
          text: 'В „Срокове“ виждаш просрочените фактури по етапи и напомняш навреме.',
        },
      ],
    },
    faq: [
      {
        q: 'Смята ли Rotta лихвите за забава?',
        a: 'Не. Rotta показва от кой ден текат; сумата смяташ ти или консултантът ти.',
      },
      {
        q: 'Мога ли да сложа падеж след 60 дни?',
        a: 'Да, но Rotta го отбелязва: за автотранспорта границата по чл. 83-bis важи и когато договорът казва друго.',
      },
      {
        q: 'Трябва ли подизпълнителят да има акаунт в Rotta?',
        a: 'Не. Подизпълнителят е карта с данните и фактурите му; той не влиза в твоята система.',
      },
    ],
  },
};
