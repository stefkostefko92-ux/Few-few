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

// Stage 3, path B: the key of the gestionale's public API and „Cerca nel gestionale“ on the new sheet.
const CHIAVE_ERP = `ea_live_${'Q'.repeat(43)}`;

describe('the key of the gestionale (stage 3, path B)', () => {
  it('needs the address first, refuses a foreign key, keeps it ciphered, shows and logs only its start', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('ADMIN', azienda.id);
    const senza = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      chiave: CHIAVE_ERP,
    });
    assert.equal(senza.status, 422);
    assert.match(
      senza.body,
      /Prima salva l&#39;indirizzo del gestionale|Prima salva l'indirizzo del gestionale/,
    );

    await prisma.azienda.update({
      where: { id: azienda.id },
      data: { urlGestionale: 'https://erp.cliente.it' },
    });
    const storta = await browser.submit(
      '/impostazioni/api',
      '/impostazioni/api/gestionale-chiave',
      {
        azienda: azienda.id,
        chiave: `rk_${'x'.repeat(40)}`,
      },
    );
    assert.equal(storta.status, 422);
    assert.match(storta.body, /deve iniziare con ea_live_/);

    const ok = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      url: 'https://erp.cliente.it',
      chiave: ` ${CHIAVE_ERP} `,
    });
    assert.equal(ok.status, 303);
    let riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.ok(
      riga.chiaveGestionaleEnc && !riga.chiaveGestionaleEnc.includes(CHIAVE_ERP),
      'ciphered',
    );
    assert.equal(riga.chiaveGestionalePrefisso, 'ea_live_QQQQQQQQ…');
    const pagina = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.match(pagina.body, /Chiave salvata: ea_live_QQQQQQQQ…/);
    assert.ok(!pagina.body.includes(CHIAVE_ERP), 'the key never comes back');

    const tolta = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      azione: 'togli',
    });
    assert.equal(tolta.status, 303);
    riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.deepEqual([riga.chiaveGestionaleEnc, riga.chiaveGestionalePrefisso], [null, null]);
    const log = await prisma.auditLog.findMany({
      where: { aziendaId: azienda.id, action: 'AZIENDA_GESTIONALE_CHIAVE' },
      orderBy: { at: 'asc' },
    });
    assert.deepEqual(
      log.map((r) => r.meta),
      [{ prefisso: 'ea_live_QQQQQQQQ…' }, { prefisso: null }],
    );
    assert.ok(!JSON.stringify(log).includes(CHIAVE_ERP));
  });

  // Ревюто на Кодаджията (2 декември 2026): ключът тръгваше към новия адрес, който го е въвел друг.
  it('goes away when the address changes or is removed; the same address keeps it', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('ADMIN', azienda.id);
    const conChiave = async (url: string) => {
      await prisma.azienda.update({
        where: { id: azienda.id },
        data: { urlGestionale: url },
      });
      const r = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
        azienda: azienda.id,
        url,
        chiave: CHIAVE_ERP,
      });
      assert.equal(r.status, 303);
    };
    const salva = async (url: string) => {
      const r = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale', {
        azienda: azienda.id,
        url,
      });
      assert.equal(r.status, 303);
      return prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    };

    await conChiave('https://erp.cliente.it');
    let riga = await salva('https://erp.cliente.it/');
    assert.equal(riga.urlGestionale, 'https://erp.cliente.it');
    assert.equal(riga.chiaveGestionalePrefisso, 'ea_live_QQQQQQQQ…', 'same address — kept');

    riga = await salva('https://altro.example.com');
    assert.deepEqual([riga.chiaveGestionaleEnc, riga.chiaveGestionalePrefisso], [null, null]);
    const ultimo = await prisma.auditLog.findFirstOrThrow({
      where: { aziendaId: azienda.id, action: 'AZIENDA_GESTIONALE' },
      orderBy: { at: 'desc' },
    });
    assert.deepEqual(ultimo.meta, { host: 'altro.example.com', chiaveTolta: true });
    const dopo = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.match(dopo.body, /La chiave del gestionale è stata tolta/);

    await conChiave('https://erp.cliente.it');
    riga = await salva('');
    assert.deepEqual(
      [riga.urlGestionale, riga.chiaveGestionaleEnc, riga.chiaveGestionalePrefisso],
      [null, null, null],
    );
    const pagina = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.doesNotMatch(pagina.body, /Chiave salvata/);
  });

  // Ревюто на Кодаджията (2 декември 2026): ключът се записва към адреса, който човекът е ВИДЯЛ — сменен
  // междувременно от друг адрес е 409 и нищо не се записва.
  it('is saved only for the address the person saw; a changed address is 409', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('ADMIN', azienda.id);
    await prisma.azienda.update({
      where: { id: azienda.id },
      data: { urlGestionale: 'https://erp.cliente.it' },
    });
    const pagina = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.match(pagina.body, /name="url" value="https:\/\/erp\.cliente\.it"/);

    await prisma.azienda.update({
      where: { id: azienda.id },
      data: { urlGestionale: 'https://altro.example.com' },
    });
    const r = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      url: 'https://erp.cliente.it',
      chiave: CHIAVE_ERP,
    });
    assert.equal(r.status, 409);
    assert.match(
      r.body,
      /L&#39;indirizzo del gestionale è cambiato|L'indirizzo del gestionale è cambiato/,
    );
    const riga = await prisma.azienda.findUniqueOrThrow({ where: { id: azienda.id } });
    assert.deepEqual([riga.chiaveGestionaleEnc, riga.chiaveGestionalePrefisso], [null, null]);

    const ok = await browser.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      url: 'https://altro.example.com',
      chiave: CHIAVE_ERP,
    });
    assert.equal(ok.status, 303);
  });

  it('a TECNICO cannot set it', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const r = await browser.submit('/schede/nuova', '/impostazioni/api/gestionale-chiave', {
      azienda: azienda.id,
      chiave: CHIAVE_ERP,
    });
    assert.equal(r.status, 403);
  });
});

describe('„Cerca nel gestionale“ on the new sheet (stage 3, path B)', () => {
  it('is there only with address and key; an internal address is refused before any byte leaves', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const senza = await browser.get('/schede/nuova');
    assert.equal(senza.status, 200);
    assert.doesNotMatch(senza.body, /Cerca nel gestionale/);

    const { browser: admin } = await signedIn('ADMIN', azienda.id);
    // An address that points inside the server: the database CHECK lets https through, the call does not.
    await prisma.azienda.update({
      where: { id: azienda.id },
      data: { urlGestionale: 'https://127.0.0.1' },
    });
    assert.equal(
      (
        await admin.submit('/impostazioni/api', '/impostazioni/api/gestionale-chiave', {
          azienda: azienda.id,
          url: 'https://127.0.0.1',
          chiave: CHIAVE_ERP,
        })
      ).status,
      303,
    );
    const con = await browser.get('/schede/nuova');
    assert.match(con.body, /Cerca nel gestionale/);
    const cercata = await browser.get(`/schede/nuova?azienda=${azienda.id}&cercaGestionale=MI-1`);
    assert.equal(cercata.status, 200);
    assert.match(cercata.body, /non è raggiungibile in modo sicuro/);
    assert.match(cercata.body, /name="cercaGestionale"[^>]*value="MI-1"/);
  });
});
