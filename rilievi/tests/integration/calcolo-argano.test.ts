// The machine calculation of a scheda against the real app (the owner, 31 October 2026 — from the RT-E MOD
// workbook, its own page and PDF): filled the first time from the machine survey sheet of the scheda,
// saved on the open version, audited; read by whoever sees the scheda, written only by who writes schede
// in its company, never in the trash, never another company's.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Browser, makeAzienda, prisma, signedIn, startApp, stopApp } from './harness.js';
import { schemaAvvolgimento } from '../../src/argano/schema-avvolgimento.js';
import { translatorFor } from '../../src/i18n.js';

before(startApp);
after(stopApp);

let counter = 0;

async function makeScheda(aziendaId: string, extra: Record<string, unknown> = {}) {
  const matricola = `55${Date.now().toString().slice(-6)}${++counter}`;
  return prisma.scheda.create({
    data: {
      aziendaId,
      data: new Date('2026-10-20'),
      matricola,
      numeroImpianto: `4${counter}`,
      indirizzo: 'Via Roma 1, 20121 Milano (MI)',
      tipoImpianto: ['ELETTRICO'],
      searchText: matricola,
      ...extra,
    },
  });
}

// The first case of tests/argano-rt.json, as the form sends it.
const FORM: Record<string, string> = {
  portata: '480',
  massaCabina: '600',
  massaContrappeso: '840',
  velocita: '1',
  corsa: '20',
  sospensione: '1:1',
  macchina: 'alto',
  azionamento: '2V',
  giriMotore: '1400',
  motoreVvvf: '1500',
  rapportoA: '1',
  rapportoB: '50',
  diametroPuleggia: '500',
  gola: 'cuneo',
  angoloGola: '40',
  angoloAvvolgimento: '180',
  funiSostituzione: 'si',
  funiNumero: '4',
  fune: 'telcal-10-114',
  compensazione: 'nessuna',
};

const pagina = (id: string) => `/schede/${id}/calcolo-argano`;

