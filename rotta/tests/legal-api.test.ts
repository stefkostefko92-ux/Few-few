import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVED_CONTRACTS } from '../src/contract/archive/index.js';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A и условията за модула „API e webhook“ (SPEC инв. 104–105, 67, 102): целта, предаваните данни
 * (без шофьор, но с връзка към него), получателите са на Администратора, предаването извън ЕИП, мерките в
 * чл. 12 и износът без тайните — на трите езика.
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

const WORDS: Record<
  Lang,
  {
    purpose: string;
    category: string;
    noDriver: string;
    pod: string;
    recipients: string;
    transfer: string;
    measure: string;
    hash: string;
    deliveries: string;
    exportable: string;
    excluded: string;
    scope: string;
    instruction: string;
    workers: string;
    deliveryLog: string;
    citation: string;
    holder: string;
    podScope: string;
  }
> = {
  it: {
    purpose:
      'trasmissione di viaggi, fermate, commesse e prove di consegna ai sistemi indicati dal Titolare',
    category:
      'Dati trasmessi ai sistemi indicati dal Titolare, se il Titolare attiva la funzione «API e webhook»:',
    noDriver: 'permettono però al Titolare di risalire all’autista',
    pod: 'nome e indirizzo del destinatario, esito, importi in contrassegno, note, colli, firma, foto e scansioni',
    recipients: 'non sono sub-responsabili del Responsabile (art. 6)',
    transfer: 'sistemi che si trovano fuori dal SEE',
    measure: 'API e webhook:',
    hash: 'del segreto della chiave si conserva solo l’hash SHA-256',
    deliveries: 'si cancellano dopo 30 giorni',
    exportable:
      'chiavi API (senza il segreto) e indirizzi dei webhook (senza il segreto di firma),',
    excluded: 'hash e segreti delle chiavi API, segreti di firma dei webhook',
    scope:
      'Una chiave o un indirizzo limitati a un cliente ricevono solo ciò che quel cliente vede nel suo portale',
    instruction: 'art. 28, par. 3, secondo comma',
    workers: 'art. 1-bis D.Lgs. 152/1997',
    deliveryLog:
      'invii dei webhook degli ultimi 30 giorni (evento, contenuto inviato, esito e tipo di errore)',
    citation: '(art. 25, par. 2, lett. f Reg. (UE) 2023/2854)',
    holder: 'Il «titolare dell’account» è l’utente che nel servizio ha il ruolo «Titolare»',
    podScope: 'anche se il destinatario è un altro cliente',
  },
  en: {
    purpose:
      'transmission of trips, stops, orders and proofs of delivery to the systems indicated by the Controller',
    category:
      'Data transmitted to the systems indicated by the Controller, if the Controller enables the “API e webhook” function:',
    noDriver: 'nevertheless allow the Controller to trace the driver',
    pod: 'name and address of the recipient, outcome, cash-on-delivery amounts, notes, parcels, signature, photos and scans',
    recipients: 'they are not sub-processors of the Processor (art. 6)',
    transfer: 'systems located outside the EEA',
    measure: 'API and webhooks:',
    hash: 'only the SHA-256 hash of the key secret is kept',
    deliveries: 'are deleted after 30 days',
    exportable: 'API keys (without the secret) and webhook addresses (without the signing secret),',
    excluded: 'API key hashes and secrets, webhook signing secrets',
    scope:
      'A key or an address limited to one customer receives only what that customer sees in its portal',
    instruction: 'art. 28(3), second subparagraph',
    workers: 'art. 1-bis of Legislative Decree 152/1997',
    deliveryLog:
      'webhook deliveries of the last 30 days (event, content sent, outcome and type of error)',
    citation: '(art. 25(2)(f) of Regulation (EU) 2023/2854)',
    holder: 'The “account holder” is the user who has the “Owner” role in the service',
    podScope: 'even when the recipient is another customer',
  },
  bg: {
    purpose:
      'предаване на курсове, спирки, поръчки и доказателства за доставка към системите, посочени от Администратора',
    category:
      'Данни, предавани към системите, посочени от Администратора, ако той включи функцията „API e webhook“:',
    noDriver: 'позволяват обаче на Администратора да стигне до шофьора',
    pod: 'име и адрес на получателя, резултат, суми с наложен платеж, бележки, пратки, подпис, снимки и сканирания',
    recipients: 'не са подизпълнители на Обработващия (чл. 6)',
    transfer: 'системи извън ЕИП',
    measure: 'API и уебхуци:',
    hash: 'от тайната на ключа се пази само хешът SHA-256',
    deliveries: 'се изтриват след 30 дни',
    exportable: 'API ключове (без тайната) и адреси на уебхуците (без тайната за подписа),',
    excluded: 'хешовете и тайните на API ключовете, тайните за подписа на уебхуците',
    scope:
      'Ключ или адрес, ограничени до един клиент, получават само това, което този клиент вижда в портала си',
    instruction: 'чл. 28, пар. 3, втора алинея',
    workers: 'чл. 1-bis от Законодателен декрет 152/1997',
    deliveryLog:
      'изпращанията на уебхуците за последните 30 дни (събитие, изпратено съдържание, резултат и вид на грешката)',
    citation: '(чл. 25, пар. 2, буква е) от Регламент (ЕС) 2023/2854)',
    holder: '„Титулярят на акаунта“ е потребителят, който в услугата има ролята „Собственик“',
    podScope: 'дори когато получателят е друг клиент',
  },
};

