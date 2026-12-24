import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A и условията за модула „Arrivi stimati“ (SPEC инв. 107, 67, 102): целта, данните като отделна
 * категория, кой какво вижда (клиентът — само закръгления час), срокът (с позицията, при приключена спирка, при
 * изключване), основанието по чл. 4 L. 300/1970 е на Администратора, мерките в чл. 12 и износът — на трите езика.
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
  customer: string;
  viewers: string;
  never: string;
  retention: string;
  basis: string;
  measure: string;
  recent: string;
  exportable: string;
  /** Закръгленият час го виждат и ролите без позиции (таблото, VIEWER). */
  board: string;
  /** Линкът показва и „закъснява“, изчислено от оценката. */
  late: string;
  /** Изтриването е от задачата на всеки час, не мигновено. */
  hour: string;
  /** Пристигането в зоната се гледа без причина и без одит — казано изрично. */
  noReason: string;
  /** Т. 8.3: изключването не трие, освен ако Приложение A предвижда друго. */
  offDeletes: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    purpose:
      'orario di arrivo stimato alle fermate e arrivo nei pressi di una fermata, ricavati dalle posizioni già accettate, se il Titolare attiva la funzione «Arrivi stimati»',
    category:
      'Autisti, tramite le posizioni accettate, se il Titolare attiva la funzione «Arrivi stimati»:',
    customer: 'ricevono solo l’orario arrotondato per eccesso al quarto d’ora',
    viewers:
      'l’arrivo nei pressi della fermata lo vedono solo i ruoli dell’ufficio che vedono le posizioni',
    never: 'non li usa per valutare gli autisti',
    retention: 'al più tardi alla scadenza della posizione da cui sono ricavati',
    basis:
      'richiedono la clausola dell’accordo o l’autorizzazione dell’art. 4, comma 1, L. 300/1970',
    measure: 'Arrivi stimati:',
    recent: 'il cliente la vede solo se calcolata negli ultimi 30 minuti',
    exportable: 'orari di arrivo stimati e arrivi nei pressi delle fermate ancora conservati,',
    board:
      'l’orario arrotondato lo vedono anche gli altri ruoli dell’ufficio che consultano i viaggi del giorno',
    late: 'e, nel collegamento, l’indicazione che la fermata è in ritardo se l’orario stimato supera la fine della finestra prevista',
    hour: 'Si cancellano, entro un’ora,',
    noReason:
      'la consultazione dell’arrivo nei pressi della fermata non richiede la scelta di un motivo e non è registrata nel registro di audit',
    offDeletes: 'salvo che l’Allegato A ne preveda la cancellazione',
  },
  en: {
    purpose:
      'estimated arrival time at stops and arrival near a stop, derived from positions already accepted, if the Controller enables the “Arrivi stimati” function',
    category:
      'Drivers, through the accepted positions, if the Controller enables the “Arrivi stimati” function:',
    customer: 'receive only the time rounded up to the quarter hour',
    viewers: 'only the office roles that see positions see the arrival near the stop',
    never: 'does not use them to assess drivers',
    retention: 'at the latest when the position they are derived from expires',
    basis:
      'require the clause of the agreement or the authorisation under art. 4(1) of Law 300/1970',
    measure: 'Estimated arrivals:',
    recent: 'the customer sees it only if calculated in the last 30 minutes',
    exportable: 'estimated arrival times and arrivals near stops still kept,',
    board: 'the other office roles that consult the day’s trips also see the rounded time',
    late: 'and, in the link, the indication that the stop is late if the estimated time is after the end of the expected window',
    hour: 'They are deleted, within one hour,',
    noReason:
      'viewing the arrival near the stop does not require choosing a reason and is not recorded in the audit log',
    offDeletes: 'unless Annex A provides for their deletion',
  },
  bg: {
    purpose:
      'очакван час на пристигане на спирките и пристигане близо до спирка, изведени от вече приетите позиции, ако Администраторът включи функцията „Arrivi stimati“',
    category:
      'Шофьорите, чрез приетите позиции, ако Администраторът включи функцията „Arrivi stimati“:',
    customer: 'получават само часа, закръглен нагоре до четвърт час',
    viewers: 'пристигането близо до спирката виждат само ролите в офиса, които виждат позициите',
    never: 'не ги използва за оценка на шофьорите',
    retention: 'най-късно с изтичането на срока на позицията, от която са изведени',
    basis: 'изискват клаузата от споразумението или разрешението по чл. 4, ал. 1 от Закон 300/1970',
    measure: 'Очаквани пристигания:',
    recent: 'клиентът я вижда само ако е изчислена през последните 30 минути',
    exportable:
      'очакваните часове на пристигане и пристиганията близо до спирките, които още се пазят,',
    board: 'закръгления час виждат и другите роли в офиса, които преглеждат курсовете за деня',
    late: 'а в линка — и указанието, че спирката закъснява, ако очакваният час е след края на предвидения прозорец',
    hour: 'Изтриват се до един час,',
    noReason:
      'прегледът на пристигането близо до спирката не изисква избор на причина и не се записва в одитния дневник',
    offDeletes: 'освен ако Приложение A не предвижда изтриването им',
  },
};