describe('the machine calculation of a scheda', () => {
  it('comes filled from the machine survey sheet, is saved, audited and drawn as a PDF', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id, {
      portataKg: 480,
      preventivoArgano: {
        modulo: 'rilievo-dati-argani',
        valori: {
          pesoCabina: '600 kg',
          pesoContrappeso: '840',
          velocita: '1,0 m/s',
          taglia12: true,
          macchina: 'Alto',
          rapportoRiduzione: '2:53',
          diametroPuleggia: '500',
          cuneo: '40°',
          funiN: '4',
          funiDiametro: '10',
          trefoli: '6',
          motoreInverter: true,
          poli: '4',
        },
      },
    });
    const { user, browser } = await signedIn('TECNICO', azienda.id);
    assert.match(
      (await browser.get(`/schede/${scheda.id}`)).body,
      new RegExp(`href="${pagina(scheda.id)}"`),
    );

    const form = (await browser.get(pagina(scheda.id))).body;
    assert.match(form, /Dati proposti dal modulo «Dati argano»/);
    assert.match(form, /id="f-portata"[^>]*value="480"/);
    assert.match(form, /id="f-massaCabina"[^>]*value="600"/);
    assert.match(form, /<option value="1:2" selected>/);
    assert.match(form, /<option value="VVVF" selected>/);
    assert.match(form, /<option value="2" selected>2<\/option>/);
    assert.match(form, /id="f-rapportoB"[^>]*value="53"/);
    assert.match(form, /<option value="telcal-10-114"[^>]* selected>Ø 10 mm · 6×19 \+ FC</);
    assert.match(form, /Il calcolo non è ancora stato salvato/);
    assert.equal(
      (await browser.get(`${pagina(scheda.id)}.pdf`)).status,
      404,
      'no PDF before saving',
    );

    const saved = await browser.submit(pagina(scheda.id), pagina(scheda.id), { ...FORM, base: '' });
    assert.equal(saved.status, 303);
    assert.equal(saved.location, `${pagina(scheda.id)}#risultati`);
    const row = await prisma.calcoloArgano.findUniqueOrThrow({ where: { schedaId: scheda.id } });
    assert.equal(row.updatedById, user.id);
    assert.equal(row.aziendaId, azienda.id, 'the calculation lives in the company of its scheda');
    assert.equal((row.dati as { rapportoB: number }).rapportoB, 50);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'ARGANO_CALCOLO', targetId: scheda.id },
    });
    assert.equal(audit?.aziendaId, azienda.id);

    const results = (await browser.get(pagina(scheda.id))).body;
    assert.match(results, /0,73 m\/s/);
    assert.match(results, /−26,7 %/);
    assert.match(results, /2,223/);
    assert.match(
      results,
      /Verifica di calcolo soddisfatta con i dati inseriti: aderenza nei due casi/,
    );
    assert.ok(!/[А-яЁё]/.test(results), 'no Cyrillic in the page');

    const pdf = await browser.get(`${pagina(scheda.id)}.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  });

  it('saves only on the open version and keeps what the person wrote on a conflict', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    assert.equal(
      (await browser.submit(pagina(scheda.id), pagina(scheda.id), { ...FORM, base: '' })).status,
      303,
    );
    // A second "first" save, made on the empty page, is a conflict: someone saved in between.
    const stale = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
      portata: '630',
    });
    assert.equal(stale.status, 409);
    assert.match(stale.body, /Nel frattempo qualcuno ha salvato/);
    assert.match(stale.body, /id="f-portata"[^>]*value="630"/);
    const row = await prisma.calcoloArgano.findUniqueOrThrow({ where: { schedaId: scheda.id } });
    assert.equal((row.dati as { portata: number }).portata, 480);
    const base = /name="base" value="([^"]+)"/.exec(stale.body)![1]!;
    assert.equal(
      (
        await browser.submit(pagina(scheda.id), pagina(scheda.id), {
          ...FORM,
          base,
          portata: '630',
        })
      ).status,
      303,
    );
  });

  it('shows every mistake of the form and saves nothing', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const reply = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
      velocita: '12',
      giriMotore: '',
      fune: 'telcal-99-114',
    });
    assert.equal(reply.status, 422);
    assert.match(reply.body, /Correggi 3 campi/);
    assert.match(reply.body, /Inserisci un valore tra 0,05 e 10/);
    assert.equal(await prisma.calcoloArgano.count({ where: { schedaId: scheda.id } }), 0);
  });

  it('is read-only for CLIENTE, 404 for another company, closed in the trash', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const tecnico = await signedIn('TECNICO', azienda.id);
    await tecnico.browser.submit(pagina(scheda.id), pagina(scheda.id), { ...FORM, base: '' });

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
    assert.match(
      (await admin.browser.get(pagina(scheda.id))).body,
      /Puoi vedere il calcolo ma non modificarlo/,
    );
    const inTrash = await admin.browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
    });
    assert.equal(inTrash.status, 404);
  });

  it('groups the ropes by maker, keeps the lay and a compensation typed by hand', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const empty = (await browser.get(pagina(scheda.id))).body;
    assert.match(empty, /<optgroup label="TELCAL">/);
    assert.match(empty, /<optgroup label="DONATI">/);
    assert.match(empty, /data-classe="1370\/1770 N\/mm²"/);
    assert.match(empty, /data-scheda-fune hidden>/, 'no rope chosen: no card');
    assert.match(empty, /data-solo="fune" data-solo-valore="altro" data-off>/);
    const saved = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      base: '',
      funeCordatura: 'sZ',
      compensazione: 'funi',
      compNumero: '2',
      compMisura: 'altro',
      compAltroD: '11',
      compAltroMassa: '0,42',
      diametroTenditore: '400',
      massaCavo: '0,425',
      numeroCavi: '2',
    });
    assert.equal(saved.status, 303);
    const row = await prisma.calcoloArgano.findUniqueOrThrow({ where: { schedaId: scheda.id } });
    const cavi = row.dati as { massaCavo: unknown; numeroCavi: unknown };
    assert.deepEqual([cavi.massaCavo, cavi.numeroCavi], [0.425, 2]);
    assert.deepEqual((row.dati as { compAltro: unknown }).compAltro, { d: 11, massa: 0.42 });
    const page = (await browser.get(pagina(scheda.id))).body;
    assert.match(page, /<option value="sZ" selected>Crociata destra \(sZ\)</);
    assert.match(page, /<option value="altro" selected>Altra misura \(dati a mano\)</);
    assert.match(page, /data-solo="compMisura" data-solo-valore="altro">/, 'shown');
    assert.match(page, /id="f-compAltroMassa"[^>]*value="0,42"/);
    assert.match(page, /id="f-massaCavo"[^>]*value="0,425"/);
    const scelta = (html: string) =>
      /<select[^>]*id="f-numeroCavi"[\s\S]*?<option value="(\d+)" selected>/.exec(html)?.[1];
    assert.equal(scelta(empty), '1', 'one cable until chosen otherwise');
    assert.equal(scelta(page), '2');
    assert.match(page, /Cavi flessibili \(2 × 0,425 kg\/m per la corsa\)/);
    assert.match(page, /data-scheda-fune>/, 'the card of the chosen rope');
    assert.match(page, /<dd data-dato="formazione">6×19 \+ FC, 114 fili<\/dd>/);
    assert.match(page, /2 × Funi 11 mm \(Dati a mano\)/);
    assert.match(page, /Crociata destra \(sZ\)<\/td>/);
    assert.ok(!/[А-яЁё]/.test(page), 'no Cyrillic in the page');
    assert.equal((await browser.get(`${pagina(scheda.id)}.pdf`)).status, 200);
  });

  it('is not offered for a hydraulic lift (no machine)', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id, { tipoImpianto: ['IDRAULICO'] });
    const { browser } = await signedIn('TECNICO', azienda.id);
    assert.ok(!(await browser.get(`/schede/${scheda.id}`)).body.includes(pagina(scheda.id)));
  });
});

// The form laid out as the client's sheet "Dati per RT" and the wrap angle from the quotes (the owner, 19 December
// 2026): the booklet and the surveyed lift come filled from the survey sheet and the scheda; the angle is worked
// out on the server while it is typed and on save, and the browser never gets the formula.
describe('the sheet "Dati per RT" and the wrap angle', () => {
  const QUOTE = {
    diametroPuleggia: '520',
    avvolgimentoA: '1042',
    avvolgimentoCalata: '710',
    avvolgimentoD2: '450',
  };
  const anteprima = (query: Record<string, string>) =>
    `/calcolo-argano/avvolgimento.json?${new URLSearchParams({ macchina: 'alto', fune: 'telcal-10-114', ...query })}`;

  it('lays out the booklet and the surveyed lift, filled from the survey sheet and the scheda', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id, {
      marca: 'Stigler',
      fermate: 6,
      capienzaPersone: 6,
      annoInstallazione: 1987,
      preventivoArgano: {
        modulo: 'rilievo-dati-argani',
        valori: { mano: 'sx', gole: '4', pulegginaRinvio: '450', tensioneFreno: '190 V' },
      },
    });
    const { browser } = await signedIn('TECNICO', azienda.id);
    const form = (await browser.get(pagina(scheda.id))).body;
    assert.match(form, /Dati da libretto/);
    assert.match(form, /Dati da rilevare sull&#39;impianto/);
    assert.match(form, /id="f-annoCollaudo"[^>]*value="1987"/);
    assert.match(form, /id="f-marca"[^>]*value="Stigler"/);
    assert.match(form, /id="f-piani"[^>]*value="6"/);
    assert.match(form, /<option value="sx" selected>Sinistra \(sx\)</);
    assert.match(form, /id="f-diametroRinvio"[^>]*value="450"/);
    assert.match(form, /id="f-avvolgimentoD2"[^>]*value="450"/);
    assert.match(form, /id="f-tensioneFreno"[^>]*value="190"/);
    assert.doesNotMatch(form, /atan|arctan|arcotangente|RT-E|excel/i);
    // The drawing of the quotes: the same shapes as the PDF, as data for the canvas, and in words without
    // JavaScript.
    const tela = /<canvas[^>]*data-schema="([^"]*)"/.exec(form);
    assert.ok(tela, 'the canvas of the drawing');
    const html = (x: string) =>
      x
        .replace(/&#34;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
    assert.deepEqual(JSON.parse(html(tela[1]!)), schemaAvvolgimento(translatorFor('it')));
    assert.match(form, /<p>Schema delle misure: in alto la puleggia di trazione/);
    assert.match(form, /src="\/static\/js\/avvolgimento-schema\.js/);
  });

  it('is worked out while typed for who writes schede, never for CLIENTE or a stranger', async () => {
    const azienda = await makeAzienda();
    const { browser } = await signedIn('TECNICO', azienda.id);
    const reply = await browser.get(anteprima(QUOTE));
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get('cache-control'), 'no-store');
    const json = JSON.parse(reply.body) as { angolo: string; righe: unknown[]; avvisi: string[] };
    assert.equal(json.angolo, '169,7');
    assert.equal(json.righe.length, 5);
    assert.deepEqual(json.avvisi, []);
    const piccola = JSON.parse(
      (await browser.get(anteprima({ ...QUOTE, diametroPuleggia: '390' }))).body,
    ) as { avvisi: string[] };
    assert.deepEqual(piccola.avvisi, [
      'Puleggia di trazione D1 = 390 mm: sotto il minimo di 400 mm (40 volte la fune da 10 mm).',
    ]);
    const doppio = await browser.get(
      '/calcolo-argano/avvolgimento.json?avvolgimentoA=1&avvolgimentoA=2',
    );
    assert.equal(doppio.status, 422);

    const cliente = await signedIn('CLIENTE', azienda.id);
    assert.equal((await cliente.browser.get(anteprima(QUOTE))).status, 403);
    const anonimo = await new Browser().get(anteprima(QUOTE));
    assert.notEqual(anonimo.status, 200);
    assert.doesNotMatch(anonimo.body, /169,7/);
  });

  it('is saved from the quotes, whatever angle was typed, and shown among the results', async () => {
    const azienda = await makeAzienda();
    const scheda = await makeScheda(azienda.id);
    const { browser } = await signedIn('TECNICO', azienda.id);
    const saved = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      ...QUOTE,
      angoloAvvolgimento: '180',
      base: '',
    });
    assert.equal(saved.status, 303);
    const row = await prisma.calcoloArgano.findUniqueOrThrow({ where: { schedaId: scheda.id } });
    const dati = row.dati as { angoloAvvolgimento: number; avvolgimento: unknown };
    assert.equal(dati.angoloAvvolgimento, 169.7);
    assert.deepEqual(dati.avvolgimento, { a: 1042, calata: 710, d2: 450 });
    const page = (await browser.get(pagina(scheda.id))).body;
    assert.match(page, /id="f-angoloAvvolgimento"[^>]*value="169,7"[^>]*readonly/);
    assert.match(page, /<h3>Angolo di avvolgimento<\/h3>/);
    assert.match(page, /169,70 °/);
    assert.match(page, /Rapporto D\/d della puleggia di rinvio \(almeno 40\)/);
    assert.doesNotMatch(page, /atan|arctan|arcotangente|RT-E|excel/i);

    const geometria = await browser.submit(pagina(scheda.id), pagina(scheda.id), {
      ...FORM,
      ...QUOTE,
      diametroPuleggia: '1200',
      avvolgimentoA: '100',
      avvolgimentoCalata: '1100',
      avvolgimentoD2: '200',
      base: row.updatedAt.toISOString(),
    });
    assert.equal(geometria.status, 422);
    assert.match(geometria.body, /Con queste quote la fune non si avvolge sulla puleggia/);
  });
});
