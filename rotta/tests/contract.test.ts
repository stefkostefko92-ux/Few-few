import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTRACT_VERSION, contractDocument, ContractParty } from '../src/contract/document.js';
import { contractMarkdown } from '../src/contract/markdown.js';
import { contractPdf } from '../src/contract/pdf.js';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { SUPPLIER } from '../src/contract/supplier.js';
import { SAMPLING_SECONDS } from '../src/domain/tracking.js';
import { monthRange } from '../src/domain/month.js';
import { purgeAtOf } from '../src/payroll/data.js';

/** Готовият договор от мастър панела (SPEC инв. 67): нашите данни са вътре, клиентът попълва своите. */

const party = ContractParty.parse({
  ragioneSociale: 'Autotrasporti Bianchi S.r.l.',
  sedeLegale: 'Via Emilia 10, 40121 Bologna (BO)',
  partitaIva: 'it 0123.4567-890',
  rappresentante: 'Lucia Bianchi',
  qualifica: 'amministratrice unica',
  email: 'amministrazione@bianchi.invalid',
  pec: 'bianchi@pec.invalid',
});
const text = (blocks: ReturnType<typeof contractDocument>) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');

test('67: нашите данни са вписани; данните на клиента — от формата; нито една празна скоба', () => {
  assert.equal(party.partitaIva, 'IT01234567890');
  const doc = text(
    contractDocument({ kind: 'signed', party, date: new Date('2026-12-02T10:00:00Z') }),
  );
  for (const s of [SUPPLIER.eik, SUPPLIER.vat, SUPPLIER.email, 'Bobov Dol', 'Sofia'])
    assert.ok(doc.includes(s), s);
  for (const s of [
    'Autotrasporti Bianchi S.r.l.',
    'IT01234567890',
    'Lucia Bianchi',
    'bianchi@pec.invalid',
  ]) {
    assert.ok(doc.includes(s), s);
  }
  assert.ok(doc.includes(`versione ${CONTRACT_VERSION}`));
  assert.ok(doc.includes('Allegato A'), 'договорът по чл. 28 е приложение');
  assert.match(doc, /1341/, 'подписаният носи одобрението по чл. 1341–1342 c.c.');
  assert.doesNotMatch(doc, /[[\]{}]|___|da verificare|da definire/i, 'всичко е попълнено');
});

test('67: общият текст (за онлайн приемане) е без клиент и без подписи', () => {
  const doc = text(contractDocument({ kind: 'conditions', party: null, date: new Date() }));
  assert.match(doc, /accetta online/);
  assert.doesNotMatch(doc, /1341|Lucia/);
  assert.doesNotMatch(doc, /[[\]{}]|___/);
  const dpa = text(contractDocument({ kind: 'dpa', party: null, date: new Date() }));
  assert.match(dpa, /art\. 28/);
  assert.match(dpa, /netcup GmbH/);
});

test('67: ЕИК на българска фирма става ЕИК, не ДДС номер; грешен номер не минава', () => {
  const bg = ContractParty.parse({ ...party, partitaIva: '123456786' });
  const doc = text(contractDocument({ kind: 'signed', party: bg, date: new Date() }));
  assert.match(doc, /EIK 123456786/);
  assert.equal(ContractParty.safeParse({ ...party, partitaIva: 'CHE123' }).success, false);
  assert.equal(ContractParty.safeParse({ ...party, extra: 1 }).success, false);
});

test('67: PDF — истински, с кирилицата и италианския', async () => {
  const pdf = await contractPdf(contractDocument({ kind: 'signed', party, date: new Date() }));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 5_000);
});

test('67: копието за юриста в legale/it е същият текст (генерира се: npm run legal:md)', () => {
  for (const [file, kind] of [
    ['legale/it/condizioni-abbonamento.md', 'conditions'],
    ['legale/it/accordo-art28.md', 'dpa'],
  ] as const) {
    const onDisk = readFileSync(file, 'utf8');
    assert.equal(
      onDisk,
      contractMarkdown(contractDocument({ kind, party: null, date: new Date() })),
      file,
    );
  }
});

test('67, 12: Allegato A описва честотата, която сървърът приема — един източник с API-то и CHECK-а', () => {
  assert.deepEqual(
    SAMPLING_SECONDS,
    { min: 120, max: 900 },
    'миграцията closure_sampling: 120–900',
  );
  const dpa = text(contractDocument({ kind: 'dpa', party: null, date: new Date() }));
  assert.ok(
    dpa.includes(`frequenza ${SAMPLING_SECONDS.min}–${SAMPLING_SECONDS.max} secondi`),
    'обхватът в договора е обхватът в кода',
  );
  assert.match(dpa, /sotto 300 secondi solo con motivazione scritta/);
  assert.doesNotMatch(dpa, /frequenza 60–/);
});

