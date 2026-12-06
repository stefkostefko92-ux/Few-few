import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A и условията за модула „Telematica del veicolo“ (SPEC инв. 109, 67, 102): целта, позициите от
 * уреда като категория (само в сесията, само номер, координати и час, изхвърлените не се пазят, същите правила),
 * доставчикът е на клиента и не е наш подизпълнител, само четене, основанието по чл. 4 L. 300/1970 е на
 * Администратора, мерките в чл. 12, износът, точката в условията и изтриването на данните за вход — на трите езика.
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
  session: string;
  reads: string;
  discarded: string;
  /** Правният Разбирач M3: отговорът носи повече, отколкото се ползва — казано е. */
  whole: string;
  same: string;
  notSub: string;
  never: string;
  basis: string;
  measure: string;
  exportable: string;
  cond: string;
  off: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    purpose:
      'lettura delle posizioni del camion dal dispositivo telematico del mezzo, tramite l’account del Titolare presso il suo fornitore di telematica, durante la sessione del viaggio aperta dall’autista, se il Titolare attiva la funzione «Telematica del veicolo»',
    category:
      'Autisti, tramite il dispositivo telematico del mezzo, se il Titolare attiva la funzione «Telematica del veicolo»:',
    session: 'solo mentre l’autista ha aperto la sessione del viaggio nell’app e non è in pausa',
    reads: 'solo il numero del dispositivo, le coordinate, l’ora e, per Webfleet,',
    discarded:
      'scarta tutto il resto, comprese le posizioni dei dispositivi senza una sessione aperta, senza salvarlo né scriverlo nei log',
    whole: 'la risposta del fornitore può comprendere tutti i dispositivi dell’account',
    same: 'come le posizioni del telefono',
    notSub: 'il fornitore di telematica non è sub-responsabile del Responsabile',
    never: 'non scrive nulla nel sistema del fornitore',
    basis:
      'la lettura richiede la clausola dell’accordo o l’autorizzazione dell’art. 4, comma 1, L. 300/1970',
    measure: 'Telematica del veicolo:',
    exportable: 'con la fonte (telefono o camion)',
    cond: 'Il contratto con il fornitore di telematica e i suoi costi spettano al Cliente',
    off: 'le credenziali del fornitore si cancellano subito',
  },
  en: {
    purpose:
      'reading the truck’s positions from the vehicle’s telematics device, through the Controller’s account with its telematics provider, during the trip session opened by the driver, if the Controller enables the “Telematica del veicolo” function',
    category:
      'Drivers, through the vehicle’s telematics device, if the Controller enables the “Telematica del veicolo” function:',
    session: 'only while the driver has opened the trip session in the app and is not on a break',
    reads: 'only the device number, the coordinates, the time and, for Webfleet,',
    discarded:
      'discards everything else, including the positions of devices without an open session, without saving it or writing it to the logs',
    whole: 'the provider’s response may include all devices in the account',
    same: 'like the positions from the phone',
    notSub: 'the telematics provider is not a sub-processor of the Processor',
    never: 'writes nothing in the provider’s system',
    basis:
      'the reading requires the clause of the agreement or the authorisation under art. 4(1) of Law 300/1970',
    measure: 'Vehicle telematics:',
    exportable: 'with their source (phone or truck)',
    cond: 'The contract with the telematics provider and its costs are the Customer’s',
    off: 'the provider credentials are deleted at once',
  },
  bg: {
    purpose:
      'четене на позициите на камиона от телематичния уред на превозното средство, чрез акаунта на Администратора при неговия доставчик на телематика, по време на сесията на курса, отворена от шофьора, ако Администраторът включи функцията „Telematica del veicolo“',
    category:
      'Шофьорите, чрез телематичния уред на превозното средство, ако Администраторът включи функцията „Telematica del veicolo“:',
    session: 'само докато шофьорът е отворил сесията на курса в приложението и не е в почивка',
    reads: 'само номера на уреда, координатите, часа и, при Webfleet,',
    discarded:
      'изхвърля всичко останало, включително позициите на уредите без отворена сесия, без да го записва или да го пише в дневниците',
    whole: 'отговорът на доставчика може да включва всички уреди в акаунта',
    same: 'както позициите от телефона',
    notSub: 'доставчикът на телематика не е подизпълнител на Обработващия',
    never: 'не записва нищо в системата на доставчика',
    basis:
      'четенето изисква клаузата от споразумението или разрешението по чл. 4, ал. 1 от Закон 300/1970',
    measure: 'Телематика на превозното средство:',
    exportable: 'с източника им (телефон или камион)',
    cond: 'Договорът с доставчика на телематика и разходите по него са на Клиента',
    off: 'данните за вход при доставчика се изтриват веднага',
  },
};

