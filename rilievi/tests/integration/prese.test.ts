// "Scheda presa impianto" against the real app (the owner, 20 December 2026): in "Documenti" next to the closing
// reports, from the scheda of the lift (its facts filled in) or without one; the draft is written by people over the
// version they opened; the technician and the owner/administrator sign with the finger on the final content; then it
// is sealed — read only, PDF/A and email only while the seal holds. Never a sheet or a scheda of another company.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { Prisma } from '@prisma/client';
import { businessDay } from '../../src/time.js';
import { improntaLeggibile } from '../../src/interventi/sigillo.js';
import { improntaPresa, sigilloPresaValido } from '../../src/prese/sigillo.js';
import { assertPdfA2b } from '../pdfa.js';
import { Browser, makeAzienda, outbox, prisma, signedIn, startApp, stopApp } from './harness.js';
import {
  create as creaIntervento,
  firma as firmaIntervento,
  firmeNuove,
  FORM as FORM_INTERVENTO,
  SEAL_KEY,
} from './interventi-helpers.js';

before(startApp);
after(stopApp);

let counter = 0;

async function makeScheda(aziendaId: string, extra: Record<string, unknown> = {}) {
  const matricola = `66${Date.now().toString().slice(-6)}${++counter}`;
  return prisma.scheda.create({
    data: {
      aziendaId,
      data: new Date('2026-10-12'),
      matricola,
      numeroImpianto: `8${counter}`,
      indirizzo: 'Via Solferino 3, 20121 Milano (MI)',
      marca: 'Kone',
      portataKg: 480,
      capienzaPersone: 6,
      fermate: 5,
      numeroFabbricazione: 'K-5521',
      soggettoVerifiche: 'Verifiche Nord Srl',
      tipoImpianto: ['GEARLESS'],
      searchText: `${matricola} via solferino 3 20121 milano mi`,
      ...extra,
    },
  });
}

const FORM = {
  data: '2026-12-20',
  cliente: 'Condominio Aurora',
  indirizzo: 'Via Solferino 3',
  matricola: 'MI 4455',
  amministratore: 'Studio Verdi',
  precedente: 'Ascensori Vecchi Srl',
  consegnaPrecedente: 'parziale',
  subentroComune: 'Comune di Milano — SUAP',
  'c-libretto-e': 'ok',
  'c-libretto-n': 'Copia digitale',
  'c-freno-e': 'anom',
  'c-freno-n': 'Rumore in apertura',
  'a-1-zona': 'Fossa',
  'a-1-anomalia': 'Acqua in fossa',
  'a-1-priorita': 'p2',
  statoImpianto: 'osservazioni',
  esito: 'documentiMancanti',
};

async function crea(browser: Browser, form: Record<string, string> = FORM, page = '/prese/nuova') {
  const reply = await browser.submit(page, '/prese', form);
  assert.equal(reply.status, 303, `create failed with ${reply.status}`);
  return reply.location.split('/').pop()!;
}

const baseOf = async (browser: Browser, id: string) =>
  /name="base" value="([^"]+)"/.exec((await browser.get(`/prese/${id}/modifica`)).body)?.[1] ?? '';

async function paginaFirma(browser: Browser, id: string) {
  const page = await browser.get(`/prese/${id}/firma`);
  assert.equal(page.status, 200, `signing page: ${page.status}`);
  return {
    body: page.body,
    base: /name="base" value="([^"]+)"/.exec(page.body)![1]!,
    impronta: /name="impronta" value="([0-9a-f]{64})"/.exec(page.body)![1]!,
  };
}

async function firma(browser: Browser, id: string, fields: Record<string, string> = firmeNuove()) {
  const vista = await paginaFirma(browser, id);
  return browser.submit(`/prese/${id}/firma`, `/prese/${id}/conferma`, {
    base: vista.base,
    impronta: vista.impronta,
    ...fields,
  });
}

