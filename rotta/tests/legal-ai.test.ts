import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';
import { PRIVACY } from '../src/landing/legal/privacy.js';

/**
 * Приложение A и условията за модула „Commesse da documenti“ (SPEC инв. 108, 67, 102) на трите езика: целта,
 * документът като отделна категория (не се пази, одитът е без съдържание), новият подобработващ с мулти-региона
 * на ЕС, без обучение и без логване по наш избор, предаванията към подобработващите на Google, мерките в чл. 12 и
 * в условията — черновата е предложение, проверява я човек (AI Act).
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
  notKept: string;
  audit: string;
  noRegistry: string;
  sub: string;
  region: string;
  noTraining: string;
  noCache: string;
  noLogging: string;
  transfers: string;
  measure: string;
  dataNotInstructions: string;
  humanCheck: string;
  noDecision: string;
  literacy: string;
  privacy: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    purpose:
      'bozza di commessa proposta da un modello di intelligenza artificiale a partire da un ordine (PDF o testo di un’email) caricato da un utente dell’ufficio, che la controlla e la salva, se il Titolare attiva la funzione «Commesse da documenti»',
    category:
      'Clienti del Titolare, mittenti, destinatari e loro referenti, tramite i documenti degli ordini, se il Titolare attiva la funzione «Commesse da documenti»:',
    notKept:
      'restano solo nella memoria della richiesta: il servizio non li conserva, non li scrive nei log e non li include nell’esportazione',
    audit: 'il registro di audit annota solo chi e quando',
    noRegistry: 'Il modello non riceve l’anagrafica, i viaggi né gli autisti del Titolare',
    sub: 'Google Cloud EMEA Limited (Irlanda, UE) — Vertex AI:',
    region: 'nella multi-regione UE («eu»), che tratta i dati solo negli Stati membri dell’UE',
    noTraining: 'Google non usa i dati per addestrare i modelli',
    noCache: 'Il Responsabile disattiva la memorizzazione temporanea (cache) dei dati',
    noLogging:
      'non attiva programmi o registrazioni che comportano la conservazione di richieste e risposte presso Google o la loro condivisione con Anthropic',
    transfers:
      'gli eventuali trasferimenti verso di loro si basano sulle clausole contrattuali tipo della Commissione',
    measure: 'Commesse da documenti:',
    dataNotInstructions: 'il documento è inviato al modello come dato e non come istruzione',
    humanCheck: 'non è salvata finché un utente non la controlla e la salva',
    noDecision: 'Il servizio non prende decisioni, non valuta persone',
    literacy: 'art. 4 Reg. (UE) 2024/1689',
    privacy: 'Google Cloud EMEA Limited (Irlanda) — Vertex AI:',
  },
  en: {
    purpose:
      'a draft order proposed by an artificial intelligence model from an order (PDF or the text of an email) uploaded by an office user, who checks and saves it, if the Controller enables the “Commesse da documenti” function',
    category:
      'The Controller’s customers, senders, consignees and their contact persons, through order documents, if the Controller enables the “Commesse da documenti” function:',
    notKept:
      'stay only in the memory of the request: the service does not keep them, does not write them to logs and does not include them in the export',
    audit: 'the audit log records only who and when',
    noRegistry: 'The model does not receive the Controller’s customer list, trips or drivers',
    sub: 'Google Cloud EMEA Limited (Ireland, EU) — Vertex AI:',
    region: 'in the EU multi-region (“eu”), which processes data only in EU Member States',
    noTraining: 'Google does not use the data to train models',
    noCache: 'The Processor turns off the temporary storage (cache) of data',
    noLogging:
      'does not turn on programmes or logging that involve keeping requests and responses at Google or sharing them with Anthropic',
    transfers: 'any transfers to them are based on the Commission’s standard contractual clauses',
    measure: 'Orders from documents:',
    dataNotInstructions: 'the document is sent to the model as data, not as instructions',
    humanCheck: 'is not saved until a user checks and saves it',
    noDecision: 'The service does not take decisions, does not assess people',
    literacy: 'art. 4 of Regulation (EU) 2024/1689',
    privacy: 'Google Cloud EMEA Limited (Ireland) — Vertex AI:',
  },
  bg: {
    purpose:
      'чернова на поръчка, предложена от модел с изкуствен интелект по поръчка (PDF или текст на имейл), качена от потребител в офиса, който я проверява и записва, ако Администраторът включи функцията „Commesse da documenti“',
    category:
      'Клиентите на Администратора, изпращачите, получателите и техните лица за контакт, чрез документите на поръчките, ако Администраторът включи функцията „Commesse da documenti“:',
    notKept:
      'остават само в паметта на заявката: услугата не ги пази, не ги записва в дневниците и не ги включва в износа',
    audit: 'одитният дневник записва само кой и кога',
    noRegistry: 'Моделът не получава регистъра, курсовете и шофьорите на Администратора',
    sub: 'Google Cloud EMEA Limited (Ирландия, ЕС) — Vertex AI:',
    region: 'в мулти-региона на ЕС („eu“), който обработва данните само в държавите членки на ЕС',
    noTraining: 'Google не използва данните за обучение на модели',
    noCache: 'Обработващият изключва временното съхранение (кеша) на данните',
    noLogging:
      'не включва програми или записи, при които заявките и отговорите се пазят при Google или се споделят с Anthropic',
    transfers:
      'евентуалното предаване към тях се основава на стандартните договорни клаузи на Комисията',
    measure: 'Поръчки от документи:',
    dataNotInstructions: 'документът се изпраща към модела като данни, а не като указания',
    humanCheck: 'не се записва, докато потребител не я провери и запише',
    noDecision: 'Услугата не взема решения, не оценява хора',
    literacy: 'чл. 4 от Регламент (ЕС) 2024/1689',
    privacy: 'Google Cloud EMEA Limited (Ирландия) — Vertex AI:',
  },
};

for (const l of LANGS) {
  test(`108/67 (${l}): Приложение A и условията покриват модула AI_ORDERS`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(leads(dpa).includes(w.category), `${l}: документите като категория в чл. 3`);
    assert.ok(all.includes(w.notKept), `${l}: документът и черновата не се пазят`);
    assert.ok(all.includes(w.audit), `${l}: одитът — без съдържание`);
    assert.ok(all.includes(w.noRegistry), `${l}: моделът получава само документа`);
    assert.ok(leads(dpa).includes(w.sub), `${l}: подобработващият в чл. 6`);
    assert.ok(all.includes(w.region), `${l}: мулти-регионът на ЕС`);
    assert.ok(all.includes(w.noTraining), `${l}: без обучение`);
    assert.ok(all.includes(w.noCache), `${l}: кешът на проекта е изключен`);
    assert.ok(all.includes(w.noLogging), `${l}: без логване и споделяне по наш избор`);
    assert.ok(all.includes(w.transfers), `${l}: чл. 7 — подобработващите на Google и SCC`);
    assert.ok(leads(dpa).includes(w.measure), `${l}: мерките в чл. 12`);
    assert.ok(all.includes(w.dataNotInstructions), `${l}: документът е данни, не указания`);
    assert.ok(cond.includes(w.humanCheck), `${l}: условията — човек проверява и записва`);
    assert.ok(cond.includes(w.noDecision), `${l}: условията — без решения и оценка на хора`);
    assert.ok(cond.includes(w.literacy), `${l}: условията — AI грамотност (AI Act чл. 4)`);
  });

  test(`108 (${l}): поверителността назовава подобработващия`, () => {
    const page = JSON.stringify(PRIVACY[l]);
    assert.ok(page.includes(WORDS[l].privacy), `${l}: Vertex AI в „A chi arrivano i dati?“`);
  });
}

test('108: Приложение A не обещава, че Google не пази нищо', () => {
  const all = text(doc('it', 'dpa'));
  assert.doesNotMatch(all, /Google non conserva|conservazione zero|zero data retention/i);
  assert.match(all, /valgono i termini di Google Cloud/);
});

test('102: приетата 2026-12.5 остава без „Commesse da documenti“', () => {
  const none = /Commesse da documenti|Vertex|intelligenza artificiale/i;
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.dpa), none);
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions), none);
});
