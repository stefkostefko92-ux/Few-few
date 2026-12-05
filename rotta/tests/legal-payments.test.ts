import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A, плащанията и подизпълнителите (SPEC инв. 95, 67): целта, плащанията по фактурите и условията на
 * клиента, подизпълнителите като категория (може да са еднолични търговци) — на трите езика.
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

const WORDS: Record<Lang, { purpose: string; payments: string; carriers: string; sole: string }> = {
  it: {
    purpose: 'incassi delle fatture e scadenzario dei crediti e dei debiti',
    payments: 'incassi registrati (data, importo, nota) e condizioni di pagamento',
    carriers: 'Subvettori del Titolare:',
    sole: 'il subvettore può essere una ditta individuale',
  },
  en: {
    purpose: 'payments received on invoices and schedule of receivables and payables',
    payments: 'recorded payments (date, amount, note) and payment terms',
    carriers: 'Controller’s subcontracted carriers:',
    sole: 'the subcontracted carrier may be a sole trader',
  },
  bg: {
    purpose: 'плащанията по фактурите и падежите на вземанията и задълженията',
    payments: 'записаните плащания (дата, сума, бележка) и условията на плащане',
    carriers: 'Подизпълнители на Администратора:',
    sole: 'подизпълнителят може да е едноличен търговец',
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
  });
}
