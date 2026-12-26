import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';
import { renderPage } from '../src/landing/pages.js';
import { ERROR_LOG_DAYS } from '../src/contract/retention.js';

/**
 * Договорът 2026-12.4 и поверителността на трите езика (SPEC инв. 67, 88): решенията на собственика от 04.12.2026.
 * Преводът носи същата версия, затова тук се пазят самите клаузи, не само номерът на версията.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');
const clause = (blocks: Block[], lead: string): string => {
  const b = blocks.find((x) => 'lead' in x && x.lead === lead);
  assert.ok(b && 'text' in b, `точка ${lead}`);
  return b.text;
};
const docs = (l: Lang): { conditions: Block[]; dpa: Block[] } =>
  l === 'it'
    ? {
        conditions: contractDocument({ kind: 'conditions', party: null, date: new Date() }),
        dpa: contractDocument({ kind: 'dpa', party: null, date: new Date() }),
      }
    : CONTRACT_TRANSLATIONS[l];

const WORDS: Record<
  Lang,
  {
    legitimate: string;
    soleTrader: RegExp;
    legalDuty: string;
    oldBasis: string;
    courts: string;
    oldCourts: RegExp;
    errorLog: string;
    oldIp: string;
    servicePages: string;
    allUsers: string;
    portalIp: string;
    oldPortalIp: string;
    limitation: string;
    source: string;
  }
> = {
  it: {
    legitimate:
      'legittimo interesse del Fornitore a gestire il rapporto con il Cliente (art. 6, par. 1, lett. f GDPR)',
    soleTrader: /se il Cliente è un imprenditore individuale, [^;]*\(lett\. b\)/,
    legalDuty: 'obbligo di legge (lett. c)',
    oldBasis: 'lett. b) e c)',
    courts: 'giudici territorialmente competenti per la città di Sofia',
    oldCourts: /giudice di Sofia|foro esclusivo di Sofia|giudici della città di Sofia/,
    errorLog: 'registro degli errori del server annota solo gli errori critici',
    oldIp: '(al massimo 15 minuti), non registrato nei log',
    servicePages:
      'le pagine del servizio (area riservata, portale e collegamenti per i clienti) non sono indicizzate',
    allUsers: 'Tutti gli utenti del servizio (ufficio, autisti, portale):',
    portalIp: 'l’indirizzo IP non è salvato con l’accesso',
    oldPortalIp: '(senza indirizzo IP)',
    limitation: 'art. 110 ZZD',
    source: 'forniti dal Cliente',
  },
  en: {
    legitimate:
      'the Supplier’s legitimate interest in managing the relationship with the Customer (art. 6(1)(f) GDPR)',
    soleTrader: /where the Customer is a sole trader, [^;]*\(point \(b\)\)/,
    legalDuty: 'a legal obligation (point (c))',
    oldBasis: '6(1)(b) and (c)',
    courts: 'courts having territorial jurisdiction over the city of Sofia',
    oldCourts: /courts of Sofia|jurisdiction of Sofia\)|courts of the city of Sofia/,
    errorLog: 'server error log records only critical errors',
    oldIp: '(at most 15 minutes), not written to logs',
    servicePages: 'the service pages (private area, customer portal and links) are not indexed',
    allUsers: 'All users of the service (office, drivers, portal):',
    portalIp: 'the IP address is not stored with the access',
    oldPortalIp: '(without IP address)',
    limitation: 'art. 110 ZZD',
    source: 'provided by the Customer',
  },
  bg: {
    legitimate:
      'законният интерес на Доставчика да управлява отношенията с Клиента (чл. 6, пар. 1, буква е) GDPR)',
    soleTrader: /когато Клиентът е едноличен търговец, [^;]*\(буква б\)\)/,
    legalDuty: 'законово задължение (буква в))',
    oldBasis: 'букви б) и в)',
    courts: 'съдилищата с местна подсъдност за град София',
    oldCourts: /съда в София|съдилищата в град София/,
    errorLog: 'дневникът на грешките на сървъра записва само критичните грешки',
    oldIp: '(най-много 15 минути), не се записва в логовете',
    servicePages:
      'страниците на услугата (затворената част, порталът и връзките за клиентите) не се индексират',
    allUsers: 'Всички потребители на услугата (офис, шофьори, портал):',
    portalIp: 'IP адресът не се пази заедно с входа',
    oldPortalIp: '(без IP адрес)',
    limitation: 'чл. 110 ЗЗД',
    source: 'предоставени от Клиента',
  },
};

test('67: чл. 9.2 — законен интерес за лицата за контакт, договорът само за едноличен търговец, законът за фактурите', () => {
  for (const l of LANGS) {
    const w = WORDS[l];
    const c = clause(docs(l).conditions, '9.2');
    assert.ok(c.includes(w.legitimate), `${l}: законен интерес`);
    assert.match(c, w.soleTrader, `${l}: б) само за едноличен търговец`);
    assert.ok(c.includes(w.legalDuty), `${l}: законово задължение`);
    assert.ok(!c.includes(w.oldBasis), `${l}: старото „б) и в)“ за всички`);
    for (const r of ['Revolut Bank UAB', 'Sendinblue SAS — Brevo', 'Register S.p.A. — Register.it'])
      assert.ok(c.includes(r), `${l}: ${r}`);
    assert.ok(!c.includes('Register.it S.p.A.'), `${l}: старото име на Register`);
    assert.ok(c.includes(w.source), `${l}: източникът (чл. 14, пар. 2, б. е)`);
    // Два срока: фактурите — по ЗДДС; другите данни на лицата за контакт — договорът + общата давност.
    assert.ok(c.includes('121') && c.includes(w.limitation), `${l}: два срока`);
    assert.match(c, /\(art\. 21\)|\(чл\. 21\)/, `${l}: правото на възражение`);
  }
});

test('67: чл. 10.2 и чл. 11 от Приложение A — съдилищата в град София', () => {
  for (const l of LANGS) {
    const w = WORDS[l];
    const d = docs(l);
    assert.ok(clause(d.conditions, '10.2').includes(w.courts), `${l}: чл. 10.2`);
    assert.ok(text(d.dpa).includes(w.courts), `${l}: Приложение A, чл. 11`);
    assert.doesNotMatch(`${text(d.conditions)}\n${text(d.dpa)}`, w.oldCourts, l);
  }
});

test('67: Приложение A — IP само в паметта, дневникът на грешките е изключението; неиндексирани са страниците на услугата', () => {
  for (const l of LANGS) {
    const w = WORDS[l];
    const dpa = text(docs(l).dpa);
    assert.ok(dpa.includes(w.errorLog), `${l}: дневникът на грешките`);
    assert.ok(!dpa.includes(w.oldIp), `${l}: „IP не се записва в логовете“`);
    assert.ok(dpa.includes(w.servicePages), `${l}: само страниците на услугата`);
    // IP-то важи за всички потребители (офис, телефон, портал), не само за офиса.
    const all = docs(l).dpa.find((b) => 'lead' in b && b.lead === w.allUsers);
    assert.ok(
      all && 'text' in all && all.text.includes(w.errorLog),
      `${l}: ред за всички потребители`,
    );
    assert.ok(dpa.includes(w.portalIp) && !dpa.includes(w.oldPortalIp), `${l}: порталът`);
    // Пощата при Register е подизпълнител: през нея минават исканията на субектите (чл. 4, буква д).
    assert.ok(
      docs(l).dpa.some((b) => b.k === 'li' && b.lead?.startsWith('Register S.p.A. — Register.it')),
      `${l}: Register в чл. 6`,
    );
  }
});

const PRIVACY_WORDS: Record<Lang, { retention: string; dpo: string; contradiction: string }> = {
  it: {
    retention: 'li cancelliamo 12 mesi dopo il tuo ultimo contatto con noi',
    dpo: 'Non abbiamo designato un responsabile della protezione dei dati',
    contradiction: 'mai scritto su disco',
  },
  en: {
    retention: 'we delete them 12 months after your last contact with us',
    dpo: 'We have not appointed a data protection officer',
    contradiction: 'never written to disk',
  },
  bg: {
    retention: 'ги изтриваме 12 месеца след последния ти контакт с нас',
    dpo: 'Не сме определили длъжностно лице по защита на данните',
    contradiction: 'никога не се записва на диск',
  },
};

test('88: поверителността — срок за запитванията, без DPO, IP без противоречие с дневника на грешките', () => {
  for (const l of LANGS) {
    const page = renderPage('privacy', l, { origin: 'https://rotta.example', plans: [] });
    const w = PRIVACY_WORDS[l];
    assert.ok(page.includes(w.retention), `${l}: 12 месеца`);
    assert.ok(page.includes(w.dpo), `${l}: DPO`);
    assert.ok(page.includes('Register S.p.A. — Register.it'), `${l}: името на Register`);
    assert.ok(!page.includes('Register.it S.p.A.'), `${l}: старото име на Register`);
    assert.ok(!page.includes(w.contradiction), `${l}: „никога на диск“ срещу дневника на грешките`);
  }
});

/**
 * Срокът на дневника на грешките е числото, което ротацията изпълнява (deploy/logrotate.conf, retention-config.test.ts).
 * Запис за грешка при заявка носи и адреса ѝ — при връзките за клиентите с токена (nginx пише `request: "GET /t/…"`).
 */
