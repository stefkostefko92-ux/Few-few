// The intervention reports against the real app ("Rapporto di intervento", the owner, 30 November 2026): a
// number per company from 1, the rows of work, and once signed and confirmed nothing changes any more — only
// the PDF and the email. Signing itself and the seal: interventi-firma.test.ts. Also the side bar with its groups.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { improntaLeggibile } from '../../src/interventi/sigillo.js';
import { makeAzienda, outbox, prisma, signedIn, startApp, stopApp } from './harness.js';
import { create, firma, FORM } from './interventi-helpers.js';

before(startApp);
after(stopApp);

describe('the intervention reports', () => {
  it('number each company from 1, without gaps, whoever writes', async () => {
    const [a, b] = [await makeAzienda(), await makeAzienda()];
    const tecnicoA = await signedIn('TECNICO', a.id);
    const altroA = await signedIn('OPERATORE', a.id);
    const tecnicoB = await signedIn('TECNICO', b.id);
    const ids = await Promise.all([
      create(tecnicoA.browser, FORM),
      create(altroA.browser, FORM),
      create(tecnicoB.browser, FORM),
    ]);
    const rows = await prisma.intervento.findMany({ where: { id: { in: ids } } });
    const numeri = (aziendaId: string) =>
      rows
        .filter((r) => r.aziendaId === aziendaId)
        .map((r) => r.numero)
        .sort();
    assert.deepEqual(numeri(a.id), [1, 2]);
    assert.deepEqual(numeri(b.id), [1]);
    const row = rows.find((r) => r.id === ids[2])!;
    assert.deepEqual(row.lavori, [
      {
        parte: 'portePiano',
        azione: 'regolazione',
        descrizione: 'Serratura del piano 3',
        quantita: '',
      },
      {
        parte: 'bottoniere',
        azione: 'sostituzione',
        descrizione: 'Pulsante di piano',
        quantita: '1',
      },
    ]);
    assert.deepEqual(
      [row.oraArrivo, row.oraFine, row.motivo, row.trovato, row.esito, row.numeroImpianto],
      ['08:30', '10:15', 'guasto', 'fermo', 'servizio', '0042'],
    );
    assert.equal(String(row.oreTecnico), '1.5');
    const page = await tecnicoB.browser.get(`/interventi/${ids[2]}`);
    assert.match(page.body, /Rapporto di intervento <span class="intervento__num">n\. 1<\/span>/);
    assert.match(page.body, /Porte di piano e serrature/);
    assert.match(page.body, /Pulsante di piano/);
    assert.match(page.body, /Guasto segnalato/);
    const list = await tecnicoA.browser.get('/interventi');
    assert.match(list.body, />2<\/a>/);
    assert.match(list.body, /In servizio/, 'the outcome in the list');
    assert.doesNotMatch(list.body, new RegExp(ids[2]!), 'the other company is not listed');
  });

  it('keeps the rows written when the form comes back with an error, and saves only started rows', async () => {
    const { browser } = await signedIn('TECNICO');
    const csrf = await browser.csrf('/interventi/nuovo');
    const bad = await browser.post('/interventi', {
      _csrf: csrf,
      ...FORM,
      oraFine: '07:00',
      'l-2-descrizione': 'Senza parte',
      'l-5-parte': 'vano',
      'l-5-azione': 'pulizia',
    });
    assert.equal(bad.status, 422);
    assert.match(bad.body, /id="f-l-2-parte"[^>]*aria-invalid="true"/);
    assert.match(bad.body, /Lavoro 3 — Parte dell&#39;impianto/, 'the summary names the row');
    assert.match(bad.body, /id="f-oraFine"[^>]*aria-invalid="true"/);
    assert.match(bad.body, /value="Senza parte"/, 'the text written stays');
    // Rows 0, 1, 5 and three empty ones after the last.
    assert.match(bad.body, /id="f-l-8-parte"/);
    assert.doesNotMatch(bad.body, /id="f-l-9-parte"/);
    const ok = await browser.submit('/interventi/nuovo', '/interventi', {
      ...FORM,
      'l-5-parte': 'vano',
      'l-5-azione': 'pulizia',
    });
    assert.equal(ok.status, 303);
    const row = await prisma.intervento.findUniqueOrThrow({
      where: { id: ok.location.split('/').pop()! },
    });
    assert.deepEqual(
      (row.lavori as Array<{ parte: string }>).map((l) => l.parte),
      ['portePiano', 'bottoniere', 'vano'],
    );
    // The database refuses what the form never sends.
    await assert.rejects(
      prisma.$executeRaw`UPDATE "Intervento" SET "esito" = 'rotto' WHERE "id" = ${row.id}`,
    );
    await assert.rejects(
      prisma.$executeRaw`UPDATE "Intervento" SET "oraArrivo" = '25:00' WHERE "id" = ${row.id}`,
    );
    await assert.rejects(
      prisma.$executeRaw`UPDATE "Intervento" SET "lavori" = '{}'::jsonb WHERE "id" = ${row.id}`,
    );
  });

  it('after the confirmation: no change by any way — only the PDF and the email', async () => {
    const { browser } = await signedIn('TECNICO');
    const id = await create(browser, FORM);
    const draftPdf = await browser.get(`/interventi/${id}/pdf`);
    assert.equal(draftPdf.status, 404, 'a draft has no PDF');
    assert.equal((await firma(browser, id)).status, 303);
    const row = await prisma.intervento.findUniqueOrThrow({ where: { id } });
    assert.ok(row.confermatoAt);
    const file = `rapporto-intervento-${row.numero}-2026-10-30.pdf`;

    const page = await browser.get(`/interventi/${id}`);
    assert.match(page.body, /Rapporto firmato e confermato: non si può più modificare\./);
    assert.match(page.body, /Sigillo verificato: il contenuto è quello firmato\./);
    assert.match(page.body, new RegExp(improntaLeggibile(row.impronta!)));
    assert.doesNotMatch(page.body, new RegExp(`href="/interventi/${id}/modifica"`));
    assert.match(page.body, new RegExp(`href="/interventi/${id}/pdf"`));
    assert.match(page.body, /Firmato e confermato il \d{2}\/\d{2}\/\d{4}/);
    const edit = await browser.get(`/interventi/${id}/modifica`);
    assert.equal(edit.status, 303, 'the edit page sends back to the form');
    // A save sent anyway (an old tab) changes nothing.
    const csrf = await browser.csrf(`/interventi/${id}`);
    const forged = await browser.post(`/interventi/${id}`, {
      _csrf: csrf,
      ...FORM,
      citta: 'Altrove',
      base: row.updatedAt.toISOString(),
    });
    assert.equal(forged.status, 303);
    const after = await prisma.intervento.findUniqueOrThrow({ where: { id } });
    assert.equal(after.citta, 'Milano');
    assert.equal(after.updatedAt.getTime(), row.updatedAt.getTime());

    const pdf = await browser.get(`/interventi/${id}/pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.ok((pdf.headers.get('content-disposition') ?? '').includes(`filename="${file}"`));
    assert.equal((await PDFDocument.load(pdf.bytes)).getPageCount(), 1);

    const before = outbox.length;
    const bad = await browser.submit(`/interventi/${id}`, `/interventi/${id}/invia`, {
      email: 'non-un-indirizzo',
    });
    assert.equal(bad.status, 303);
    assert.equal(outbox.length, before, 'no email to a wrong address');
    const sent = await browser.submit(`/interventi/${id}`, `/interventi/${id}/invia`, {
      email: 'cliente@esempio.test',
    });
    assert.equal(sent.status, 303);
    const mail = outbox.at(-1)!;
    assert.equal(mail.to, 'cliente@esempio.test');
    assert.match(mail.subject, /^Rapporto di intervento n\. \d+ — /);
    assert.equal(mail.attachments?.[0]?.filename, file);
    assert.equal(mail.attachments?.[0]?.contentType, 'application/pdf');
    // Here the server has no SMTP: the page says so instead of "sent".
    assert.match(
      (await browser.get(`/interventi/${id}`)).body,
      /L&#39;invio delle email non è attivo su questo portale/,
    );

    const audit = await prisma.auditLog.findMany({
      where: { targetId: id },
      orderBy: { at: 'asc' },
    });
    assert.deepEqual(
      audit.map((a) => a.action),
      ['INTERVENTO_CREATE', 'INTERVENTO_CONFIRM'],
    );
  });

  it('keeps each company to itself; a customer reads but does not write or send', async () => {
    const { browser, user } = await signedIn('TECNICO');
    const id = await create(browser, FORM);
    assert.equal((await firma(browser, id)).status, 303);
    const stranger = (await signedIn('ADMIN', (await makeAzienda()).id)).browser;
    for (const path of [
      `/interventi/${id}`,
      `/interventi/${id}/pdf`,
      `/interventi/${id}/modifica`,
      `/interventi/${id}/firma`,
    ]) {
      assert.equal((await stranger.get(path)).status, 404, path);
    }
    const cliente = (await signedIn('CLIENTE', user.aziendaId!)).browser;
    const page = await cliente.get(`/interventi/${id}`);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.body, /\/invia"/);
    assert.equal((await cliente.get('/interventi/nuovo')).status, 403);
    assert.equal((await cliente.get(`/interventi/${id}/pdf`)).status, 200);
    const draft = await create(browser, FORM);
    assert.equal((await cliente.get(`/interventi/${draft}/firma`)).status, 403);
  });
});

describe('the side bar', () => {
  it('groups the pages: Impianti, Calcoli, Documenti, Amministrazione — by what each one may do', async () => {
    const admin = (await signedIn('ADMIN')).browser;
    const page = (await admin.get('/interventi/nuovo')).body;
    assert.match(page, /<body class="with-nav"[ >]/);
    assert.match(page, /aria-controls="sidenav" aria-expanded="false" data-nav-open>/);
    const groups = [...page.matchAll(/<p class="sidenav__group" id="nav-(\w+)">/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(groups, ['impianti', 'calcoli', 'documenti', 'amministrazione']);
    // A page of "Nuovo" is the current one there; "Interventi" in its group says only "we are here".
    assert.match(page, /<a href="\/interventi\/nuovo" aria-current="page">/);
    assert.match(page, /<a href="\/interventi" aria-current="true">/);
    assert.equal(
      page.match(/aria-current="page"/g)?.length,
      2,
      'the list of Nuovo and the phone bar',
    );
    const cliente = (await signedIn('CLIENTE')).browser;
    const own = (await cliente.get('/interventi')).body;
    assert.deepEqual(
      [...own.matchAll(/<p class="sidenav__group" id="nav-(\w+)">/g)].map((m) => m[1]),
      ['impianti', 'calcoli', 'documenti'],
    );
    assert.doesNotMatch(own, /href="\/interventi\/nuovo"/);
    assert.doesNotMatch(own, /href="\/schede\/nuova"/);
  });
});
