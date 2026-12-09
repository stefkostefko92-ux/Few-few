import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { CONTRACT_CHANGES } from '../src/contract/changes.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Поправките по правния преглед на 2026-12.6 преди издаването (SPEC инв. 67, 110), на трите езика:
 * т. 7.6 запазва отговорността при умисъл и груба небрежност (H3); т. 7.1(a) казва какво се мери и какво не (7a);
 * т. 7.5 — общият дневен таван и знакът „Da bozza IA“ (7b, 7c); т. 8.2 — датата за всеки получател и действието
 * на отказа; т. 9.2 и чл. 10.2 на DPA — доказателствата 5 години от изтриването (M2); резюмето в писмото казва
 * новите обработвания без включване и т. 8.3 (H1). Не е правен съвет.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const doc = (l: Lang, kind: 'dpa' | 'conditions'): Block[] =>
  l === 'it'
    ? contractDocument({ kind, party: null, date: new Date() })
    : CONTRACT_TRANSLATIONS[l][kind];
const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');
const point = (blocks: Block[], lead: string) => {
  const b = blocks.find((x) => 'lead' in x && x.lead === lead);
  assert.ok(b && 'text' in b, `т. ${lead}`);
  return b.text;
};

const WORDS: Record<Lang, Record<string, string>> = {
  it: {
    h3: 'Salvo dolo o colpa grave, il Fornitore non risponde di posizioni mancanti',
    h3keep: 'resta fermo l’art. 7.3',
    measured: 'ed è rilevata dal Fornitore, che su richiesta ne comunica i dati del mese',
    thirdParty: 'non si considerano le interruzioni dovute allo SdI e ai servizi di terzi',
    paid: 'la quota non goduta dell’importo pagato',
    cap: 'il numero complessivo di documenti al giorno per tutti i clienti del servizio',
    manual: 'la commessa si può sempre inserire manualmente',
    mark: '«Da bozza IA»',
    perRecipient: 'per lui la data di efficacia è il trentesimo giorno successivo all’invio',
    effect: 'il recesso ha effetto da tale data o, se il Cliente lo chiede, da una data anteriore',
    proof: 'per 5 anni dalla cancellazione dei dati del Cliente (art. 6.4)',
    dpaProof: 'Restano salvi i dati di cui il Responsabile è titolare',
  },
  en: {
    h3: 'Except for wilful misconduct or gross negligence, the Supplier is not liable for missing',
    h3keep: 'art. 7.3 remains unaffected',
    measured: 'and is measured by the Supplier, which provides the month’s data on request',
    thirdParty: 'interruptions caused by the SdI and by third-party services',
    paid: 'the unused share of the amount paid',
    cap: 'the total number of documents per day for all customers of the service',
    manual: 'the order can always be entered manually',
    mark: '“Da bozza IA”',
    perRecipient: 'for that Customer the effective date is the thirtieth day after sending',
    effect:
      'the withdrawal takes effect on that date or, at the Customer’s request, on an earlier date',
    proof: 'for 5 years from the deletion of the Customer’s data (art. 6.4)',
    dpaProof: 'This does not affect the data for which the Processor is the controller',
  },
  bg: {
    h3: 'Освен при умисъл или груба небрежност, Доставчикът не отговаря за липсващи',
    h3keep: 'чл. 7.3 остава в сила',
    measured: 'и се измерва от Доставчика, който при поискване съобщава данните за месеца',
    thirdParty: 'не се отчитат прекъсванията, дължащи се на SdI и на услуги на трети лица',
    paid: 'неизползваната част от платената сума',
    cap: 'общия брой документи за ден за всички клиенти на услугата',
    manual: 'поръчката винаги може да се въведе ръчно',
    mark: '„Da bozza IA“',
    perRecipient: 'за него датата на влизане в сила е тридесетият ден след изпращането',
    effect: 'отказът има действие от тази дата или, по искане на Клиента, от по-ранна дата',
    proof: '5 години от изтриването на данните на Клиента (чл. 6.4)',
    dpaProof: 'Това не засяга данните, за които Обработващият е администратор',
  },
};

for (const l of LANGS) {
  test(`67/110 (${l}): поправките по правния преглед на 2026-12.6 са в условията и в Приложение A`, () => {
    const cond = doc(l, 'conditions');
    const dpa = text(doc(l, 'dpa'));
    const w = WORDS[l]!;
    const p71 = point(cond, '7.1');
    const p75 = point(cond, '7.5');
    const p76 = point(cond, '7.6');
    const p82 = point(cond, '8.2');
    const p92 = point(cond, '9.2');
    assert.ok(
      p76.includes(w.h3!) && p76.includes(w.h3keep!),
      `${l}: т. 7.6 — умисъл и груба небрежност`,
    );
    assert.ok(p71.includes(w.measured!), `${l}: т. 7.1(a) — кой мери и как се иска`);
    assert.ok(p71.includes(w.thirdParty!), `${l}: т. 7.1(a) — услугите на трети лица не се броят`);
    assert.ok(p71.includes(w.paid!), `${l}: т. 7.1 — частта е от платената сума`);
    assert.ok(p75.includes(w.cap!) && p75.includes(w.manual!), `${l}: т. 7.5 — общият таван`);
    assert.ok(p75.includes(w.mark!), `${l}: т. 7.5 — знакът „Da bozza IA“`);
    assert.ok(dpa.includes(w.mark!), `${l}: Приложение A — знакът „Da bozza IA“`);
    assert.ok(p82.includes(w.perRecipient!), `${l}: т. 8.2 — 30 дни за всеки получател`);
    assert.ok(p82.includes(w.effect!), `${l}: т. 8.2 — от кога има действие отказът`);
    assert.ok(p92.includes(w.proof!), `${l}: т. 9.2 — 5 години от изтриването`);
    assert.ok(dpa.includes(w.dpaProof!), `${l}: чл. 10.2 — доказателствата остават`);
  });
}

test('110: резюмето на 2026-12.6 казва новите обработвания без включване и т. 8.3', () => {
  const c = CONTRACT_CHANGES['2026-12.6']!;
  const it = c.it.join('\n');
  assert.doesNotMatch(it, /i dati trattati non cambiano/);
  assert.match(it, /Nuovi trattamenti nel servizio di base, senza attivazione/);
  assert.match(it, /la versione più recente pubblicata nel servizio/);
  assert.match(it, /senza attendere la data di efficacia di questo avviso/);
  assert.match(it, /entro 5 giorni lavorativi dall’avviso di Google/);
  assert.match(it, /non sono sub-responsabili del Fornitore/);
  assert.match(it, /Rimborsi e disponibilità \(artt\. 7\.1 e 8\.2/);
  for (const l of ['en', 'bg'] as const) {
    assert.equal(c[l].length, c.it.length, `${l}: същият брой точки`);
  }
  assert.doesNotMatch(c.en.join('\n'), /the data processed do not change/);
  assert.doesNotMatch(c.bg.join('\n'), /обработваните данни не се променят/);
});

test('110: издадената 2026-12.5 остава непроменена (поправките са само в неиздадената 2026-12.6)', () => {
  const old = ARCHIVED_CONTRACTS['2026-12.5']!;
  const t = text(old.conditions);
  assert.doesNotMatch(t, /dolo o colpa grave, il Fornitore non risponde di posizioni/);
  assert.doesNotMatch(t, /trentesimo giorno successivo all’invio/);
});
