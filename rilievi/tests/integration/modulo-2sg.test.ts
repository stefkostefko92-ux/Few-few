// One 2SG order form for the operator and the suspensions (the owner, 19 December 2026): the questions at
// the start of the section, one "Vuoi compilare il modulo d'ordine?", one sheet, one PDF; the cards
// whose sheet the suspensions opened keep it open (the migration).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { type Browser, outbox, prisma, signedIn, startApp, stopApp } from './harness.js';

before(startApp);
after(stopApp);

const SURVEY = {
  data: '2026-12-19',
  numeroImpianto: '881219',
  indirizzo: 'Via Roma 19, Torino',
  fermate: '4',
  tipoPorte: ['AUTOMATICHE'],
};
const MIGRATION = 'prisma/migrations/20261219120000_modulo_2sg_unico/migration.sql';
const ORDINE = { operatoreOrdine: 'si', operatoreModulo: 'MODULO_2SG' };

async function create(browser: Browser, form: Record<string, string | string[]>): Promise<string> {
  const reply = await browser.submit('/schede/nuova', '/schede', form);
  assert.equal(reply.status, 303, `create failed with ${reply.status}`);
  return reply.location.split('/').pop()!;
}

const valori = (json: unknown) => (json as { valori: Record<string, unknown> } | null)?.valori;

