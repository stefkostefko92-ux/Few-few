// The overspeed governor calculation of a scheda against the real app — made again from the sheet «Limitatore» of
// RT-E MOD 10411-1 vers. 1.36 and the note «Paracadute e intervento limitatore in base al collaudo» (the owner,
// 30 November 2026): the year of the final inspection and the speed proposed from the scheda, the safety gear, the
// governor and its rope; saved on the open version, audited, the V1 to set, the rope checked, a PDF; read-only for
// CLIENTE; never another company's; a CE lift (after 1999) is not calculated here. Without a scheda —
// calcolo-limitatore-libero.test.ts.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { makeAzienda, prisma, signedIn, startApp, stopApp } from './harness.js';

before(startApp);
after(stopApp);

let counter = 0;
const unico = () => `${Date.now().toString().slice(-6)}${++counter}`;

async function makeScheda(aziendaId: string, extra: Record<string, unknown> = {}) {
  const matricola = `77${unico()}`;
  const indirizzo = 'Via Roma 1, 20121 Milano (MI)';
  return prisma.scheda.create({
    data: {
      aziendaId,
      data: new Date('2026-11-30'),
      matricola,
      numeroImpianto: `8${counter}`,
      indirizzo,
      tipoImpianto: ['ELETTRICO'],
      searchText: `${matricola} via roma 1 20121 milano mi`,
      ...extra,
    },
  });
}

const FORM: Record<string, string> = {
  anno: '1990',
  vn: '1,2',
  tipo: 'progressivo',
  limitatore: 'pfb-lk-250',
  fune: 'donati-8',
};

const pagina = (id: string) => `/schede/${id}/calcolo-limitatore`;
const testo = (body: string) => body.replace(/⁠/g, '').replace(/ /g, ' ');
const baseDi = (body: string) => /name="base" value="([^"]+)"/.exec(body)![1]!;

