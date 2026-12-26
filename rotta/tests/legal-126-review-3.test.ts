import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_CHANGES } from '../src/contract/changes.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { contractNoticeMail } from '../src/contract/notice-mail.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Третата сверка на 2026-12.6 преди издаването (SPEC инв. 67, 110), на трите езика: искането на данните за месеца
 * важи и като искане за възстановяване (N-1); сроковете по т. 6.4 и чл. 10.2 текат и от прекратяването на услугата
 * от Доставчика (N-2); при няколко платени Периода се връща цялата сума за незапочналите, а при недостъпност —
 * по цената на всеки Период, който покрива месеца (N-3); промените не пипат и вече платените Периоди (N-4);
 * резюмето казва и възражението срещу подизпълнител (N-5). Не е правен съвет.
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

interface Words {
  dataAsRefund: string;
  cease64: string;
  cease102: string;
  eachPeriod: string;
  notStarted: string;
  paidPeriods: string;
  p61: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    dataAsRefund:
      'La richiesta dei dati del mese, presentata nello stesso termine, vale anche come richiesta di rimborso.',
    cease64:
      'dalla data in cui ha effetto la cessazione del servizio da parte del Fornitore (art. 7.1, lett. c)',
    cease102:
      'dalla data in cui ha effetto la cessazione del servizio da parte del Fornitore (art. 7.1, lett. c delle condizioni)',
    eachPeriod: 'in proporzione ai giorni e al prezzo di ciascun Periodo che copre il mese',
    notStarted: 'e l’intero importo dei Periodi pagati e non ancora iniziati',
    paidPeriods: 'del Periodo in corso né dei Periodi già pagati',
    p61: 'dalla data in cui il recesso ha effetto (art. 7.1 delle condizioni)',
  },
  en: {
    dataAsRefund:
      'A request for the month’s data made within the same period also counts as a refund request.',
    cease64:
      'from the date on which the discontinuation of the service by the Supplier (art. 7.1(c)) takes effect',
    cease102:
      'from the date on which the discontinuation of the service by the Supplier (art. 7.1(c) of the terms) takes effect',
    eachPeriod: 'pro rata by days and by the price of each Period covering the month',
    notStarted: 'and the full amount of Periods paid but not yet started',
    paidPeriods: 'of the current Period or of Periods already paid',
    p61: 'from the date on which the withdrawal takes effect (art. 7.1 of the terms)',
  },
  bg: {
    dataAsRefund:
      'Искането на данните за месеца, направено в същия срок, се смята и за искане за възстановяване.',
    cease64:
      'от датата, от която има действие прекратяването на услугата от Доставчика (чл. 7.1, буква „в“)',
    cease102:
      'от датата, от която има действие прекратяването на услугата от Доставчика (чл. 7.1, буква „в“ от условията)',
    eachPeriod: 'пропорционално на дните и на цената на всеки Период, който покрива месеца',
    notStarted: 'и цялата сума за платените Периоди, които още не са започнали',
    paidPeriods: 'на текущия Период и на вече платените Периоди',
    p61: 'от датата, от която отказът има действие (чл. 7.1 от условията)',
  },
};

for (const l of LANGS) {
  test(`67/110 (${l}): третата сверка на 2026-12.6 — данните за месеца, прекратяването от Доставчика, Периодите`, () => {
    const cond = doc(l, 'conditions');
    const dpa = doc(l, 'dpa');
    const w = WORDS[l];
    const p71 = point(cond, '7.1');
    assert.ok(p71.includes(w.dataAsRefund), `${l}: т. 7.1(a) — искането на данните (N-1)`);
    assert.ok(p71.includes(w.eachPeriod), `${l}: т. 7.1(a) — няколко Периода в месеца (N-3)`);
    assert.ok(p71.includes(w.notStarted), `${l}: т. 7.1(б, в) — незапочналите Периоди (N-3)`);
    assert.ok(point(cond, '6.4').includes(w.cease64), `${l}: т. 6.4 — прекратяването (N-2)`);
    assert.ok(point(dpa, '10.2').includes(w.cease102), `${l}: чл. 10.2 — прекратяването (N-2)`);
    assert.ok(point(cond, '8.2').includes(w.paidPeriods), `${l}: т. 8.2 — платените Периоди (N-4)`);
    assert.ok(point(dpa, '6.1').includes(w.p61), `${l}: чл. 6.1 — връщането по т. 7.1 (N-3)`);
  });
}

test('110 (N-3, N-4): писмото по т. 8.2 казва платените Периоди и връщането за незапочналите', () => {
  const base = {
    name: 'Mario',
    companyName: 'Trasporti Alfa',
    version: '2026-12.6',
    previousVersion: '2026-12.5',
    effectiveOn: '2027-01-15',
    publicUrl: 'https://rotta.test',
    changes: [],
  };
  for (const l of LANGS) {
    const text = contractNoticeMail({ ...base, lang: l }).text;
    assert.ok(text.includes(WORDS[l].paidPeriods), `${l}: платените Периоди`);
    assert.ok(text.includes(WORDS[l].notStarted), `${l}: незапочналите Периоди`);
  }
});

test('67 (N-1, N-3, N-4, N-5): резюмето на 2026-12.6 казва всички моменти по т. 6.4 и Периодите', () => {
  const c = CONTRACT_CHANGES['2026-12.6']!;
  const it = c.it.join('\n');
  assert.match(it, /opposizione a un sub-responsabile/);
  assert.match(it, /cessazione del servizio da parte del Fornitore \(art\. 7\.1, lett\. c\)/);
  assert.match(it, /vale anche come richiesta di rimborso/);
  assert.match(it, /Periodi pagati e non ancora iniziati/);
  assert.match(it, /né dei Periodi già pagati/);
  const en = c.en.join('\n');
  assert.match(en, /objection to a sub-processor/);
  assert.match(en, /discontinuation of the service by the Supplier \(art\. 7\.1\(c\)\)/);
  assert.match(en, /also counts as a refund request/);
  assert.match(en, /Periods paid but not yet started/);
  assert.match(en, /or of Periods already paid/);
  const bg = c.bg.join('\n');
  assert.match(bg, /възражение срещу подизпълнител/);
  assert.match(bg, /прекратяването на услугата от Доставчика \(чл\. 7\.1, буква „в“\)/);
  assert.match(bg, /се смята и за искане за възстановяване/);
  assert.match(bg, /платените Периоди, които още не са започнали/);
  assert.match(bg, /и на вече платените Периоди/);
});