const ERROR_LOG_WORDS: Record<
  Lang,
  { dpa: string; appLogs: string; privacy: string; old: string }
> = {
  it: {
    dpa: `può contenerne l’indirizzo IP e l’indirizzo della pagina richiesta (per i collegamenti dei clienti comprende il token), che si cancellano automaticamente entro ${ERROR_LOG_DAYS} giorni`,
    appLogs: 'Log dell’applicazione:',
    privacy: `può contenere l’indirizzo IP e l’indirizzo della pagina richiesta, che si cancellano automaticamente entro ${ERROR_LOG_DAYS} giorni`,
    old: 'rotazione periodica',
  },
  en: {
    dpa: `may contain its IP address and the address of the requested page (for customer links this includes the token), which are deleted automatically within ${ERROR_LOG_DAYS} days`,
    appLogs: 'Application logs:',
    privacy: `it may contain the IP address and the address of the requested page, which are deleted automatically within ${ERROR_LOG_DAYS} days`,
    old: 'periodic log rotation',
  },
  bg: {
    dpa: `може да съдържа IP адреса ѝ и адреса на поисканата страница (при връзките за клиентите — с токена), които се изтриват автоматично в рамките на ${ERROR_LOG_DAYS} дни`,
    appLogs: 'Логове на приложението:',
    privacy: `може да съдържа IP адреса и адреса на поисканата страница, които се изтриват автоматично в рамките на ${ERROR_LOG_DAYS} дни`,
    old: 'периодичната ротация',
  },
};

