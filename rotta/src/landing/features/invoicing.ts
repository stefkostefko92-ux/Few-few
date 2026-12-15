import type { Feature } from './types.js';

/** FatturaPA (SPEC инв. 71), изпращането през Invoicetronic с ключа на фирмата (инв. 106) и маржът по курс (инв. 72). */
export const invoicing: Feature = {
  it: {
    name: 'Fattura elettronica',
    summary:
      'Dai viaggi consegnati alla fattura FatturaPA, inviata allo SdI con la tua chiave Invoicetronic.',
    title: 'Fattura elettronica FatturaPA per trasporti — Rotta',
    description:
      'Dai viaggi consegnati al file XML FatturaPA valido sullo schema 1.2.2: numerazione senza buchi, regimi IVA del trasporto, split payment e bollo.',
    keywords: [
      'fattura elettronica autotrasporto',
      'FatturaPA XML',
      'fatturazione trasporti',
      'software fatture SdI',
      'split payment trasporti',
      'Carbon Stealth',
    ],
    h1: 'Dai viaggi alla fattura elettronica, senza ricopiare',
    lead: 'Scegli il committente e i suoi viaggi con prezzo: Rotta prepara la bozza, ti dice quali dati mancano e all’emissione genera il file XML FatturaPA con un numero progressivo senza buchi.',
    sections: [
      {
        h2: 'Cosa c’è nel file',
        text: 'Un file per fattura, con il nome che chiede lo SdI e i dati dei viaggi nelle righe.',
        points: [
          'Formato FPR12 (tra privati, non verso la PA), tipo documento TD01, valido sullo schema XSD 1.2.2',
          'Numero progressivo per anno, senza buchi anche con più persone al lavoro',
          'IVA al 22 %, inversione contabile per committenti UE, operazione non soggetta fuori UE e N3.4 per i trasporti commissionati da esportatore, importatore, destinatario o spedizioniere',
          'Scissione dei pagamenti (split payment) e proposta del bollo oltre 77,47 €',
        ],
      },
      {
        h2: 'Emessa una volta, poi non si tocca',
        text: 'La fattura emessa e le sue righe non si modificano né si cancellano: cambiano solo «inviata» e «pagata». Se poi correggi i dati del cliente, il file già emesso resta com’era. Finché è bozza la cambi o la elimini e i viaggi tornano liberi.',
      },
      {
        h2: 'Allo SdI con il tuo canale',
        text: 'Con il modulo «Fatture elettroniche SdI» Rotta invia la fattura tramite Invoicetronic, con la chiave del tuo contratto con loro: vedi consegna, scarto e codici di errore, e le fatture ricevute dai fornitori. Rotta non è un canale accreditato né un sistema di conservazione. Senza il modulo scarichi l’XML e lo carichi nel portale «Fatture e Corrispettivi» o lo passi al tuo intermediario. Il PDF è solo una copia di cortesia. Per ogni viaggio vedi anche carburante, pedaggi e subvezione contro il prezzo concordato.',
      },
    ],
    howto: {
      h2: 'Come emettere una fattura',
      steps: [
        {
          name: 'Dai un prezzo ai viaggi',
          text: 'Nel viaggio indica il committente e il prezzo concordato, IVA esclusa.',
        },
        {
          name: 'Crea la bozza',
          text: 'In «Fatture» scegli il committente e i viaggi da fatturare, fino a 200.',
        },
        {
          name: 'Controlla ed emetti',
          text: 'Rotta elenca i dati mancanti; all’emissione assegna il numero e scrive il file.',
        },
        {
          name: 'Invia allo SdI',
          text: 'Con il modulo attivo premi «Invia allo SdI» e segui l’esito; altrimenti scarica il file FatturaPA e caricalo o passalo al tuo intermediario.',
        },
      ],
    },
    faq: [
      {
        q: 'Posso mettere più viaggi in una fattura?',
        a: 'Sì, fino a 200 viaggi dello stesso committente. Ogni viaggio si fattura una sola volta.',
      },
      {
        q: 'Posso correggere una fattura emessa?',
        a: 'No: la fattura emessa non si modifica né si cancella. Finché è bozza puoi cambiarla o eliminarla.',
      },
      {
        q: 'Chi sceglie il regime IVA di ogni riga?',
        a: 'Tu. Rotta propone il regime in base al Paese del committente, ma la scelta e la responsabilità restano all’azienda.',
      },
    ],
  },
  en: {
    name: 'E-invoicing',
    summary:
      'From delivered trips to a FatturaPA invoice, sent to SdI with your Invoicetronic key.',
    title: 'FatturaPA e-invoicing for haulage firms — Rotta',
    description:
      'From delivered trips to a FatturaPA XML file valid against schema 1.2.2: gap-free numbering, transport VAT regimes, split payment and stamp duty.',
    keywords: [
      'FatturaPA software',
      'Italian e-invoicing',
      'haulage invoicing',
      'SdI XML invoice',
      'transport VAT Italy',
      'Carbon Stealth',
    ],
    h1: 'From trips to an e-invoice, without retyping',
    lead: 'Pick the customer and their priced trips: Rotta prepares the draft, tells you what is missing and, when you issue it, writes the FatturaPA XML file with a gap-free sequential number.',
    sections: [
      {
        h2: 'What the file contains',
        text: 'One file per invoice, named as SdI requires, with the trips in its lines.',
        points: [
          'FPR12 format (between businesses, not to public administrations), document type TD01, valid against XSD schema 1.2.2',
          'Sequential number per year, with no gaps even when several people work at once',
          '22 % VAT, reverse charge for EU customers, out of scope outside the EU and N3.4 for trips ordered by an exporter, importer, consignee or forwarder',
          'Split payment and a stamp duty suggestion above €77.47',
        ],
      },
      {
        h2: 'Issued once, then locked',
        text: 'An issued invoice and its lines cannot be changed or deleted: only “sent” and “paid” change. If you later edit the customer, the issued file stays as it was. While it is a draft you can change or delete it and the trips are freed.',
      },
      {
        h2: 'To SdI through your own channel',
        text: 'With the “SdI e-invoices” module Rotta sends the invoice through Invoicetronic, with the key from your own contract with them: you see delivery, rejection and error codes, and the invoices your suppliers send you. Rotta is not an accredited channel or an archiving system. Without the module you download the XML and upload it to the Revenue Agency portal or hand it to your intermediary. The PDF is a courtesy copy only. For each trip you also see fuel, tolls and subcontracting against the agreed price.',
      },
    ],
    howto: {
      h2: 'How to issue an invoice',
      steps: [
        {
          name: 'Price the trips',
          text: 'In the trip, set the customer and the agreed price, excluding VAT.',
        },
        {
          name: 'Create the draft',
          text: 'In “Invoices”, pick the customer and the trips to invoice, up to 200.',
        },
        {
          name: 'Check and issue',
          text: 'Rotta lists what is missing; issuing assigns the number and writes the file.',
        },
        {
          name: 'Send to SdI',
          text: 'With the module on, press “Send to SdI” and follow the outcome; otherwise download the FatturaPA file and upload it or give it to your intermediary.',
        },
      ],
    },
    faq: [
      {
        q: 'Can one invoice cover several trips?',
        a: 'Yes, up to 200 trips for the same customer. Each trip can be invoiced only once.',
      },
      {
        q: 'Can I correct an issued invoice?',
        a: 'No: an issued invoice cannot be changed or deleted. While it is a draft you can change or delete it.',
      },
      {
        q: 'Who chooses the VAT regime of each line?',
        a: 'You do. Rotta suggests one from the customer’s country, but the choice and the responsibility stay with the company.',
      },
    ],
  },
  bg: {
    name: 'Електронни фактури',
    summary:
      'От доставените курсове до фактура FatturaPA, пратена към SdI с твоя ключ на Invoicetronic.',
    title: 'Електронни фактури FatturaPA за превозвачи — Rotta',
    description:
      'От доставените курсове до XML файл FatturaPA, валиден по схема 1.2.2: номерация без дупки, ДДС режимите на превоза, split payment и гербов налог.',
    keywords: [
      'електронни фактури Италия',
      'FatturaPA',
      'фактуриране на превози',
      'софтуер за фактури SdI',
      'ДДС при превоз',
      'Carbon Stealth',
    ],
    h1: 'От курсовете до електронната фактура, без преписване',
    lead: 'Избираш клиента и неговите курсове с цена: Rotta прави черновата, казва какво липсва и при издаването пише XML файла FatturaPA с пореден номер без дупки.',
    sections: [
      {
        h2: 'Какво има във файла',
        text: 'Един файл на фактура, с името, което иска SdI, и курсовете в редовете.',
        points: [
          'Формат FPR12 (между частни, не към публична администрация), вид документ TD01, валиден по XSD схема 1.2.2',
          'Пореден номер за годината, без дупки дори когато работят няколко души едновременно',
          'ДДС 22 %, обратно начисляване за клиенти от ЕС, извън обхвата извън ЕС и N3.4 за курсове, възложени от износител, вносител, получател или спедитор',
          'Разделено плащане (split payment) и предложение за гербов налог над 77,47 €',
        ],
      },
      {
        h2: 'Издадена веднъж, после не се пипа',
        text: 'Издадената фактура и редовете ѝ не се променят и не се трият: сменят се само „изпратена“ и „платена“. Ако после поправиш данните на клиента, издаденият файл остава какъвто е. Докато е чернова, я сменяш или изтриваш и курсовете се освобождават.',
      },
      {
        h2: 'Към SdI през твоя канал',
        text: 'С модула „Fatture elettroniche SdI“ Rotta праща фактурата през Invoicetronic, с ключа от твоя договор с тях: виждаш доставка, отказ и кодовете на грешките, и фактурите от доставчиците. Rotta не е акредитиран канал, нито система за съхранение. Без модула сваляш XML-а и го качваш в портала на италианската данъчна агенция или го даваш на посредника си. PDF-ът е само копие за удобство. За всеки курс виждаш и гориво, пътни такси и подизпълнители срещу уговорената цена.',
      },
    ],
    howto: {
      h2: 'Как да издадеш фактура',
      steps: [
        {
          name: 'Дай цена на курсовете',
          text: 'В курса посочи клиента и уговорената цена без ДДС.',
        },
        {
          name: 'Създай черновата',
          text: 'Във „Фактури“ избери клиента и курсовете за фактуриране, до 200.',
        },
        {
          name: 'Провери и издай',
          text: 'Rotta изброява липсващите данни; при издаването дава номер и пише файла.',
        },
        {
          name: 'Прати към SdI',
          text: 'С включен модул натисни „Invia allo SdI“ и следи резултата; иначе свали файла FatturaPA и го качи или го дай на посредника си.',
        },
      ],
    },
    faq: [
      {
        q: 'Може ли една фактура да има няколко курса?',
        a: 'Да, до 200 курса на един и същ клиент. Всеки курс се фактурира само веднъж.',
      },
      {
        q: 'Мога ли да поправя издадена фактура?',
        a: 'Не: издадената фактура не се променя и не се трие. Докато е чернова, можеш да я смениш или изтриеш.',
      },
      {
        q: 'Кой избира ДДС режима на всеки ред?',
        a: 'Ти. Rotta предлага режим по държавата на клиента, но изборът и отговорността остават на фирмата.',
      },
    ],
  },
};
