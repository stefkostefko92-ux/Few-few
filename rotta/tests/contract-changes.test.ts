import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { CONTRACT_CHANGES, NOTICE_LANGS } from '../src/contract/changes.js';
import { CONTRACT_VERSION, contractDocument, type Block } from '../src/contract/document.js';
import { contractNoticeMail, formatNoticeDate } from '../src/contract/notice-mail.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';
import { recipientEffectiveOn } from '../src/services/contract-notice.js';

/** Известието за нова версия на договора (условия т. 8.2; SPEC инв. 110). */

const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');

test('110: действащата версия има резюме на трите езика, с еднакъв брой точки и препратка към член', () => {
  const c = CONTRACT_CHANGES[CONTRACT_VERSION];
  assert.ok(c, `няма резюме за ${CONTRACT_VERSION} в src/contract/changes.ts`);
  const n = c.it.length;
  assert.ok(n > 0);
  for (const l of NOTICE_LANGS) {
    assert.equal(c[l].length, n, `${l}: броят на точките`);
    for (const item of c[l]) assert.match(item, /\d/, `${l}: всяка точка сочи член — ${item}`);
  }
  assert.ok(
    c.it.some((i) => i.includes('Google Cloud EMEA Limited')),
    'новият подизпълнител',
  );
  assert.ok(
    c.it.some((i) => i.includes('«Telematica del veicolo»')),
    'телематиката',
  );
});

test('110: т. 9.2 казва, че известията се пазят като доказателство; приетата 2026-12.5 — не', () => {
  const words = {
    it: 'avvisi di modifica del Contratto (versione, data di efficacia, indirizzo email e data dell’invio)',
    en: 'notices of changes to the Contract (version, effective date, email address and date sent)',
    bg: 'известия за промяна на Договора (версия, дата на влизане в сила, имейл адрес и дата на изпращане)',
  } as const;
  assert.ok(
    text(contractDocument({ kind: 'conditions', party: null, date: new Date() })).includes(
      words.it,
    ),
  );
  assert.ok(text(CONTRACT_TRANSLATIONS.en.conditions).includes(words.en));
  assert.ok(text(CONTRACT_TRANSLATIONS.bg.conditions).includes(words.bg));
  assert.ok(!text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions).includes('avvisi di modifica'));
});

const base = {
  name: 'Mario Rossi',
  companyName: 'Trasporti Rossi Srl',
  version: '2026-12.6',
  previousVersion: '2026-12.5',
  effectiveOn: '2027-01-15',
  publicUrl: 'https://rotta.carbonstealth.eu',
  changes: ['Prima modifica (art. 1).', 'Seconda modifica (art. 2).'],
};

test('110: писмото на италиански — дата, точки, нови и стари текстове, отказ с възстановяване, износ', () => {
  const m = contractNoticeMail({ ...base, lang: 'it' });
  assert.equal(
    m.subject,
    'Rotta: nuova versione 2026-12.6 delle condizioni e dell’accordo art. 28 — Trasporti Rossi Srl',
  );
  assert.match(m.text, /^Buongiorno Mario Rossi,/);
  assert.match(m.text, /la versione 2026-12\.6 è efficace dal 15 gennaio 2027 \(art\. 8\.2/);
  assert.match(m.text, /\n- Prima modifica \(art\. 1\)\.\n- Seconda modifica \(art\. 2\)\./);
  assert.match(
    m.text,
    /https:\/\/rotta\.carbonstealth\.eu\/legale\/condizioni-abbonamento-2026-12\.6\.pdf/,
  );
  assert.match(m.text, /https:\/\/rotta\.carbonstealth\.eu\/legale\/accordo-art28-2026-12\.6\.pdf/);
  assert.match(m.text, /versione precedente \(2026-12\.5\)/);
  assert.match(m.text, /accordo-art28-2026-12\.5\.pdf/);
  assert.match(m.text, /al primo pagamento successivo a questo avviso/);
  assert.match(m.text, /puoi recedere entro il 15 gennaio 2027 scrivendo a info@carbonstealth\.eu/);
  assert.match(m.text, /parte non goduta del Periodo pagato/);
  assert.match(m.text, /artt\. 7\.1, lett\. b, e 8\.2/);
  assert.match(m.text, /scaricare tutti i tuoi dati dal servizio \(art\. 6\.5\)/);
  // Данъчника: частта е от платената сума; Правния Разбирач L2: износът остава и след отказа (т. 6.4).
  assert.match(m.text, /la quota dell’importo pagato in proporzione ai giorni/);
  assert.match(m.text, /se lo chiedi, da una data anteriore/);
  assert.match(m.text, /dopo il recesso restano disponibili per i termini dell’art\. 6\.4/);
  assert.doesNotMatch(m.text, /binding|Обвързващ/);
});

test('110: en и bg казват, че обвързващ е италианският текст; без предишна версия няма стари линкове', () => {
  const en = contractNoticeMail({ ...base, lang: 'en', previousVersion: null });
  assert.match(en.text, /version 2026-12\.6 takes effect on 15 January 2027/);
  assert.match(en.text, /The Italian text of the terms and of Annex A is the binding one/);
  assert.match(en.text, /you may withdraw on or before 15 January 2027/);
  assert.match(en.text, /the share of the amount paid/);
  assert.match(en.text, /remain available for the periods of art\. 6\.4/);
  assert.doesNotMatch(en.text, /previous version/);
  assert.doesNotMatch(en.text, /2026-12\.5/);
  const bg = contractNoticeMail({ ...base, lang: 'bg' });
  assert.match(bg.subject, /^Rotta: нова версия 2026-12\.6/);
  assert.match(bg.text, /влиза в сила на 15 януари 2027 г\./);
  assert.match(bg.text, /Обвързващ е италианският текст/);
  assert.match(bg.text, /можете да се откажете от договора до 15 януари 2027 г\./);
  assert.match(bg.text, /частта от платената сума/);
  assert.match(bg.text, /остават достъпни в сроковете по чл\. 6\.4/);
});

test('110: датата е календарна (без часова зона) на трите езика', () => {
  assert.equal(formatNoticeDate('2027-03-01', 'it'), '1 marzo 2027');
  assert.equal(formatNoticeDate('2027-03-01', 'en'), '1 March 2027');
  assert.equal(formatNoticeDate('2027-03-01', 'bg'), '1 март 2027 г.');
});

test('110: датата за получателя — поне 30 дни от изпращането в Рим, иначе тази на известието', () => {
  // 23:30 UTC на 30.11 е вече 1.12 в Рим.
  const sent = new Date('2026-11-30T23:30:00Z');
  assert.equal(recipientEffectiveOn('2027-01-15', sent), '2027-01-15');
  assert.equal(recipientEffectiveOn('2026-12-20', sent), '2026-12-31');
  assert.equal(recipientEffectiveOn('2026-12-31', sent), '2026-12-31');
});
