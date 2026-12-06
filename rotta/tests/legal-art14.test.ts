import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Шаблонът по чл. 14 GDPR за лицата, които се появяват в поръчките на клиентите (референти, получатели,
 * подписващи): администраторът е клиентът, ние сме обработващ. Чернова за юриста, не правен съвет.
 */

const doc = readFileSync('legale/it/informativa-referenti-art14.md', 'utf8');

test('чл. 14: всичко, което член 14 иска, е в шаблона', () => {
  for (const part of [
    /^# Informativa per referenti e destinatari indicati negli ordini \(artt\. 13 e 14 GDPR\)/m,
    /## 1\. Titolare del trattamento/,
    /## 2\. Da dove vengono i dati/, // чл. 14, ал. 2, буква е)
    /## 3\. Quali dati/, // чл. 14, ал. 1, буква г)
    /## 4\. Perché e su quale base/, // ал. 1, буква в) и ал. 2, буква б)
    /## 5\. A chi/, // ал. 1, буква д)
    /## 6\. Per quanto tempo/, // ал. 2, буква а)
    /## 7\. I tuoi diritti/, // ал. 2, букви в) и г)
    /Garante per la protezione dei dati personali/,
    /entro un mese/, // ал. 3, буква а)
  ]) {
    assert.match(doc, part);
  }
});

test('чл. 14: ролите, функциите по избор и изключението за непропорционално усилие са казани честно', () => {
  assert.match(doc, /Carbon Stealth VCC/);
  assert.match(doc, /responsabile del trattamento/);
  assert.match(doc, /Google Cloud EMEA Limited/);
  assert.match(doc, /solo se il Titolare ha attivato la funzione «Commesse da documenti»/);
  assert.match(doc, /non è usata per decisioni automatizzate/);
  // M4: изключението по б. „a“ през възложителя; б. „b“ само за лицата без връзка.
  assert.match(doc, /art\. 14, par\. 5, lett\. a GDPR/);
  assert.match(
    doc,
    /L'eccezione della lett\. b\s+\(sforzo sproporzionato\) si valuta solo per le persone\s+che non contattiamo/,
  );
  // Трите срока по чл. 14(3), трансферите по чл. 14(1)(f), отделното право на възражение (чл. 21(4)).
  assert.match(
    doc,
    /al più tardi entro un mese[\s\S]*al più tardi al primo contatto[\s\S]*al più tardi alla prima comunicazione/,
  );
  assert.match(doc, /EU-US Data Privacy Framework \(art\. 45 GDPR\)/);
  assert.match(doc, /multi-regione UE/);
  assert.match(doc, /\*\*Diritto di opposizione\.\*\*/);
  assert.match(doc, /portabilità \(art\. 20\)/);
  assert.match(doc, /firma/);
  assert.match(doc, /Bozza — non costituisce consulenza legale; da rivedere con un avvocato\./);
  // Без лични данни на когото и да е: само места за попълване.
  assert.doesNotMatch(doc, /@(?!\w*\])[a-z0-9-]+\.[a-z]{2,}/i);
});
