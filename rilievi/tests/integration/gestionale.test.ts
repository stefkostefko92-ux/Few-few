// The address of the gestionale in „Chiavi API“ and „Apri nel gestionale“ on the sheet (ERP Ascensori, stage 0).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { makeAzienda, prisma, signedIn, startApp, stopApp } from './harness.js';

before(startApp);
after(stopApp);

const SURVEY = {
  data: '2026-12-01',
  matricola: '0071234',
  numeroImpianto: '880034',
  indirizzo: 'Corso Francia 9, Torino',
  buonoLavoro: 'BL 2026/78',
  fermate: '4',
};

describe('the address of the gestionale', () => {
  it('is set by the company ADMIN only, checked, written in the log; empty removes it', async () => {
    const azienda = await makeAzienda();
    const { browser: tecnico } = await signedIn('TECNICO', azienda.id);
    const vietato = await tecnico.submit('/schede/nuova', '/impostazioni/api/gestionale', {
      azienda: azienda.id,
      url: 'https://erp.cliente.it',
    });
    assert.equal(vietato.status, 403);

    const { browser } = await signedIn('ADMIN', azienda.id);
    const pagina = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.equal(pagina.status, 200);
    assert.match(pagina.body, /Indirizzo del gestionale/);

    const sbagliato = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale', {
      azienda: azienda.id,
      url: 'http://erp.cliente.it',
    });
    assert.equal(sbagliato.status, 422);
    assert.match(sbagliato.body, /https:\/\//);
    let riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.equal(riga.urlGestionale, null, 'a wrong address saves nothing');

    const ok = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale', {
      azienda: azienda.id,
      url: 'https://erp.cliente.it/',
    });
    assert.equal(ok.status, 303);
    assert.equal(ok.location, `/impostazioni/api?azienda=${azienda.id}`);
    riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.equal(riga.urlGestionale, 'https://erp.cliente.it');

    const via = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale', {
      azienda: azienda.id,
      url: '',
    });
    assert.equal(via.status, 303);
    riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.equal(riga.urlGestionale, null);
    const log = await prisma.auditLog.findMany({
      where: { aziendaId: azienda.id, action: 'AZIENDA_GESTIONALE' },
      orderBy: { at: 'asc' },
    });
    assert.deepEqual(
      log.map((r) => r.meta),
      [{ host: 'erp.cliente.it' }, { host: null }],
    );
  });

  it('another company is not found', async () => {
    const mia = await makeAzienda();
    const altra = await makeAzienda();
    const { browser } = await signedIn('ADMIN', mia.id);
    const r = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale', {
      azienda: altra.id,
      url: 'https://erp.cliente.it',
    });
    assert.equal(r.status, 404);
    const riga = await prisma.azienda.findUniqueOrThrow({ where: { id: altra.id } });
    assert.equal(riga.urlGestionale, null);
  });

  it('the database refuses an address that is not https', async () => {
    const azienda = await makeAzienda();
    await assert.rejects(
      prisma.azienda.update({
        where: { id: azienda.id },
        data: { urlGestionale: 'http://erp.cliente.it' },
      }),
    );
  });
});

describe('„Apri nel gestionale“ on the sheet', () => {
  it('opens the impianto by matricola; no button without the address or the matricola', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const creata = await browser.submit('/schede/nuova', '/schede', SURVEY);
    assert.equal(creata.status, 303, `create failed with ${creata.status}`);
    const id = creata.location.split('/').pop()!;

    const senza = await browser.get(`/schede/${id}`);
    assert.equal(senza.status, 200);
    assert.doesNotMatch(senza.body, /Apri nel gestionale/);

    await prisma.azienda.update({
      where: { id: azienda.id },
      data: { urlGestionale: 'https://erp.cliente.it' },
    });
    const con = await browser.get(`/schede/${id}`);
    assert.match(
      con.body,
      /<a class="btn" href="https:\/\/erp\.cliente\.it\/impianti\/matricola\/0071234" target="_blank" rel="noopener noreferrer">/,
    );
    assert.match(con.body, /Apri nel gestionale/);

    await prisma.scheda.update({ where: { id }, data: { matricola: null } });
    assert.doesNotMatch((await browser.get(`/schede/${id}`)).body, /Apri nel gestionale/);
  });
});
