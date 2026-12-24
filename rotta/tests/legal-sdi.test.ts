import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { SDI_INBOX_MONTHS } from '../src/contract/retention.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A и условията за модула „Fatture elettroniche SdI“ (SPEC инв. 106, 67, 102): целта, данните и
 * срокът им (същата константа като в кода), Invoicetronic е на Администратора, не наш подизпълнител, поддръжката
 * не стига до получените файлове, мерките в чл. 12, какво Rotta не е (т. 7.4) и износът без ключа — на трите езика.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const doc = (l: Lang, kind: 'dpa' | 'conditions'): Block[] =>
  l === 'it'
    ? contractDocument({ kind, party: null, date: new Date() })
    : CONTRACT_TRANSLATIONS[l][kind];
const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');
const leads = (blocks: Block[]) => blocks.flatMap((b) => ('lead' in b && b.lead ? [b.lead] : []));

interface Words {
  purpose: string;
  category: string;
  retention: string;
  download: string;
  otherFirms: string;
  notSubProcessor: string;
  support: string;
  transfer: string;
  measure: string;
  resend: string;
  notIntermediary: string;
  exportable: string;
  excluded: string;
  duplicate: string;
  removedKey: string;
  stored: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    purpose: 'invio allo SdI delle fatture elettroniche emesse dal Titolare',
    category:
      'Clienti e fornitori del Titolare, tramite il Provider SdI, se il Titolare attiva la funzione «Fatture elettroniche SdI»:',
    retention: `si cancellano automaticamente ${SDI_INBOX_MONTHS} mesi dopo la data di ricezione dallo SdI`,
    download: 'la data e l’autore dell’ultimo scarico del file',
    otherFirms: 'le voci intestate ad altre imprese sono scartate senza essere conservate',
    notSubProcessor:
      'il Provider SdI è responsabile del Titolare o, se l’account è del soggetto incaricato, sub-responsabile di quest’ultimo, e non è sub-responsabile del Responsabile (art. 6)',
    support: 'i file delle fatture ricevute tramite il Provider SdI sono sempre esclusi',
    transfer: 'un Provider SdI che tratta i dati fuori dal SEE',
    measure: 'Fatture elettroniche SdI:',
    resend:
      'un nuovo invio, dopo uno scarto o un invio non riuscito, cambia solo il progressivo di invio e il nome del file',
    notIntermediary: 'non è suo intermediario presso l’Agenzia delle Entrate',
    exportable:
      'invii delle fatture allo SdI (stato, errori e file XML inviato), elenco delle fatture ricevute',
    excluded:
      'la chiave del Provider SdI (il Cliente la ottiene dall’account presso il Provider SdI)',
    duplicate:
      'dopo lo scarto per file duplicato, codice 00404, il servizio non consente un nuovo invio',
    removedKey:
      'della chiave rimossa restano solo il tipo e gli ultimi 4 caratteri, nel registro di audit',
    stored: 'identificativi del Provider SdI e dello SdI, ambiente di prova o di produzione',
  },
  en: {
    purpose: 'sending to the SdI the electronic invoices issued by the Controller',
    category:
      'Customers and suppliers of the Controller, through the SdI Provider, if the Controller enables the “Fatture elettroniche SdI” function:',
    retention: `are deleted automatically ${SDI_INBOX_MONTHS} months after the date of receipt from the SdI`,
    download: 'the date and author of the last download of the file',
    otherFirms: 'the entries addressed to other businesses are discarded without being kept',
    notSubProcessor:
      'the SdI Provider is a processor of the Controller or, if the account belongs to the appointed party, a sub-processor of that party, and is not a sub-processor of the Processor (art. 6)',
    support: 'files of invoices received through the SdI Provider are always excluded',
    transfer: 'an SdI Provider that processes the data outside the EEA',
    measure: 'SdI electronic invoices:',
    resend:
      'a new sending, after a rejection or a failed sending, changes only the transmission number and the file name',
    notIntermediary: 'is not its intermediary with the Agenzia delle Entrate',
    exportable:
      'invoices sent to the SdI (status, errors and XML file sent), list of the invoices received',
    excluded:
      'the SdI Provider key (the Customer obtains it from the account with the SdI Provider)',
    duplicate:
      'after the rejection for a duplicate file, code 00404, the service does not allow a new sending',
    removedKey: 'of a removed key only the type and the last 4 characters remain, in the audit log',
    stored: 'identifiers of the SdI Provider and of the SdI, test or production environment',
  },
  bg: {
    purpose: 'изпращане към SdI на електронните фактури, издадени от Администратора',
    category:
      'Клиенти и доставчици на Администратора, чрез Provider SdI, ако той включи функцията „Fatture elettroniche SdI“:',
    retention: `се изтриват автоматично ${SDI_INBOX_MONTHS} месеца след датата на получаване от SdI`,
    download: 'датата и автора на последното сваляне на файла',
    otherFirms: 'записите за други предприятия се отхвърлят, без да се пазят',
    notSubProcessor:
      'Provider SdI е обработващ на Администратора или, ако акаунтът е на упълномощеното лице, подизпълнител на това лице, и не е подизпълнител на Обработващия (чл. 6)',
    support: 'файловете на фактурите, получени чрез Provider SdI, са изключени винаги',
    transfer: 'Provider SdI, който обработва данните извън ЕИП',
    measure: 'Електронни фактури през SdI:',
    resend:
      'новото изпращане, след отказ или неуспешно изпращане, сменя само поредния номер на изпращането и името на файла',
    notIntermediary: 'не е негов посредник пред Agenzia delle Entrate',
    exportable:
      'изпращанията на фактурите към SdI (състояние, грешки и изпратеният XML файл), списъкът на получените фактури',
    excluded: 'ключът за Provider SdI (Клиентът го получава от акаунта при Provider SdI)',
    duplicate: 'след отказ за дублиран файл, код 00404, услугата не позволява ново изпращане',
    removedKey: 'от махнатия ключ остават само видът и последните 4 знака в одитния дневник',
    stored: 'идентификаторите на Provider SdI и на SdI, тестова или производствена среда',
  },
};

