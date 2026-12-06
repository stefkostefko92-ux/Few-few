import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTRACT_CHANGES } from '../src/contract/changes.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { contractNoticeMail } from '../src/contract/notice-mail.js';
import { SUPPLIER } from '../src/contract/supplier.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Втората сверка на 2026-12.6 преди издаването (SPEC инв. 67, 110), на трите езика: т. 8.2 и писмото казват
 * какво от текущия Период не се променя (M-1); сроковете по т. 6.4 и чл. 10.2 на Приложение A текат и от датата на
 * отказа (M-2); при недостъпност се връща частта за засегнатия месец, по искане до 30 дни (M-3); чл. 6.1 на
 * Приложение A брои дните от действието на отказа (L-1); т. 9.2 — всички данни и хостингът (L-2); Webfleet —
 * показателят за качество само за изхвърляне (L-3); информациите по чл. 13 и 14 (L-4, L-5); bg терминът „чл.“ за
 * условията и „Provider SdI“ (L-6). Не е правен съвет.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const doc = (l: Lang, kind: 'dpa' | 'conditions'): Block[] =>
  l === 'it'
    ? contractDocument({ kind, party: null, date: new Date() })
    : CONTRACT_TRANSLATIONS[l][kind];
const point = (blocks: Block[], lead: string) => {
  const b = blocks.find((x) => 'lead' in x && x.lead === lead);
  assert.ok(b && 'text' in b, `т. ${lead}`);
  return b.text;
};
const all = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? b.text : b.lines.join(' '))).join('\n');

const WORDS: Record<Lang, Record<string, string>> = {
  it: {
    keep: 'Le modifiche non cambiano il prezzo, la durata né il numero massimo di autisti del Periodo in corso',
    oldKeep: 'non toccano il Periodo',
    from64: 'dalla data in cui ha effetto il recesso dell’art. 8.2 o dell’art. 6.1 dell’Allegato A',
    from102:
      'dalla data in cui ha effetto il recesso dell’art. 8.2 delle condizioni o dell’art. 6.1',
    month: 'la quota dell’importo pagato corrispondente al mese solare interessato',
    ask: 'entro 30 giorni dalla fine del mese',
    p61: 'in proporzione ai giorni dalla data in cui il recesso ha effetto',
    others:
      'gli altri dati, comprese le accettazioni e gli avvisi di modifica, per la durata del Contratto',
    host: 'netcup GmbH (hosting)',
    webfleet:
      'per Webfleet, l’indicatore di qualità della posizione, usato solo per scartare i dati non validi',
  },
  en: {
    keep: 'Changes do not alter the price, the duration or the maximum number of drivers of the current Period',
    oldKeep: 'do not affect the current Period',
    from64:
      'from the date on which a withdrawal under art. 8.2 or art. 6.1 of Annex A takes effect',
    from102:
      'from the date on which a withdrawal under art. 8.2 of the terms or art. 6.1 takes effect',
    month: 'the share of the amount paid corresponding to the calendar month concerned',
    ask: 'within 30 days of the end of the month',
    p61: 'pro rata by days from the date on which the withdrawal takes effect',
    others: 'other data, including acceptances and change notices, for the term of the Contract',
    host: 'netcup GmbH (hosting)',
    webfleet: 'for Webfleet, the position quality indicator, used only to discard invalid data',
  },
  bg: {
    keep: 'Промените не променят цената, срока и максималния брой шофьори на текущия Период',
    oldKeep: 'не засягат текущия Период',
    from64: 'от датата, от която има действие отказът по чл. 8.2 или по чл. 6.1 от Приложение A',
    from102: 'от датата, от която има действие отказът по чл. 8.2 от условията или по чл. 6.1',
    month: 'частта от платената сума, отговаряща на засегнатия календарен месец',
    ask: 'в срок от 30 дни от края на месеца',
    p61: 'пропорционално на дните от датата, от която отказът има действие',
    others: 'другите данни, включително приеманията и известията за промяна — за срока на Договора',
    host: 'netcup GmbH (хостинг)',
    webfleet:
      'при Webfleet, показателя за качество на позицията, използван само за изхвърляне на невалидните данни',
  },
};