describe('the governor calculation of a scheda', () => {
  it('proposes the year and the speed of the scheda, is saved, audited, gives V1, the rope check and a PDF', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id, {
      annoInstallazione: 1990,
      preventivoArgano: { modulo: 'rilievo-dati-argani', valori: { velocita: '1,2 m/s' } },
    });
    const { user, browser } = await signedIn('TECNICO', azienda.id);
    assert.match(
      (await browser.get(`/schede/${scheda.id}`)).body,
      new RegExp(`href="${pagina(scheda.id)}"`),
    );
    const form = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(form, /Anno e velocità presi dalla scheda/);
    assert.match(form, /id="f-anno"[^>]*value="1990"/);
    assert.match(form, /id="f-vn"[^>]*value="1,2"/);
    assert.match(form, /<option value="">—<\/option>\s*<option value="cunei">/, 'no gear chosen');
    assert.match(form, /<optgroup label="Donati">/);
    assert.ok(!form.includes('debiase-8'), 'the rope without a breaking load is not offered');
    // The fields of "altro" are there (without JavaScript they show), switched off until chosen.
    assert.match(form, /data-solo="limitatore" data-solo-valore="altro" data-off/);
    assert.match(form, /Il calcolo non è ancora stato salvato/);
    assert.equal((await browser.get(`${pagina(scheda.id)}.pdf`)).status, 404, 'no PDF yet');

    const saved = await browser.submit(pagina(scheda.id), pagina(scheda.id), { ...FORM, base: '' });
    assert.equal(saved.status, 303);
    assert.equal(saved.location, `${pagina(scheda.id)}#risultati`);
    const row = await prisma.calcoloLimitatore.findUniqueOrThrow({
      where: { schedaId: scheda.id },
    });
    assert.equal(row.updatedById, user.id);
    assert.equal(row.aziendaId, azienda.id);
    assert.deepEqual(row.dati, {
      anno: 1990,
      vn: 1.2,
      tipo: 'progressivo',
      limitatore: { id: 'pfb-lk-250' },
      fune: { id: 'donati-8' },
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'LIMITATORE_CALCOLO', targetId: scheda.id },
    });
    assert.equal(audit?.aziendaId, azienda.id);

    const page = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(page, /data-esito="norma">D\.M\. 9 dicembre 1987, n\. 587</);
    // The owner's formula 1,25·(v + 0,25)/v (30 November 2026): 1,2 m/s → below 1,5104… m/s.
    assert.match(page, /data-esito="v1">da 1,38 a 1,51 m\/s</);
    assert.match(page, /data-esito="min">1,38 m\/s \(115% di Vn, incluso\)</);
    assert.match(page, /data-esito="max">sotto 1,51042 m\/s \(1,25·\(Vn \+ 0,25\)\/Vn, escluso\)</);
    assert.match(page, /data-esito="contatto">Prima di V1/);
    assert.match(page, /data-esito="limiti">D\.M\. 587\/1987, all\. I, punto 9\.9\.1</);
    // PFB LK-250 (1766 N, 250 mm) with Donati 8 mm (33 200 N): x = 18,7; D/d = 31,25.
    assert.match(page, /data-esito="coefficiente"[^>]*>18,7 — OK</);
    assert.match(page, /data-esito="rapporto"[^>]*>31,25 \(Dmin = 30·d = 240 mm\) — OK</);
    assert.match(page, /UNI EN 81-50:2020, punto 5\.4/);
    assert.ok(!/[А-яЁё]/.test(page), 'no Cyrillic in the page');

    const pdf = await browser.get(`${pagina(scheda.id)}.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  });

  it('asks the three values, refuses a CE lift, and says only why when the gear is not allowed', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const vuoto = await browser.submit(pagina(scheda.id), pagina(scheda.id), { base: '', vn: '' });
    assert.equal(vuoto.status, 422);
    assert.match(vuoto.body, /Correggi 3 campi/);
    const ce = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: '',
      anno: '2004',
      vn: '1',
      tipo: 'progressivo',
    });
    assert.equal(ce.status, 422);
    assert.match(ce.body, /Collaudo dopo il 1999: è un impianto CE/);
    const solo = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: '',
      anno: '1975',
      vn: '0,7',
      tipo: 'progressivo',
      limitatore: 'pfb-r1',
    });
    assert.equal(solo.status, 422);
    assert.match(solo.body, /Scegli sia il limitatore sia la fune/);
    assert.equal(await prisma.calcoloLimitatore.count({ where: { schedaId: scheda.id } }), 0);

    const cunei = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: '',
      anno: '1990',
      vn: '0,8',
      tipo: 'cunei',
    });
    assert.equal(cunei.status, 303);
    const page = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(
      page,
      /data-esito="motivo">Con il D\.M\. 587\/1987 il paracadute istantaneo è ammesso fino a 0,63 m\/s/,
    );
    assert.ok(!page.includes('data-esito="v1"'));
    // Progressive at 1,6 m/s: 1,25·(1,6 + 0,25)/1,6 = 1,445… is below 115 % of Vn — no value to set.
    await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: baseDi(page),
      anno: '1990',
      vn: '1,6',
      tipo: 'progressivo',
    });
    const page2 = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(page2, /data-esito="motivo">Velocità non verificata: il minimo/);
    assert.match(page2, /data-esito="min">1,84 m\/s/);
    assert.match(page2, /data-esito="max">sotto 1,44531 m\/s/);
    assert.ok(!page2.includes('data-esito="v1"'));
  });

  it('says why at once when the scheda has a year after 1999 (CE)', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id, { annoInstallazione: 2005 });
    const { browser } = await signedIn('TECNICO', azienda.id);
    const page = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(page, /id="f-anno"[^>]*value="2005"/);
    assert.match(page, /Collaudo dopo il 1999: è un impianto CE/);
  });

  it('follows the standard of the year: D.P.R. 1497/1963 — the example of the note, and the warnings', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: '',
      anno: '1987',
      vn: '0,85',
      tipo: 'rulli',
    });
    const page = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(page, /data-esito="v1">fino a 1,19 m\/s</);
    assert.match(page, /data-esito="max">1,19 m\/s \(Vn \+ 40%, incluso\)</);
    assert.ok(!page.includes('data-esito="min"'), 'no lowest speed under D.P.R. 1497/1963');
    assert.match(page, /data-esito="avviso"><strong>Attenzione:<\/strong> Se è un montalettighe/);
    assert.match(page, /Il 1987 è l(?:'|&#39;)anno di passaggio fra due norme/);
    assert.match(page, /<option value="rulli" selected>/);
    // Above 0,85 m/s the rollers are not allowed (art. 32.3).
    await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: baseDi(page),
      anno: '1975',
      vn: '0,9',
      tipo: 'rulli',
    });
    const page2 = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(
      page2,
      /data-esito="motivo">Con il D\.P\.R\. 1497\/1963 sopra 0,85 m\/s serve il paracadute progressivo/,
    );
  });

  it('checks a governor and a rope typed by hand', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const saved = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      base: '',
      anno: '1990',
      vn: '1',
      tipo: 'progressivo',
      limitatore: 'altro',
      limNome: 'Vecchio LV',
      limForza: '290',
      limPuleggia: '170',
      fune: 'altro',
      funeDiametro: '6',
      funeCarico: '2.300',
    });
    assert.equal(saved.status, 303);
    const page = testo((await browser.get(pagina(scheda.id))).body);
    assert.match(page, /data-esito="limitatore">Vecchio LV · Fad 290 N · puleggia D 170 mm</);
    assert.match(page, /data-esito="forza"[^>]*>290 N — NO</);
    assert.match(page, /data-esito="coefficiente"[^>]*>7,9 — NO</);
    assert.match(page, /data-esito="rapporto"[^>]*>28,33 \(Dmin = 30·d = 180 mm\) — NO</);
    assert.match(page, /<option value="altro" selected>Altro limitatore/);
    assert.match(page, /id="f-funeCarico"[^>]*value="2300"/);
    // Chosen "altro": its fields are not switched off.
    assert.ok(!/data-solo="fune" data-solo-valore="altro" data-off/.test(page));
  });

  it('saves only on the open version; read-only for CLIENTE; 404 elsewhere; closed in the trash', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    assert.equal(
      (await browser.submit(pagina(scheda.id), pagina(scheda.id), { ...FORM, base: '' })).status,
      303,
    );
    const stale = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
      vn: '2,5',
    });
    assert.equal(stale.status, 409);
    assert.match(stale.body, /Nel frattempo qualcuno ha salvato/);
    assert.match(stale.body, /id="f-vn"[^>]*value="2,5"/);

    const cliente = await signedIn('CLIENTE', azienda.id);
    const read = (await cliente.browser.get(pagina(scheda.id))).body;
    assert.match(read, /Puoi vedere il calcolo ma non modificarlo/);
    assert.match(read, /<fieldset class="section" disabled>/);
    assert.ok(!/Calcola e salva/.test(read));
    assert.equal((await cliente.browser.get(`${pagina(scheda.id)}.pdf`)).status, 200);
    const forged = await cliente.browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
    });
    assert.ok([403, 404].includes(forged.status), String(forged.status));

    const altra = await makeAzienda();
    const estraneo = await signedIn('ADMIN', altra.id);
    assert.equal((await estraneo.browser.get(pagina(scheda.id))).status, 404);
    assert.equal((await estraneo.browser.get(`${pagina(scheda.id)}.pdf`)).status, 404);

    await prisma.scheda.update({ where: { id: scheda.id }, data: { deletedAt: new Date() } });
    const admin = await signedIn('ADMIN', azienda.id);
    const base = baseDi((await admin.browser.get(pagina(scheda.id))).body);
    const inTrash = await admin.browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base,
    });
    assert.ok([403, 404].includes(inTrash.status), String(inTrash.status));
  });

  it('reads a record of the old calculation as no calculation', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    await prisma.calcoloLimitatore.create({
      data: {
        schedaId: scheda.id,
        aziendaId: azienda.id,
        dati: { vn: 1.6, tipo: 'progressivo', norma: 'en81-20-2020', intervento: 'limitatore' },
      },
    });
    const { browser } = await signedIn('TECNICO', azienda.id);
    const page = (await browser.get(pagina(scheda.id))).body;
    assert.ok(!page.includes('data-esito="v1"'));
    assert.equal((await browser.get(`${pagina(scheda.id)}.pdf`)).status, 404);
  });
});