/** The words of the PDF, on one line each run of spaces; null without poppler. */
function testoDel(pdf: Buffer): string | null {
  const out = spawnSync('pdftotext', ['-', '-'], { input: pdf });
  if (out.error !== undefined) return null;
  return out.stdout.toString('utf8').replace(/\s+/g, ' ');
}

describe('a scheda presa impianto from the scheda of the lift, or without one', () => {
  it('fills in the facts of the scheda and today, keeps the link and lists it on the scheda', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    assert.match(
      (await browser.get(`/schede/${scheda.id}`)).body,
      new RegExp(`href="/prese/nuova\\?scheda=${scheda.id}"`),
    );
    const form = (await browser.get(`/prese/nuova?scheda=${scheda.id}`)).body;
    assert.match(form, new RegExp(`name="scheda" value="${scheda.id}"`));
    assert.match(form, new RegExp(`id="f-data"[^>]*value="${businessDay()}"`));
    assert.match(form, /id="f-indirizzo"[^>]*value="Via Solferino 3, 20121 Milano \(MI\)"/);
    assert.match(form, new RegExp(`id="f-matricola"[^>]*value="${scheda.matricola}"`));
    assert.match(form, /id="f-numeroFabbrica"[^>]*value="K-5521"/);
    assert.match(form, /id="f-portata"[^>]*value="480"/);
    assert.match(form, /id="f-costruttore"[^>]*value="Kone"/);
    assert.match(form, /id="f-verificatoreTarga"[^>]*value="Verifiche Nord Srl"/);
    assert.match(form, /name="localeMacchine" value="mrl"[^>]* checked/);
    // Nothing is guessed: no outcome, no check, no anomaly.
    assert.doesNotMatch(form, /name="esito"[^>]* checked/);
    assert.doesNotMatch(form, /name="c-[a-zA-Z]+-e"[^>]* checked/);

    const id = await crea(
      browser,
      { ...FORM, scheda: scheda.id },
      `/prese/nuova?scheda=${scheda.id}`,
    );
    const row = await prisma.presaImpianto.findUniqueOrThrow({ where: { id } });
    assert.equal(row.schedaId, scheda.id);
    assert.equal(row.aziendaId, azienda.id);
    assert.equal(row.cliente, 'Condominio Aurora');
    assert.equal(row.esito, 'documentiMancanti');
    assert.deepEqual(row.anomalie, [{ zona: 'Fossa', anomalia: 'Acqua in fossa', priorita: 'p2' }]);
    assert.deepEqual((row.dati as Record<string, unknown>).freno, {
      e: 'anom',
      n: 'Rumore in apertura',
    });
    assert.equal(row.confermatoAt, null);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { targetId: id, action: 'PRESA_CREATE' },
    });
    assert.equal(audit.targetType, 'presa');
    assert.equal(audit.meta, null, 'nothing of the content in the log');

    assert.match(
      (await browser.get(`/schede/${scheda.id}`)).body,
      new RegExp(`href="/prese/${id}"`),
    );
    assert.match((await browser.get('/prese')).body, new RegExp(`href="/prese/${id}"`));
    const show = (await browser.get(`/prese/${id}`)).body;
    assert.match(show, new RegExp(`href="/schede/${scheda.id}"`));
    assert.match(show, /Scheda presa impianto/);
    assert.match(show, /Acqua in fossa/);
    assert.match(show, /Ascensori Vecchi Srl/);
    assert.match(show, /Comune di Milano — SUAP/);
  });

  it('finds the scheda from the form, and is written without one too', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const one = await browser.get(`/prese/nuova?cerca=${encodeURIComponent(scheda.matricola!)}`);
    assert.equal(one.status, 303);
    assert.equal(one.location, `/prese/nuova?scheda=${scheda.id}`);
    const form = (await browser.get('/prese/nuova')).body;
    assert.match(form, new RegExp(`id="f-data"[^>]*value="${businessDay()}"`));
    assert.match(form, /id="f-indirizzo"[^>]*value=""/);
    const id = await crea(browser, { ...FORM, indirizzo: 'Via Senza Scheda 1' });
    assert.equal((await prisma.presaImpianto.findUniqueOrThrow({ where: { id } })).schedaId, null);
    // Wrong input: 422 with what was written, nothing saved.
    const before = await prisma.presaImpianto.count({ where: { aziendaId: azienda.id } });
    const bad = await browser.submit('/prese/nuova', '/prese', {
      ...FORM,
      esito: 'riserve',
      'c-freno-e': 'forse',
      amministratore: 'Studio Rossi',
    });
    assert.equal(bad.status, 422);
    assert.match(bad.body, /Sintesi finale/);
    assert.match(bad.body, /id="f-amministratore"[^>]*value="Studio Rossi"/);
    assert.equal(await prisma.presaImpianto.count({ where: { aziendaId: azienda.id } }), before);
  });

  it('never takes a scheda of another company or in the trash, and never shows another company', async () => {
    const azienda = await makeAzienda();
    const altra = await makeAzienda();
    const estranea = await makeScheda(altra.id);
    const cestinata = await makeScheda(azienda.id, { deletedAt: new Date() });
    const { browser } = await signedIn('TECNICO', azienda.id);
    for (const id of [estranea.id, cestinata.id]) {
      const page = await browser.get(`/prese/nuova?scheda=${id}`);
      assert.equal(page.status, 303);
      assert.equal(page.location, '/prese/nuova');
      const forged = await browser.submit('/prese/nuova', '/prese', { ...FORM, scheda: id });
      assert.equal(forged.status, 422);
      assert.match(forged.body, /La scheda scelta non è più disponibile/);
    }
    const { browser: other } = await signedIn('TECNICO', altra.id);
    const sua = await crea(other);
    for (const path of [
      `/prese/${sua}`,
      `/prese/${sua}/modifica`,
      `/prese/${sua}/firma`,
      `/prese/${sua}/pdf`,
    ])
      assert.equal((await browser.get(path)).status, 404, path);
    assert.doesNotMatch((await browser.get('/prese')).body, new RegExp(sua));
  });

  it('lets the customer read but not write, and saves the draft only over the opened version', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const id = await crea(browser);
    const { browser: cliente } = await signedIn('CLIENTE', azienda.id);
    assert.equal((await cliente.get(`/prese/${id}`)).status, 200);
    assert.equal((await cliente.get('/prese/nuova')).status, 403);
    assert.equal((await cliente.get(`/prese/${id}/modifica`)).status, 403);

    const base = await baseOf(browser, id);
    const saved = await browser.submit(`/prese/${id}/modifica`, `/prese/${id}`, {
      ...FORM,
      edificio: 'Scala B',
      base,
    });
    assert.equal(saved.status, 303);
    const stale = await browser.submit(`/prese/${id}/modifica`, `/prese/${id}`, {
      ...FORM,
      edificio: 'Scala vecchia',
      base,
    });
    assert.equal(stale.status, 409);
    assert.match(stale.body, /modificata da qualcun altro/);
    assert.match(stale.body, /value="Scala vecchia"/, 'what was written stays in the form');
    assert.equal(
      (
        (await prisma.presaImpianto.findUniqueOrThrow({ where: { id } })).dati as Record<
          string,
          unknown
        >
      ).edificio,
      'Scala B',
    );
  });
});