for (const l of LANGS) {
  test(`104–105/67 (${l}): Приложение A и условията покриват API и уебхуците`, () => {
    const dpa = doc(l, 'dpa');
    const all = text(dpa);
    const cond = text(doc(l, 'conditions'));
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(leads(dpa).includes(w.category), `${l}: предаваните данни като категория в чл. 3`);
    assert.ok(all.includes(w.noDriver), `${l}: без шофьор, но с непряка връзка към него`);
    assert.ok(all.includes(w.pod), `${l}: какво носи POD-ът`);
    assert.ok(all.includes(w.recipients), `${l}: получателите не са подизпълнители (чл. 4)`);
    assert.ok(all.includes(w.transfer), `${l}: предаването извън ЕИП (чл. 7)`);
    assert.ok(leads(dpa).includes(w.measure), `${l}: мерките в чл. 12`);
    assert.ok(all.includes(w.hash), `${l}: само хешът на тайната`);
    assert.ok(all.includes(w.deliveries), `${l}: доставките се трият след 30 дни`);
    assert.ok(cond.includes(w.exportable), `${l}: износът носи ключовете и адресите без тайните`);
    assert.ok(cond.includes(w.excluded), `${l}: тайните са изрично изключени от износа`);
    assert.ok(all.includes(w.scope), `${l}: ключ и уебхук за един клиент (B1)`);
    assert.ok(all.includes(w.instruction), `${l}: указание извън ЕИП, което нарушава GDPR (чл. 7)`);
    assert.ok(all.includes(w.workers), `${l}: шофьорите и свързаните системи (чл. 3)`);
    assert.ok(
      cond.includes(w.deliveryLog),
      `${l}: изпращанията за 30 дни са в износа (чл. 2, т. 38)`,
    );
    assert.ok(cond.includes(w.citation), `${l}: изключенията — по чл. 25, пар. 2, буква е)`);
    assert.doesNotMatch(
      cond,
      /(art\.|чл\.) 26/,
      `${l}: чл. 26 е задължението за информация, не изключение`,
    );
    assert.ok(cond.includes(w.holder), `${l}: „титулярят на акаунта“ е определен (т. 1.5)`);
    assert.ok(all.includes(w.podScope), `${l}: POD-ът на чужд получател в курс на клиента`);
  });
}

test('102: приетата 2026-12.5 остава без API и уебхуци', () => {
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.dpa), /API e webhook/);
  assert.doesNotMatch(text(ARCHIVED_CONTRACTS['2026-12.5']!.conditions), /chiavi API/);
});