test('67, 88: дневникът на грешките — IP и адресът на заявката, изтриват се сами до ERROR_LOG_DAYS дни', () => {
  assert.equal(ERROR_LOG_DAYS, 15);
  for (const l of LANGS) {
    const w = ERROR_LOG_WORDS[l];
    const dpa = docs(l).dpa;
    const all = dpa.find((b) => 'lead' in b && b.lead === WORDS[l].allUsers);
    assert.ok(
      all && 'text' in all && all.text.includes(w.dpa),
      `${l}: Приложение A — IP, адресът, срокът`,
    );
    assert.ok(!text(dpa).includes(w.old), `${l}: Приложение A — „до ротацията“ без срок`);
    // „Никога токени“ важи за логовете на приложението; дневникът на грешките на nginx е описан горе.
    const logs = dpa.find((b) => 'lead' in b && b.lead === w.appLogs);
    assert.ok(logs, `${l}: мярката е за логовете на приложението`);
    const page = renderPage('privacy', l, { origin: 'https://rotta.example', plans: [] });
    assert.ok(
      page.includes(w.privacy),
      `${l}: поверителността — IP, адресът, срокът (подлогът са те)`,
    );
    assert.ok(!page.includes(w.old), `${l}: поверителността — „с ротацията“ без срок`);
  }
});

/** Решение на собственика (04.12.2026): промените в Приложение A минават по същия ред като условията. */
const CHANGES: Record<Lang, { annex: string; subprocessors: string }> = {
  it: {
    annex: 'Le modifiche a queste condizioni o all’Allegato A sono comunicate',
    subprocessors: 'Per i sub-responsabili vale l’art. 6.1 dell’Allegato A.',
  },
  en: {
    annex: 'Changes to these terms or to Annex A are notified',
    subprocessors: 'For sub-processors, art. 6.1 of Annex A applies.',
  },
  bg: {
    annex: 'Промените в тези условия или в Приложение A се съобщават',
    subprocessors: 'За подизпълнителите се прилага чл. 6.1 от Приложение A.',
  },
};

test('67: чл. 8.2 — редът за промени важи и за Приложение A; подизпълнителите — по чл. 6.1 от него', () => {
  for (const l of LANGS) {
    const c = clause(docs(l).conditions, '8.2');
    assert.ok(c.includes(CHANGES[l].annex), `${l}: Приложение A в чл. 8.2`);
    assert.ok(c.includes(CHANGES[l].subprocessors), `${l}: препратка към чл. 6.1`);
  }
});

const REFUND_B: Record<Lang, string> = {
  it: 'b) recesso del Cliente per modifica non accettata (art. 8.2) o per opposizione a un sub-responsabile (art. 6.1 dell’Allegato A)',
  en: 'b) withdrawal by the Customer because of a change it does not accept (art. 8.2) or an objection to a sub-processor (art. 6.1 of Annex A)',
  bg: 'б) отказ на Клиента поради неприета промяна (чл. 8.2) или възражение срещу подизпълнител (чл. 6.1 от Приложение A)',
};

test('67: чл. 7.1 б) — връщането на пари следва чл. 8.2 и чл. 6.1 от Приложение A', () => {
  for (const l of LANGS) assert.ok(clause(docs(l).conditions, '7.1').includes(REFUND_B[l]), l);
});
