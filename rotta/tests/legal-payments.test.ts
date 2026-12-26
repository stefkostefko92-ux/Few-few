import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A, плащанията и подизпълнителите (SPEC инв. 95, 67): целта, плащанията по фактурите и условията на
 * клиента, подизпълнителите като категория (може да са еднолични търговци), срокът и триенето им, мерките в
 * чл. 12 — на трите езика.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const dpa = (l: Lang): Block[] =>
  l === 'it'
    ? contractDocument({ kind: 'dpa', party: null, date: new Date() })
    : CONTRACT_TRANSLATIONS[l].dpa;
const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');
const leads = (blocks: Block[]) => blocks.flatMap((b) => ('lead' in b && b.lead ? [b.lead] : []));

const WORDS: Record<
  Lang,
  {
    purpose: string;
    payments: string;
    carriers: string;
    sole: string;
    keep: string;
    measure: string;
  }
> = {
  it: {
    purpose:
      'scadenzario dei crediti verso i clienti e dei debiti verso i subvettori, con la registrazione delle verifiche svolte dal Titolare',
    payments: 'incassi registrati (data, importo, nota) e condizioni di pagamento',
    carriers: 'Subvettori del Titolare:',
    sole: 'il subvettore può essere una ditta individuale',
    keep: 'Il subvettore senza costi né fatture collegati si cancella',
    measure: 'Incassi e subvettori:',
  },
  en: {
    purpose:
      'schedule of receivables from customers and payables to subcontracted carriers, recording the checks the Controller carries out',
    payments: 'recorded payments (date, amount, note) and payment terms',
    carriers: 'Controller’s subcontracted carriers:',
    sole: 'the subcontracted carrier may be a sole trader',
    keep: 'A subcontracted carrier with no linked costs or invoices can be deleted',
    measure: 'Payments and subcontracted carriers:',
  },
  bg: {
    purpose:
      'падежите на вземанията от клиентите и на задълженията към превозвачите подизпълнители, със записване на проверките, които Администраторът прави',
    payments: 'записаните плащания (дата, сума, бележка) и условията на плащане',
    // „Подизпълнители“ alone means sub-processors (art. 6): carriers are named apart (legal review M32).
    carriers: 'Превозвачи подизпълнители на Администратора:',
    sole: 'превозвачът подизпълнител може да е едноличен търговец',
    keep: 'Превозвач подизпълнител без свързани разходи и фактури може да се изтрие',
    measure: 'Плащания и превозвачи подизпълнители:',
  },
};

for (const l of LANGS) {
  test(`95/67 (${l}): Приложение A покрива плащанията и подизпълнителите`, () => {
    const d = dpa(l);
    const all = text(d);
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(all.includes(w.payments), `${l}: плащанията и условията при клиентите`);
    assert.ok(leads(d).includes(w.carriers), `${l}: подизпълнителите като категория`);
    assert.ok(all.includes(w.sole), `${l}: подизпълнителят може да е физическо лице`);
    assert.ok(all.includes(w.keep), `${l}: срокът и триенето на подизпълнителя`);
    assert.ok(leads(d).includes(w.measure), `${l}: мерките в чл. 12`);
  });
}