describe('signing the scheda presa impianto', () => {
  it('asks the outcome of the takeover before signing', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const id = await crea(browser, { ...FORM, esito: '' });
    const page = await browser.get(`/prese/${id}/firma`);
    assert.equal(page.status, 303);
    assert.equal(page.location, `/prese/${id}/modifica`);
    await assert.rejects(
      prisma.$executeRaw`UPDATE "PresaImpianto" SET "esito" = 'ottima' WHERE "id" = ${id}`,
    );
  });

  it('signs exactly the content shown, seals it, then gives the PDF/A and sends it by email', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const id = await crea(browser);
    assert.equal((await browser.get(`/prese/${id}/pdf`)).status, 404, 'a draft has no PDF');
    await assert.rejects(
      prisma.presaImpianto.update({ where: { id }, data: { firmaClienteNome: 'Anna' } }),
      'a draft never holds a signature',
    );

    const vista = await paginaFirma(browser, id);
    const row = await prisma.presaImpianto.findUniqueOrThrow({ where: { id } });
    assert.equal(vista.impronta, improntaPresa(row));
    assert.match(vista.body, new RegExp(improntaLeggibile(vista.impronta)));
    assert.match(vista.body, /Tecnico rilevatore/);
    assert.match(vista.body, /Proprietario \/ amministratore/);
    assert.match(vista.body, /data-firma-canvas/);
    assert.match(vista.body, /Informativa/);

    const f = firmeNuove();
    const same = await browser.submit(`/prese/${id}/firma`, `/prese/${id}/conferma`, {
      base: vista.base,
      impronta: vista.impronta,
      ...f,
      firmaCliente: f.firmaTecnico!,
    });
    assert.equal(same.status, 422);

    const colleague = (await signedIn('OPERATORE', azienda.id)).browser;
    await colleague.submit(`/prese/${id}/modifica`, `/prese/${id}`, {
      ...FORM,
      cliente: 'Condominio Nuovo',
      base: await baseOf(colleague, id),
    });
    const stale = await browser.submit(`/prese/${id}/firma`, `/prese/${id}/conferma`, {
      base: vista.base,
      impronta: vista.impronta,
      ...f,
    });
    assert.equal(stale.status, 409);
    assert.match(stale.body, /Condominio Nuovo/);
    assert.match(stale.body, /name="firmaTecnico" value=""/);
    assert.equal(
      (await prisma.presaImpianto.findUniqueOrThrow({ where: { id } })).confermatoAt,
      null,
    );

    assert.equal((await firma(browser, id)).status, 303);
    const sealed = await prisma.presaImpianto.findUniqueOrThrow({ where: { id } });
    assert.ok(sealed.confermatoAt);
    assert.equal(sealed.cliente, 'Condominio Nuovo');
    assert.equal(sealed.impronta, improntaPresa(sealed));
    assert.equal(sigilloPresaValido(SEAL_KEY(), sealed), true);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { targetId: id, action: 'PRESA_CONFIRM' },
    });
    assert.deepEqual(audit.meta, { impronta: sealed.impronta });

    const show = await browser.get(`/prese/${id}`);
    assert.match(show.body, /Sigillo verificato/);
    assert.doesNotMatch(show.body, new RegExp(`href="/prese/${id}/modifica"`));
    assert.match(show.body, new RegExp(`href="/prese/${id}/pdf"`));
    const pdf = await browser.get(`/prese/${id}/pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    await assertPdfA2b(pdf.bytes);
    const testo = testoDel(pdf.bytes);
    if (testo !== null) {
      assert.match(testo, /Scheda presa impianto/);
      assert.match(testo, /Condominio Nuovo/);
      assert.match(testo, /Responsabile tecnico dell.azienda/);
      assert.match(testo, /Referente \/ custode/);
      assert.match(testo, /non sostituisce verifiche periodiche, collaudi o certificazioni/);
      assert.match(testo, /Acqua in fossa/);
    }
    const { browser: cliente } = await signedIn('CLIENTE', azienda.id);
    assert.equal((await cliente.get(`/prese/${id}/pdf`)).status, 200);

    // By email: the PDF goes, the address is not kept.
    const sent = outbox.length;
    const mail = await browser.submit(`/prese/${id}`, `/prese/${id}/invia`, {
      email: 'amministratore@example.it',
    });
    assert.equal(mail.status, 303);
    assert.equal(outbox.length, sent + 1);
    const lettera = outbox.at(-1)!;
    assert.equal(lettera.to, 'amministratore@example.it');
    assert.match(
      lettera.attachments?.[0]?.filename ?? '',
      /^scheda-presa-impianto-\d{4}-\d{2}-\d{2}\.pdf$/,
    );
    assert.equal(lettera.attachments?.[0]?.contentType, 'application/pdf');
    // SMTP is off in the harness: the letter is "disabled" and PRESA_EMAIL is written only for a letter that went
    // out (as INTERVENTO_EMAIL and VERBALE_EMAIL). Whatever is in the register, the address is not.
    const registro = await prisma.auditLog.findMany({ where: { targetId: id } });
    assert.doesNotMatch(JSON.stringify(registro), /example\.it/);

    // The MASTER finds it by the code under the signatures.
    const { browser: master } = await signedIn('MASTER');
    const verifica = await master.submit('/master/verifica', '/master/verifica', {
      codice: sealed.impronta!,
    });
    assert.match(verifica.body, new RegExp(`href="/prese/${id}"`));

    // Signed: closed for every path.
    assert.equal((await browser.get(`/prese/${id}/firma`)).status, 303);
    const edit = await browser.submit('/prese/nuova', `/prese/${id}`, {
      ...FORM,
      base: sealed.updatedAt.toISOString(),
    });
    assert.equal(edit.status, 303);
    assert.equal(
      (await prisma.presaImpianto.findUniqueOrThrow({ where: { id } })).sigillo,
      sealed.sigillo,
    );
  });

  it('blocks the PDF and the email of a sheet changed after the signature, in the database', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    for (const tamper of [
      Prisma.sql`"cliente" = 'Falso'`,
      Prisma.sql`"esito" = 'sospesa'`,
      Prisma.sql`"dati" = '{}'::jsonb`,
      Prisma.sql`"anomalie" = '[]'::jsonb`,
      Prisma.sql`"firmaClienteNome" = 'Altra Persona'`,
    ]) {
      const id = await crea(browser);
      assert.equal((await firma(browser, id)).status, 303);
      await prisma.$executeRaw`UPDATE "PresaImpianto" SET ${tamper} WHERE "id" = ${id}`;
      const page = await browser.get(`/prese/${id}`);
      assert.match(page.body, /Il sigillo non corrisponde al contenuto firmato/);
      assert.doesNotMatch(page.body, new RegExp(`href="/prese/${id}/pdf"`));
      assert.equal((await browser.get(`/prese/${id}/pdf`)).status, 303);
      const sent = outbox.length;
      // The page of a broken seal has no email form: the token comes from another page (a forged request).
      await browser.submit('/prese/nuova', `/prese/${id}/invia`, { email: 'a@example.it' });
      assert.equal(outbox.length, sent, 'nothing goes out');
    }
  });

  it('refuses strokes already on another document, and its strokes on other documents', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const intervento = await creaIntervento(browser, FORM_INTERVENTO);
    const suIntervento = firmeNuove();
    assert.equal((await firmaIntervento(browser, intervento, suIntervento)).status, 303);
    const id = await crea(browser);
    const replay = await firma(browser, id, {
      ...firmeNuove(),
      firmaCliente: suIntervento.firmaCliente!,
    });
    assert.equal(replay.status, 422);
    assert.match(replay.body, /Questa firma è già presente su un altro documento/);
    const mie = firmeNuove();
    assert.equal((await firma(browser, id, mie)).status, 303);
    const altro = await creaIntervento(browser, FORM_INTERVENTO);
    const back = await firmaIntervento(browser, altro, {
      ...firmeNuove(),
      firmaTecnico: mie.firmaCliente!,
    });
    assert.equal(back.status, 422);
  });
});