describe('one 2SG order form (the owner, 19 December 2026)', () => {
  it('puts the questions and the one sheet at the start of the section', async () => {
    const { browser } = await signedIn('TECNICO');
    const form = (await browser.get('/schede/nuova')).body;
    const at = (name: string) => form.indexOf(`name="${name}"`);
    for (const name of [
      'sospensioni',
      'operatore',
      'operatoreOrdine',
      'operatoreModulo',
      'serrature',
    ])
      assert.ok(at(name) > 0, name);
    assert.ok(at('sospensioni') < at('operatore'));
    assert.ok(at('operatore') < at('operatoreOrdine'));
    assert.ok(at('operatoreModuloAltro') < at('so-_'), 'the sheet after the choice');
    assert.ok(at('so-_') < at('serrature'), 'the locks after the sheet');
    assert.equal((form.match(/name="so-_"/g) ?? []).length, 1);
    assert.doesNotMatch(form, /name="sg-|id="f-sg"|data-gemelli|moduli-gemelli/);
    // One question for both: either "Sì" shows it.
    assert.match(
      form,
      /data-when="operatore" data-when-also="sospensioni" data-when-values="si"[^>]*>[\s\S]{0,400}name="operatoreOrdine"/,
    );
    assert.match(form, /Vuoi compilare il modulo d&#39;ordine\?/);
  });

  // Review of 22 December 2026: the browser sends a new line as two characters, the limit counts one. The message
  // was cut to 2000 before the lines were counted, and its end was lost without a word.
  it('sends the whole message to the supplier, also of many lines at the limit; longer is refused', async () => {
    const { browser } = await signedIn('TECNICO');
    const id = await create(browser, { ...SURVEY, operatore: 'si', ...ORDINE, 'so-_': '1' });
    const righe = [...Array.from({ length: 198 }, (_, i) => `riga ${100 + i}.`), 'la fine.'];
    const messaggio = righe.join('\n');
    const inviato = messaggio.replace(/\n/g, '\r\n');
    assert.ok(messaggio.length <= 2000 && inviato.length > 2000);
    const email = 'ordini-2sg@fornitore.example';
    const invia = (testo: string) =>
      browser.submit(`/schede/${id}/ordini/invia?modulo=ordine-2sg`, `/schede/${id}/ordini/invia`, {
        modulo: 'ordine-2sg',
        nome: 'Fornitore',
        email,
        messaggio: testo,
      });
    assert.equal((await invia(inviato)).status, 303);
    const mail = outbox.filter((m) => m.to === email);
    assert.equal(mail.length, 1);
    assert.match(mail[0]!.text, /riga 100\.\s+riga 101\.[\s\S]*riga 297\.\s+la fine\./);
    // Longer than the limit: the form comes back, nothing leaves short.
    const lungo = await invia('x'.repeat(2001));
    assert.equal(lungo.status, 422);
    assert.ok(lungo.body.includes('x'.repeat(2001)), 'what was written comes back');
    assert.equal(outbox.filter((m) => m.to === email).length, 1);
  });

  it('opens the sheet from the suspensions with "2SG": one PDF, the old addresses gone', async () => {
    const { browser } = await signedIn('TECNICO');
    const id = await create(browser, {
      ...SURVEY,
      sospensioni: 'si',
      sospensioniNumero: '4',
      ...ORDINE,
      'so-_': '1',
      'so-ordNo': '78',
      // A page opened before the update still sends the suspensions' old form: nobody reads it.
      'sg-_': '1',
      'sg-ordNo': '77',
    });
    const row = await prisma.scheda.findUniqueOrThrow({ where: { id } });
    assert.deepEqual(
      [
        row.sospensioni,
        row.sospensioniNumero,
        row.operatore,
        row.operatoreOrdine,
        row.operatoreModulo,
      ],
      [true, 4, null, true, 'MODULO_2SG'],
    );
    assert.equal(valori(row.ordineSospensioni)?.ordNo, '78');
    const pdf = await browser.get(`/schede/${id}/ordine-2sg`);
    assert.equal(pdf.status, 200);
    assert.match(
      pdf.headers.get('content-disposition') ?? '',
      /filename="ordine-2sg-881219-2026-12-19\.pdf"/,
    );
    for (const old of ['sospensioni-2sg', 'operatore-2sg'])
      assert.equal((await browser.get(`/schede/${id}/${old}`)).status, 404, old);
    const page = (await browser.get(`/schede/${id}`)).body;
    assert.equal((page.match(new RegExp(`href="/schede/${id}/ordine-2sg"`, 'g')) ?? []).length, 1);
    assert.doesNotMatch(page, /sospensioni-2sg|operatore-2sg/);

    // The suspensions alone: no order form, no sheet.
    const sola = await create(browser, {
      ...SURVEY,
      sospensioni: 'si',
      'so-_': '1',
      'so-ordNo': '9',
    });
    const sole = await prisma.scheda.findUniqueOrThrow({ where: { id: sola } });
    assert.deepEqual([sole.sospensioni, sole.ordineSospensioni], [true, null]);
    assert.equal((await browser.get(`/schede/${sola}/ordine-2sg`)).status, 404);
  });

  it('keeps open the sheet the suspensions opened before 7.2 (the migration)', async () => {
    const { browser } = await signedIn('TECNICO');
    const sheet = { modulo: '2sg-ordine-porte', valori: { ordNo: '77' } };
    const ids = {
      // As 7.1 saved them: "Sì" to the suspensions opened the sheet by itself.
      sola: await create(browser, { ...SURVEY, sospensioni: 'si' }),
      // The suspensions' sheet won over the operator's "Altro".
      altro: await create(browser, {
        ...SURVEY,
        sospensioni: 'si',
        operatore: 'si',
        operatoreOrdine: 'si',
        operatoreModulo: 'ALTRO',
        operatoreModuloAltro: 'Wittur',
      }),
      gia: await create(browser, { ...SURVEY, sospensioni: 'si', ...ORDINE }),
      no: await create(browser, { ...SURVEY, sospensioni: 'no' }),
      semi: await create(browser, {
        ...SURVEY,
        tipoPorte: ['SEMIAUTOMATICHE'],
        operatore: 'si',
        operatoreOrdine: 'no',
      }),
    };
    await prisma.scheda.updateMany({
      where: { id: { in: [ids.sola, ids.altro] } },
      data: { ordineSospensioni: sheet },
    });
    // A leftover "Sì" of the suspensions on a card with semi-automatic doors (hidden, never read).
    await prisma.scheda.update({ where: { id: ids.semi }, data: { sospensioni: true } });
    const prima = await prisma.scheda.findMany({
      where: { id: { in: Object.values(ids) } },
      select: { id: true, updatedAt: true },
    });

    const sql = readFileSync(MIGRATION, 'utf8');
    const update = /^UPDATE "Scheda"[\s\S]*?;$/m.exec(sql);
    assert.ok(update, 'the migration answers the order form of the old cards');
    assert.match(update[0], /\bWHERE\b/);
    await prisma.$executeRawUnsafe(update[0]);

    const rows = await prisma.scheda.findMany({
      where: { id: { in: Object.values(ids) } },
      select: {
        id: true,
        operatoreOrdine: true,
        operatoreModulo: true,
        operatoreModuloAltro: true,
        updatedAt: true,
      },
    });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    const scelta = (id: string) => [by[id]!.operatoreOrdine, by[id]!.operatoreModulo];
    assert.deepEqual(scelta(ids.sola), [true, 'MODULO_2SG']);
    assert.deepEqual(scelta(ids.altro), [true, 'MODULO_2SG']);
    assert.equal(by[ids.altro]!.operatoreModuloAltro, 'Wittur', 'the text stays in its column');
    assert.deepEqual(scelta(ids.gia), [true, 'MODULO_2SG']);
    assert.deepEqual(scelta(ids.no), [null, null]);
    assert.deepEqual(scelta(ids.semi), [false, null], 'semi-automatic doors: untouched');
    for (const r of prima)
      assert.equal(by[r.id]!.updatedAt.getTime(), r.updatedAt.getTime(), 'updatedAt stays');

    // The sheet is open again where it was: its PDF and its values.
    for (const id of [ids.sola, ids.altro]) {
      const pdf = await browser.get(`/schede/${id}/ordine-2sg`);
      assert.equal(pdf.status, 200, id);
      const form = (await browser.get(`/schede/${id}/modifica`)).body;
      assert.match(form, /name="so-ordNo"[^>]*value="77"/);
    }
  });
});