for (const l of LANGS) {
  test(`107/67 (${l}): Приложение A и условията покриват модула GPS_ETA`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(leads(dpa).includes(w.category), `${l}: изведеното като категория в чл. 3`);
    assert.ok(all.includes(w.customer), `${l}: клиентът — само закръгленият час`);
    assert.ok(all.includes(w.viewers), `${l}: пристигането — само ролите, които виждат позициите`);
    assert.ok(all.includes(w.never), `${l}: не е оценка на шофьора (инв. 96)`);
    assert.ok(all.includes(w.retention), `${l}: срокът е този на позицията`);
    assert.ok(all.includes(w.basis), `${l}: основанието по чл. 4, ал. 1 е на Администратора`);
    assert.ok(leads(dpa).includes(w.measure), `${l}: мерките в чл. 12`);
    assert.ok(all.includes(w.recent), `${l}: клиентът — само пресна оценка (30 мин)`);
    assert.ok(cond.includes(w.exportable), `${l}: т. 6.5 — в износа`);
    assert.ok(all.includes(w.board), `${l}: таблото — закръгленият час и за ролите без позиции`);
    assert.ok(all.includes(w.late), `${l}: линкът — и „закъснява“`);
    assert.ok(all.includes(w.hour), `${l}: изтриването — до един час`);
    assert.ok(all.includes(w.noReason), `${l}: пристигането в зоната — без причина и одит`);
    assert.ok(cond.includes(w.offDeletes), `${l}: т. 8.3 — изключването и Приложение A`);
  });
}

test('102: приетата 2026-12.5 остава без „Arrivi stimati“', () => {
  const none =
    /Arrivi stimati|arrivo stimat|arrivi stimat|arrivi nei pressi|nei pressi della fermata/i;
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.dpa), none);
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions), none);
});

/** Шаблоните за администратора (legale/it): основание, получатели, дисциплинарна употреба, как работи. */
test('107: информацията към шофьорите и DPIA покриват „Arrivi stimati“', async () => {
  const { readFileSync } = await import('node:fs');
  const info = readFileSync('legale/it/informativa-autisti-art13.md', 'utf8');
  const dpia = readFileSync('legale/it/dpia-geolocalizzazione-bozza.md', 'utf8');
  const basis = info.split('\n').find((r) => r.startsWith('| Arrivo stimato e arrivo vicino'));
  assert.ok(basis, 'ред в таблицата на основанията (чл. 13(1)(c))');
  assert.match(
    info,
    /compresa la conferma di lettura delle fermate, l'arrivo stimato e l'arrivo vicino alla fermata/,
  );
  assert.match(
    info,
    /- Finalità: informare l'ufficio e i clienti[^\n]*Non sono usati a fini disciplinari\./,
  );
  assert.doesNotMatch(info, /Uso a fini disciplinari: non previsto \/ alle condizioni/);
  assert.match(info, /- Come funziona: /, 'логиката (чл. 1-bis D.Lgs. 152/1997)');
  assert.match(info, /né in base all'arrivo stimato o all'arrivo vicino alla fermata/);
  assert.match(
    info,
    /\*\*Arrivo stimato \(punto 4-quinquies\):\*\* tutti i ruoli dell'ufficio che vedono i viaggi/,
  );
  assert.match(info, /[Ii]l portale clienti e i sistemi collegati con una chiave API/);
  assert.match(info, /l'indicazione «in ritardo»/);
  assert.match(info, /entro un'ora/);
  assert.match(dpia, /VIEWER compreso, vedono l'orario stimato arrotondato/);
  assert.match(dpia, /\| Arrivo in zona consultato senza motivo \|/);
  assert.match(
    dpia,
    /e i sistemi collegati con la funzione «API e webhook», che sceglie il Titolare/,
  );
});