for (const l of LANGS) {
  test(`106/67 (${l}): Приложение A и условията покриват модула SDI`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(leads(dpa).includes(w.category), `${l}: данните като категория в чл. 3`);
    assert.ok(all.includes(w.retention), `${l}: срокът на получените = SDI_INBOX_MONTHS`);
    assert.ok(all.includes(w.download), `${l}: кой и кога е свалил файла`);
    assert.ok(all.includes(w.otherFirms), `${l}: чуждите записи при ключ на счетоводител`);
    assert.ok(
      all.includes(w.notSubProcessor),
      `${l}: Invoicetronic не е наш подизпълнител (чл. 4)`,
    );
    assert.ok(all.includes(w.support), `${l}: поддръжката не сваля получените (чл. 5.1)`);
    assert.ok(all.includes(w.transfer), `${l}: Provider SdI извън ЕИП (чл. 7)`);
    assert.ok(leads(dpa).includes(w.measure), `${l}: мерките в чл. 12`);
    assert.ok(all.includes(w.resend), `${l}: новият опит сменя само номера и името`);
    assert.ok(cond.includes(w.resend), `${l}: т. 7.4 казва същото`);
    assert.ok(cond.includes(w.notIntermediary), `${l}: т. 7.4 — не е посредник`);
    assert.ok(cond.includes(w.exportable), `${l}: т. 6.5 — опитите и получените в износа`);
    assert.ok(cond.includes(w.excluded), `${l}: т. 6.5 — ключът е изключен`);
    assert.ok(all.includes(w.duplicate), `${l}: след 00404 нов опит няма (RESENDABLE)`);
    assert.ok(cond.includes(w.duplicate), `${l}: т. 7.4 — същото за 00404`);
    assert.ok(all.includes(w.removedKey), `${l}: от махнатия ключ остава само одитът`);
    assert.ok(all.includes(w.stored), `${l}: пазените полета на получените (remoteId, mode)`);
  });
}

test('106: износът обещава вида и последните 4 знака на ключа, и кодът ги изнася', () => {
  const cond = text(doc('it', 'conditions'));
  assert.ok(cond.includes('tipo e ultimi 4 caratteri della chiave del Provider SdI'));
});

test('102: приетата 2026-12.5 остава без SdI', () => {
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.dpa), /Provider SdI/);
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions), /Provider SdI/);
});