for (const l of LANGS) {
  test(`109/67 (${l}): Приложение A и условията покриват модула TELEMATICS`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(leads(dpa).includes(w.category), `${l}: позициите от уреда като категория в чл. 3`);
    assert.ok(all.includes(w.session), `${l}: само в отворена сесия, без почивка`);
    assert.ok(
      all.includes(w.reads),
      `${l}: от доставчика — само номер, координати, час (и качеството при Webfleet, L-3)`,
    );
    assert.ok(all.includes(w.discarded), `${l}: позициите без сесия не се пазят`);
    assert.ok(all.includes(w.whole), `${l}: отговорът може да носи всички уреди и други данни`);
    assert.ok(all.includes(w.same), `${l}: същите правила като позициите от телефона`);
    assert.ok(all.includes(w.notSub), `${l}: доставчикът не е наш подизпълнител (чл. 4)`);
    assert.ok(all.includes(w.never), `${l}: само четене`);
    assert.ok(all.includes(w.basis), `${l}: основанието по чл. 4, ал. 1 е на Администратора`);
    assert.ok(leads(dpa).includes(w.measure), `${l}: мерките в чл. 12`);
    assert.ok(cond.includes(w.exportable), `${l}: т. 6.5 — източникът в износа`);
    assert.ok(cond.includes(w.cond), `${l}: точката в условията — договорът с доставчика`);
    assert.ok(all.includes(w.off), `${l}: изключването трие данните за вход`);
  });
}

test('102: приетата 2026-12.5 остава без телематиката', () => {
  const none = /telematic|telemati|Webfleet|Geotab|телемати/i;
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.dpa), none);
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions), none);
});

/** Шаблоните за администратора (legale/it): как работи, основание, кой вижда, срок, DPIA. */
test('109: информацията към шофьорите и DPIA покриват „Telematica del veicolo“', () => {
  const info = readFileSync('legale/it/informativa-autisti-art13.md', 'utf8');
  const dpia = readFileSync('legale/it/dpia-geolocalizzazione-bozza.md', 'utf8');
  assert.match(info, /## 4-sexies\. Le posizioni dal dispositivo del camion/);
  assert.ok(
    info.split('\n').some((r) => r.startsWith('| Posizioni dal dispositivo del camion')),
    'ред в таблицата на основанията (чл. 13(1)(c))',
  );
  assert.match(info, /solo mentre hai aperto la sessione del viaggio nell'app e non sei in pausa/);
  assert.match(info, /Opzioni → Posizione e privacy/);
  assert.match(info, /fornitore di telematica \(\[Webfleet \/ Geotab\]\)/);
  assert.match(dpia, /Posizioni dal dispositivo del camion \(funzione «Telematica del veicolo»/);
  assert.match(dpia, /\| Lettura dal camion fuori dalla sessione \|/);
  // M3: и шаблоните казват, че отговорът може да носи всички уреди и (при Geotab) скорост и шофьор.
  assert.match(info, /La risposta del fornitore può comprendere tutti i dispositivi dell'account/);
  assert.match(dpia, /la risposta può comprendere tutti i dispositivi dell'account/);
});