test('67, 91: Presenze в договора — чл. 9 само с модула, без диагноза, консултантът е на Клиента, 5 години', () => {
  const dpa = text(contractDocument({ kind: 'dpa', party: null, date: new Date() }));
  assert.doesNotMatch(
    dpa,
    /Il servizio non richiede categorie particolari di dati \(art\. 9/,
    'старото изречение',
  );
  // Видът на отсъствието сам разкрива данни по чл. 9 (Garante, docweb 10161545) — не само болничният.
  assert.doesNotMatch(dpa, /un solo dato relativo alla salute/);
  assert.match(dpa, /già il tipo di assenza può rivelare dati relativi alla salute/);
  assert.match(dpa, /art\. 9, par\. 2, lett\. b GDPR\); mai diagnosi, motivi, familiari/);
  // Отсъствията и командировките още ги няма: само след отделно включване.
  assert.match(dpa, /assenze e le trasferte sono trattate solo da quando le relative funzioni/);
  assert.match(dpa, /segnalazioni indicative sui limiti dell’orario/);
  assert.match(dpa, /ore lavorate per altri datori, dichiarate dall’autista per settimana/);
  assert.match(dpa, /non si modificano e non si cancellano prima della scadenza/);
  // Краят на договора изтрива и тях (чл. 10); одитът пази само идентификаторите, до същото изтриване.
  assert.match(dpa, /salvo la cancellazione alla cessazione del Contratto \(art\. 10\)/);
  assert.match(dpa, /poi cancellati automaticamente; il registro di audit conserva gli estremi/);
  assert.match(dpa, /il registro di audit non copia il motivo né i valori/);
  assert.match(dpa, /accettando la versione dell’accordo in vigore al momento dell’attivazione/);
  assert.match(dpa, /e la registrazione dell’orario dei lavoratori mobili/);
  assert.match(
    dpa,
    /bozza di valutazione d’impatto sulla geolocalizzazione, sulle presenze, sulle assenze e sulle trasferte/,
  );
  // Не само здравето: синдикалният permesso може да разкрие членство (чл. 9, пар. 1).
  assert.match(dpa, /un permesso sindacale può rivelare l’appartenenza sindacale/);
  // Видът — отделен ключ, само ролите с право, всяко четене (и във файловете) — в одита по шофьор.
  assert.match(dpa, /cifrati AES-256-GCM con una chiave distinta da quella dei file/);
  assert.match(dpa, /vedono solo i giorni di assenza approvati, senza tipo, stato né origine/);
  assert.match(
    dpa,
    /ogni lettura del tipo nel servizio e nei file per le paghe è registrata per autista/,
  );
  // Пълният износ (Data Act) е само за титуляря и в одита е един ред „export.download“, не по шофьор.
  assert.match(
    dpa,
    /l’esportazione completa dei dati, riservata al titolare dell’account, è registrata come tale/,
  );
  // Командировките (инв. 93): само от спирките и смяната, никога от позициите; без данък.
  assert.match(
    dpa,
    /ricavate da città, CAP, paese e ora di chiusura delle fermate chiuse e dagli orari del turno, mai dalle posizioni, solo per i giorni successivi all’attivazione/,
  );
  assert.match(
    dpa,
    /senza calcolo fiscale né effetti automatici, e non sono usate a fini disciplinari/,
  );
  assert.match(
    dpa,
    /mai dalle posizioni, solo dal giorno dell’attivazione, senza calcolo fiscale né effetti automatici/,
  );
  // Срокът на отсъствие през няколко месеца тече от месеца на последния му ден.
  assert.match(dpa, /per le assenze, dalla fine del mese del loro ultimo giorno/);
  assert.match(dpa, /ai soggetti da lui incaricati, ad esempio il consulente del lavoro/);
  assert.match(dpa, /obbligatoria per titolare, amministratori, consulenti del lavoro/);
  assert.match(dpa, /le rettifiche, con il motivo, sono mostrate all’autista/);
  assert.match(dpa, /non sono sub-responsabili del Responsabile/);
  assert.match(dpa, /timbrature senza posizione/);
  assert.match(dpa, /non disponibile con il CCNL Logistica/);
  // Срокът в договора е срокът в кода: краят на месеца + 5 години.
  assert.match(dpa, /conservati fino a 5 anni dalla fine del mese/);
  assert.equal(purgeAtOf('2026-11').getTime(), monthRange('2031-11').to.getTime());
});

test('67: приетите по-стари версии са замразени такива, каквито са били приети', () => {
  assert.deepEqual(Object.keys(ARCHIVED_CONTRACTS).sort(), [
    '2026-12',
    '2026-12.2',
    '2026-12.3',
    '2026-12.4',
  ]);
  assert.equal(CONTRACT_VERSION, '2026-12.5');
  assert.ok(
    !(CONTRACT_VERSION in ARCHIVED_CONTRACTS),
    'текущата версия идва от кода, не от архива',
  );
  // Текстът не се „поправя“ със задна дата: всяка приета версия казва това, което е казвала.
  const frozen: Record<string, RegExp[]> = {
    '2026-12': [/frequenza 60–900 secondi/],
    '2026-12.2': [/frequenza 60–900 secondi/],
    '2026-12.3': [/frequenza 120–900 secondi/, /fino alla rotazione periodica dei log/],
    '2026-12.4': [/entro 15 giorni/, /Il servizio non richiede categorie particolari di dati/],
  };
  for (const [version, docs] of Object.entries(ARCHIVED_CONTRACTS)) {
    assert.match(text(docs.conditions), new RegExp(`versione ${version.replace('.', '\\.')}\\b`));
    assert.match(text(docs.dpa), new RegExp(`versione ${version.replace('.', '\\.')}\\b`));
    const expected = frozen[version];
    assert.ok(expected, `${version}: какво казва замразеният текст`);
    for (const re of expected) assert.match(text(docs.dpa), re, version);
  }
});

test('67, 83: чл. 12 описва правилата на пътя — изключен по подразбиране, цел, реконструкцията не се пази', () => {
  const dpa = text(contractDocument({ kind: 'dpa', party: null, date: new Date() }));
  assert.match(dpa, /percorso spento per impostazione predefinita/);
  assert.match(dpa, /ogni lettura richiede un motivo/);
  assert.match(dpa, /non conservata, non esportata, non registrata nei log/);
  assert.match(dpa, /registrata con il motivo, ogni esportazione con data e autore/);
});