for (const l of LANGS) {
  test(`67/110 (${l}): втората сверка на 2026-12.6 — Период, срокове, връщане, т. 9.2, Webfleet`, () => {
    const cond = doc(l, 'conditions');
    const dpa = doc(l, 'dpa');
    const w = WORDS[l]!;
    const p82 = point(cond, '8.2');
    assert.ok(p82.includes(w.keep!), `${l}: т. 8.2 — какво не се променя (M-1)`);
    assert.ok(!all(cond).includes(w.oldKeep!), `${l}: старото „не засягат Периода“ го няма`);
    assert.ok(
      point(cond, '6.4').includes(w.from64!),
      `${l}: т. 6.4 — и от действието на отказа (M-2)`,
    );
    assert.ok(
      point(dpa, '10.2').includes(w.from102!),
      `${l}: чл. 10.2 — и от действието на отказа`,
    );
    const p71 = point(cond, '7.1');
    assert.ok(p71.includes(w.month!) && p71.includes(w.ask!), `${l}: т. 7.1(a) — месецът (M-3)`);
    assert.ok(p71.includes(SUPPLIER.email), `${l}: т. 7.1(a) — къде се иска`);
    assert.ok(point(dpa, '6.1').includes(w.p61!), `${l}: чл. 6.1 — дните от действието (L-1)`);
    const p92 = point(cond, '9.2');
    assert.ok(p92.includes(w.others!) && p92.includes(w.host!), `${l}: т. 9.2 (L-2)`);
    assert.ok(all(dpa).includes(w.webfleet!), `${l}: чл. 3 — Webfleet (L-3)`);
  });
}

test('110: писмото по т. 8.2 казва какво от платения Период не се променя (M-1), bg — с „отказ“ и „чл.“ (L-6)', () => {
  const base = {
    name: 'Mario',
    companyName: 'Trasporti Alfa',
    version: '2026-12.6',
    previousVersion: '2026-12.5',
    effectiveOn: '2027-01-15',
    publicUrl: 'https://rotta.test',
    changes: [],
  };
  const it = contractNoticeMail({ ...base, lang: 'it' }).text;
  assert.match(it, /non cambiano il prezzo, la durata né il numero massimo di autisti del Periodo/);
  assert.doesNotMatch(it, /non toccano il Periodo/);
  const en = contractNoticeMail({ ...base, lang: 'en' }).text;
  assert.match(
    en,
    /do not alter the price, the duration or the maximum number of drivers of the Period/,
  );
  const bg = contractNoticeMail({ ...base, lang: 'bg' }).text;
  assert.match(
    bg,
    /не променят цената, срока и максималния брой шофьори на текущия вече платен Период/,
  );
  assert.match(bg, /можете да се откажете от договора до 15 януари 2027 г\./);
  assert.doesNotMatch(bg, /\bт\. \d/, 'bg: точките на условията са „чл.“ като в условията');
  assert.doesNotMatch(bg, /прекрат/);
});

test('110 (L-6): bg резюмето на 2026-12.6 пише точките на условията с „чл.“ и „Provider SdI“', () => {
  const bg = CONTRACT_CHANGES['2026-12.6']!.bg.join('\n');
  assert.doesNotMatch(bg, /\bт\. \d/);
  assert.doesNotMatch(bg, /доставчик\S* за SdI/i);
  assert.match(bg, /Provider SdI/);
});

test('67 (M-2, M-3): резюмето на 2026-12.6 казва връщането за месеца и сроковете по т. 6.4', () => {
  const c = CONTRACT_CHANGES['2026-12.6']!;
  assert.match(c.it.join('\n'), /mese solare interessato/);
  assert.match(c.it.join('\n'), /art\. 6\.4/);
  assert.match(c.en.join('\n'), /calendar month concerned/);
  assert.match(c.bg.join('\n'), /засегнатия календарен месец/);
});

test('L-4, L-5: информациите по чл. 13 и 14 — токенът за известията и преносимостта', () => {
  const art13 = readFileSync(
    new URL('../legale/it/informativa-autisti-art13.md', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(art13, /fase 2/);
  assert.match(art13, /token per le notifiche push, solo se attive \(punto 6\)/);
  const art14 = readFileSync(
    new URL('../legale/it/informativa-referenti-art14.md', import.meta.url),
    'utf8',
  );
  assert.match(
    art14,
    /Accesso, rettifica, cancellazione e limitazione \(artt\. 15–18 GDPR\); portabilità \(art\. 20\), solo se la base è il\s+contratto con te/,
  );
});
