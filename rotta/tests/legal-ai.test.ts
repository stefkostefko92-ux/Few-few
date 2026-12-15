import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';
import { PRIVACY } from '../src/landing/legal/privacy.js';

/**
 * Приложение A и условията за модула „Commesse da documenti“ (SPEC инв. 108, 67, 102) на трите езика: целта
 * (автоматизирано извличане), документът като отделна категория (не се пази, одитът е без съдържание, без
 * специални категории), новият подобработващ с ангажимента на Google за мулти-региона на ЕС (без „само в ЕС“),
 * без обучение и без логване по наш избор, метаданните при Google, известието и проверката на подизпълнителите
 * на Google, предаванията (DPF за САЩ, СКК за другите), мерките в чл. 12, помощта за DPIA и в условията —
 * черновата е предложение, проверява я човек (AI Act, изм. с Рег. 2026/1744), групата на Google в САЩ.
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
  ops: string;
  category: string;
  sentToSub: string;
  notKept: string;
  audit: string;
  noRegistry: string;
  noSpecial: string;
  staff: string;
  dpiaHelp: string;
  sub: string;
  region: string;
  noTraining: string;
  noCache: string;
  noLogging: string;
  metadata: string;
  subNotice: string;
  auditCert: string;
  auditAccess: string;
  modelRetention: string;
  subInstead: string;
  cloudActRef: string;
  transfers: string;
  measure: string;
  orgMeasures: string;
  dataNotInstructions: string;
  humanCheck: string;
  noDecision: string;
  noThirdParty: string;
  literacy: string;
  limits: string;
  cloudAct: string;
  privacy: string;
  privacyDpf: string;
  privacyOnlyOurs: string;
  privacyGoogleSubs: string;
  privacyBroad: string;
  overPromise: string;
}

const WORDS: Record<Lang, Words> = {
  it: {
    purpose:
      'bozza di commessa ricavata con un’estrazione automatizzata da un modello di intelligenza artificiale a partire da un ordine (PDF o testo di un’email) caricato da un utente dell’ufficio, che la controlla e la salva, se il Titolare attiva la funzione «Commesse da documenti»',
    ops: 'Conservazione, organizzazione, consultazione, estrazione, trasmissione',
    category:
      'Clienti del Titolare, mittenti, destinatari, loro referenti e altre persone indicate negli ordini, tramite i documenti degli ordini, se il Titolare attiva la funzione «Commesse da documenti»:',
    sentToSub: 'Il documento è inviato al sub-responsabile dell’art. 6, che restituisce la bozza',
    notKept:
      'restano solo nella memoria della richiesta: il servizio non li conserva, non li scrive nei log e non li include nell’esportazione',
    audit: 'il registro di audit annota solo chi e quando',
    noRegistry: 'Il modello non riceve l’anagrafica, i viaggi né gli autisti del Titolare',
    noSpecial:
      'Il Titolare non carica nella funzione categorie particolari di dati né dati relativi a condanne penali e reati',
    staff: 'richiede l’informazione dell’art. 4, comma 3, L. 300/1970',
    dpiaHelp:
      'la descrizione tecnica utile alla valutazione preliminare della necessità di una valutazione d’impatto',
    sub: 'Google Cloud EMEA Limited (Irlanda, UE) — Vertex AI:',
    region:
      'Per questa multi-regione Google si impegna a conservare ed elaborare i dati negli Stati membri dell’UE',
    noTraining:
      'Google non usa i dati per addestrare o perfezionare modelli senza istruzione del Responsabile, che non la dà',
    noCache:
      'non usa la memorizzazione dei prompt nella cache del modello, mantiene disattivata la cache dei dati del progetto',
    noLogging:
      'non attiva la registrazione di richieste e risposte né programmi che comportano la loro conservazione presso Google o la loro condivisione con Anthropic',
    metadata: 'Google conserva metadati operativi e di fatturazione',
    subNotice: 'entro 5 giorni lavorativi dall’avviso di Google',
    auditCert: 'certificazioni e i rapporti di audit indipendenti',
    auditAccess:
      'per gli altri chiede a Google l’accesso per il Titolare secondo i termini di Google Cloud',
    modelRetention:
      'usa solo modelli Claude per i quali Google non applica la conservazione per il controllo degli abusi',
    subInstead: 'in luogo del preavviso dell’art. 6.1',
    cloudActRef: '(artt. 3 e 6 dell’Allegato A)',
    transfers:
      'verso gli Stati Uniti si basano sull’adesione di Google LLC all’EU-US Data Privacy Framework (art. 45 GDPR) e, verso altri paesi terzi o se tale adesione venisse meno, sulle clausole contrattuali tipo della Commissione',
    measure: 'Commesse da documenti:',
    orgMeasures: 'almeno ogni tre mesi',
    dataNotInstructions: 'il documento è inviato al modello come dato e non come istruzione',
    humanCheck: 'non è salvata finché un utente non la controlla e la salva',
    noDecision: 'Il servizio non prende decisioni, non valuta persone',
    noThirdParty:
      'non trasmette documento né bozza a terzi, salvo il documento al sub-responsabile dell’art. 6 dell’Allegato A',
    literacy: 'art. 4 Reg. (UE) 2024/1689, come modificato dal Reg. (UE) 2026/1744',
    limits: 'limita le richieste per utente (10 ogni 10 minuti)',
    cloudAct: 'appartiene a un gruppo con sede negli Stati Uniti',
    privacy: 'Google Cloud EMEA Limited (Irlanda) — Vertex AI:',
    privacyDpf: 'Data Privacy Framework UE-USA (art. 45 GDPR) per gli Stati Uniti',
    privacyOnlyOurs: 'l’unico trasferimento fuori dallo Spazio economico europeo che decidiamo noi',
    privacyGoogleSubs: 'per i sub-responsabili di Google Cloud vale quanto indicato sopra',
    privacyBroad: 'che deriva dalla scelta di un nostro fornitore',
    overPromise: 'tratta i dati solo negli Stati membri',
  },
  en: {
    purpose:
      'a draft order derived by automated extraction by an artificial intelligence model from an order (PDF or the text of an email) uploaded by an office user, who checks and saves it, if the Controller enables the “Commesse da documenti” function',
    ops: 'Storage, organisation, consultation, extraction, transmission',
    category:
      'The Controller’s customers, senders, consignees, their contact persons and other persons named in the orders, through order documents, if the Controller enables the “Commesse da documenti” function:',
    sentToSub: 'The document is sent to the sub-processor in art. 6, which returns the draft',
    notKept:
      'stay only in the memory of the request: the service does not keep them, does not write them to logs and does not include them in the export',
    audit: 'the audit log records only who and when',
    noRegistry: 'The model does not receive the Controller’s customer list, trips or drivers',
    noSpecial:
      'The Controller does not upload to the function special categories of data or data relating to criminal convictions and offences',
    staff: 'requires the information under art. 4(3) of Law 300/1970',
    dpiaHelp:
      'the technical description useful for the preliminary assessment of whether an impact assessment is needed',
    sub: 'Google Cloud EMEA Limited (Ireland, EU) — Vertex AI:',
    region:
      'For this multi-region Google commits to storing and processing the data in EU Member States',
    noTraining:
      'Google does not use the data to train or fine-tune models without the Processor’s instruction, which it does not give',
    noCache: 'does not use prompt caching in the model, keeps the project data cache turned off',
    noLogging:
      'does not turn on request and response logging or programmes that involve keeping them at Google or sharing them with Anthropic',
    metadata: 'Google keeps operational and billing metadata',
    subNotice: 'within 5 working days of Google’s notice',
    auditCert: 'certifications and independent audit reports',
    auditAccess:
      'for the others asks Google for access for the Controller under Google Cloud’s terms',
    modelRetention:
      'uses only Claude models for which Google does not apply retention for abuse monitoring',
    subInstead: 'instead of the notice in art. 6.1',
    cloudActRef: '(arts. 3 and 6 of Annex A)',
    transfers:
      'to the United States are based on Google LLC’s participation in the EU-US Data Privacy Framework (art. 45 GDPR) and, to other third countries or if that participation ends, on the Commission’s standard contractual clauses',
    measure: 'Commesse da documenti (orders from documents):',
    orgMeasures: 'at least every three months',
    dataNotInstructions: 'the document is sent to the model as data, not as instructions',
    humanCheck: 'is not saved until a user checks and saves it',
    noDecision: 'The service does not take decisions, does not assess people',
    noThirdParty:
      'does not send document or draft to third parties, except the document to the sub-processor in art. 6 of Annex A',
    literacy: 'art. 4 of Regulation (EU) 2024/1689, as amended by Regulation (EU) 2026/1744',
    limits: 'limits requests per user (10 every 10 minutes)',
    cloudAct: 'belongs to a group headquartered in the United States',
    privacy: 'Google Cloud EMEA Limited (Ireland) — Vertex AI:',
    privacyDpf: 'EU-US Data Privacy Framework (art. 45 GDPR) for the United States',
    privacyOnlyOurs: 'the only transfer outside the European Economic Area that we decide',
    privacyGoogleSubs: 'for the Google Cloud sub-processors, what is stated above applies',
    privacyBroad: 'that results from our choice of a supplier',
    overPromise: 'processes data only in EU Member States',
  },
  bg: {
    purpose:
      'чернова на поръчка, изведена чрез автоматизирано извличане от модел с изкуствен интелект по поръчка (PDF или текст на имейл), качена от потребител в офиса, който я проверява и записва, ако Администраторът включи функцията „Commesse da documenti“',
    ops: 'Съхранение, организиране, справка, извличане, предаване',
    category:
      'Клиентите на Администратора, изпращачите, получателите, техните лица за контакт и други лица, посочени в поръчките, чрез документите на поръчките, ако Администраторът включи функцията „Commesse da documenti“:',
    sentToSub: 'Документът се изпраща до подизпълнителя по чл. 6, който връща черновата',
    notKept:
      'остават само в паметта на заявката: услугата не ги пази, не ги записва в дневниците и не ги включва в износа',
    audit: 'одитният дневник записва само кой и кога',
    noRegistry: 'Моделът не получава регистъра, курсовете и шофьорите на Администратора',
    noSpecial:
      'Администраторът не качва във функцията специални категории данни, нито данни за присъди и нарушения',
    staff: 'изисква информирането по чл. 4, ал. 3 от Закон 300/1970',
    dpiaHelp:
      'техническото описание, полезно за предварителната преценка дали е нужна оценка на въздействието',
    sub: 'Google Cloud EMEA Limited (Ирландия, ЕС) — Vertex AI:',
    region:
      'За този мулти-регион Google се задължава да съхранява и обработва данните в държавите членки на ЕС',
    noTraining:
      'Google не използва данните за обучение или дообучаване на модели без указание на Обработващия, а той не дава такова',
    noCache:
      'не използва кеширането на заявките в модела, държи кеша на данните на проекта изключен',
    noLogging:
      'не включва записването на заявките и отговорите, нито програми, при които те се пазят при Google или се споделят с Anthropic',
    metadata: 'Google пази оперативни метаданни и метаданни за таксуването',
    subNotice: 'до 5 работни дни от известието на Google',
    auditCert: 'сертификатите и независимите одитни доклади',
    auditAccess:
      'за останалите иска от Google достъп за Администратора по условията на Google Cloud',
    modelRetention:
      'използва само модели Claude, за които Google не прилага съхранение за контрол на злоупотребите',
    subInstead: 'вместо предизвестието по чл. 6.1',
    cloudActRef: '(чл. 3 и 6 от Приложение A)',
    transfers:
      'към Съединените щати се основава на участието на Google LLC в Рамката за защита на данните между ЕС и САЩ (чл. 45 GDPR), а към други трети държави или ако това участие престане — на стандартните договорни клаузи на Комисията',
    measure: 'Commesse da documenti (поръчки от документи):',
    orgMeasures: 'поне веднъж на три месеца',
    dataNotInstructions: 'документът се изпраща към модела като данни, а не като указания',
    humanCheck: 'не се записва, докато потребител не я провери и запише',
    noDecision: 'Услугата не взема решения, не оценява хора',
    noThirdParty:
      'не предава документа и черновата на трети лица, освен документа на подизпълнителя по чл. 6 от Приложение A',
    literacy: 'чл. 4 от Регламент (ЕС) 2024/1689, изменен с Регламент (ЕС) 2026/1744',
    limits: 'ограничава заявките на потребител (10 на 10 минути)',
    cloudAct: 'е част от група със седалище в Съединените щати',
    privacy: 'Google Cloud EMEA Limited (Ирландия) — Vertex AI:',
    privacyDpf: 'Рамката за защита на данните между ЕС и САЩ (чл. 45 GDPR) за Съединените щати',
    privacyOnlyOurs:
      'единственото предаване извън Европейското икономическо пространство, за което решаваме ние',
    privacyGoogleSubs: 'за подизпълнителите на Google Cloud важи посоченото по-горе',
    privacyBroad: 'което произтича от избора ни на доставчик',
    overPromise: 'обработва данните само в държавите членки',
  },
};

for (const l of LANGS) {
  test(`108/67 (${l}): Приложение A и условията покриват модула AI_ORDERS`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    for (const k of [
      'purpose',
      'ops',
      'notKept',
      'audit',
      'noRegistry',
      'sentToSub',
      'noSpecial',
      'staff',
      'dpiaHelp',
      'region',
      'noTraining',
      'noCache',
      'noLogging',
      'metadata',
      'subNotice',
      'auditCert',
      'auditAccess',
      'modelRetention',
      'subInstead',
      'transfers',
      'orgMeasures',
      'dataNotInstructions',
    ] as const) {
      assert.ok(all.includes(w[k]), `${l}: Приложение A — ${k}`);
    }
    for (const k of ['category', 'sub', 'measure'] as const) {
      assert.ok(leads(dpa).includes(w[k]), `${l}: Приложение A, водещ текст — ${k}`);
    }
    for (const k of [
      'humanCheck',
      'noDecision',
      'noThirdParty',
      'literacy',
      'limits',
      'cloudAct',
      'cloudActRef',
    ] as const) {
      assert.ok(cond.includes(w[k]), `${l}: условията — ${k}`);
    }
    // Мулти-регионът не обещава, че никой извън ЕС няма достъп: подизпълнителите на Google са в чл. 7.
    assert.ok(!all.includes(w.overPromise), `${l}: без „само в ЕС“`);
  });

  test(`108 (${l}): поверителността назовава подобработващия и основанието за САЩ`, () => {
    const page = JSON.stringify(PRIVACY[l]);
    const w = WORDS[l];
    assert.ok(page.includes(w.privacy), `${l}: Vertex AI в „A chi arrivano i dati?“`);
    assert.ok(page.includes(w.privacyDpf), `${l}: DPF за САЩ`);
    assert.ok(
      page.includes(w.privacyOnlyOurs),
      `${l}: Firebase — единственото предаване, за което решаваме ние`,
    );
    assert.ok(
      page.includes(w.privacyGoogleSubs),
      `${l}: подизпълнителите на Google — по реда горе (SCC/DPF)`,
    );
    // „Изборът на доставчик“ обхващаше и Brevo, Register.it, OpenCage и netcup, чиито подизпълнители не са проверени.
    assert.ok(!page.includes(w.privacyBroad), `${l}: без твърдение за всички доставчици`);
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
