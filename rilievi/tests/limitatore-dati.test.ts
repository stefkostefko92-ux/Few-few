// The input of the governor calculation (RT-E 1.36: Dati Generali H39 and G78, TABELLE B71, Limitatore S72 and
// S88 with the values typed for "altro"): the year of the final inspection, Vn and the safety gear are needed;
// the governor and its rope go together or not at all. The form sends strings ("1,6" = "1.6"; "25.400 N" =
// 25400). What is saved is read with distrust: a record of the old calculation (vn, tipo, norma, intervento) is
// not this one.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  datiSalvati,
  formDaDati,
  parseDatiLimitatore,
  prefillLimitatore,
} from '../src/limitatore/dati.js';

const BASE = { anno: '1975', vn: '0,7', tipo: 'progressivo' };

describe('the form of the governor calculation', () => {
  it('needs the year, the speed and the safety gear', () => {
    const { dati, errori } = parseDatiLimitatore({});
    assert.equal(dati, null);
    assert.deepEqual(errori, { anno: 'required', vn: 'required', tipo: 'required' });
    const ok = parseDatiLimitatore(BASE);
    assert.deepEqual(ok.errori, {});
    assert.deepEqual(ok.dati, {
      anno: 1975,
      vn: 0.7,
      tipo: 'progressivo',
      limitatore: null,
      fune: null,
    });
  });

  it('refuses a year after 1999: that lift is CE, its calculation is by UNI 10411-11', () => {
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '2000' }).errori.anno, 'dopo1999');
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '1999' }).errori.anno, undefined);
    // Above the field's limit too (the review of Кодаджията: "tra 1850 e 2100" pointed to another wrong year).
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '2150' }).errori.anno, 'dopo1999');
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '1849' }).errori.anno, 'range');
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '75' }).errori.anno, 'range');
    assert.equal(parseDatiLimitatore({ ...BASE, anno: '19a5' }).errori.anno, 'intero');
  });

  it('reads the speed with a comma or a point, within 0,01–20 m/s', () => {
    assert.equal(parseDatiLimitatore({ ...BASE, vn: '1.6' }).dati?.vn, 1.6);
    assert.equal(parseDatiLimitatore({ ...BASE, vn: 'uno' }).errori.vn, 'decimal');
    assert.equal(parseDatiLimitatore({ ...BASE, vn: '0' }).errori.vn, 'range');
    assert.equal(parseDatiLimitatore({ ...BASE, vn: '21' }).errori.vn, 'range');
    assert.equal(parseDatiLimitatore({ ...BASE, tipo: 'senza' }).errori.tipo, 'option');
  });

  it('takes a governor and a rope of the tables, or neither — one alone is an error', () => {
    const tabelle = parseDatiLimitatore({ ...BASE, limitatore: 'pfb-lk-250', fune: 'donati-7' });
    assert.deepEqual(tabelle.dati?.limitatore, { id: 'pfb-lk-250' });
    assert.deepEqual(tabelle.dati?.fune, { id: 'donati-7' });
    assert.equal(parseDatiLimitatore({ ...BASE, limitatore: 'pfb-r1' }).errori.fune, 'coppia');
    assert.equal(parseDatiLimitatore({ ...BASE, fune: 'donati-6' }).errori.limitatore, 'coppia');
    assert.equal(
      parseDatiLimitatore({ ...BASE, limitatore: 'pfb-x', fune: 'donati-6' }).errori.limitatore,
      'option',
    );
    // De Biase 8 mm has no breaking load in the workbook: not a choice.
    assert.equal(
      parseDatiLimitatore({ ...BASE, limitatore: 'pfb-r1', fune: 'debiase-8' }).errori.fune,
      'option',
    );
  });

  it('reads "altro" typed by hand: the force and the pulley, the diameter and the breaking load', () => {
    const { dati, errori } = parseDatiLimitatore({
      ...BASE,
      limitatore: 'altro',
      limNome: '  Montanari LV  ',
      limForza: '1.250',
      limPuleggia: '240',
      fune: 'altro',
      funeDiametro: '6,5',
      funeCarico: '24.000',
      funeTrefoli: '8',
      funeFormazione: '8 × 19 + FC',
    });
    assert.deepEqual(errori, {});
    assert.deepEqual(dati?.limitatore, {
      altro: { nome: 'Montanari LV', forza: 1250, puleggia: 240 },
    });
    assert.deepEqual(dati?.fune, {
      altro: { diametro: 6.5, carico: 24000, trefoli: 8, formazione: '8 × 19 + FC' },
    });
    const vuoto = parseDatiLimitatore({ ...BASE, limitatore: 'altro', fune: 'altro' });
    assert.deepEqual(vuoto.errori, {
      limForza: 'required',
      limPuleggia: 'required',
      funeDiametro: 'required',
      funeCarico: 'required',
    });
    const senzaFacoltativi = parseDatiLimitatore({
      ...BASE,
      limitatore: 'altro',
      limForza: '800',
      limPuleggia: '200',
      fune: 'altro',
      funeDiametro: '6',
      funeCarico: '20000',
    });
    assert.deepEqual(senzaFacoltativi.dati?.fune, {
      altro: { diametro: 6, carico: 20000, trefoli: null, formazione: null },
    });
    assert.deepEqual(senzaFacoltativi.dati?.limitatore, {
      altro: { nome: null, forza: 800, puleggia: 200 },
    });
    const sbagliati = parseDatiLimitatore({
      ...BASE,
      limitatore: 'altro',
      limForza: '1292,5',
      limPuleggia: '5',
      fune: 'altro',
      funeDiametro: '100',
      funeCarico: '0',
      funeTrefoli: '2,5',
      funeFormazione: 'x'.repeat(61),
    });
    assert.deepEqual(sbagliati.errori, {
      limForza: 'intero',
      limPuleggia: 'range',
      funeDiametro: 'range',
      funeCarico: 'range',
      funeTrefoli: 'intero',
      funeFormazione: 'tooLong',
    });
    // Fields of "altro" sent with a governor of the tables are not read.
    const tabella = parseDatiLimitatore({
      ...BASE,
      limitatore: 'pfb-r1',
      limForza: 'zzz',
      fune: 'donati-6',
    });
    assert.deepEqual(tabella.errori, {});
  });

  it('drops control, invisible and direction characters from the texts, and never reads them saved', () => {
    // U+202E (RLO) would turn the whole row "{nome} · Fad … N · puleggia D … mm" around on the page and the PDF.
    const { dati } = parseDatiLimitatore({
      ...BASE,
      limitatore: 'altro',
      limNome: '\u202eKO\u200b \u2066LV\u2069\u0007',
      limForza: '800',
      limPuleggia: '240',
      fune: 'altro',
      funeDiametro: '6',
      funeCarico: '20000',
      funeFormazione: '\ufeff6 × 19\u2028',
    });
    assert.deepEqual(dati?.limitatore, { altro: { nome: 'KO LV', forza: 800, puleggia: 240 } });
    assert.equal(dati?.fune && 'altro' in dati.fune ? dati.fune.altro.formazione : null, '6 × 19');
    const salvato = {
      anno: 1990,
      vn: 1,
      tipo: 'progressivo',
      limitatore: { altro: { nome: '\u202eKO', forza: 800, puleggia: 240 } },
      fune: { id: 'donati-6' },
    };
    assert.equal(datiSalvati(salvato), null);
  });

  it('gives the saved calculation back to the form, and the form gives it back the same', () => {
    const casi = [
      BASE,
      { ...BASE, limitatore: 'pfb-r5', fune: 'debiase-6' },
      {
        ...BASE,
        vn: '1,25',
        limitatore: 'altro',
        limNome: 'Vecchio',
        limForza: '1250',
        limPuleggia: '240,5',
        fune: 'altro',
        funeDiametro: '6,5',
        funeCarico: '24000',
        funeTrefoli: '8',
        funeFormazione: '8 × 19 + FC',
      },
    ];
    for (const body of casi) {
      const dati = parseDatiLimitatore(body).dati!;
      assert.deepEqual(parseDatiLimitatore(formDaDati(dati)).dati, dati);
      assert.deepEqual(datiSalvati(JSON.parse(JSON.stringify(dati))), dati);
    }
    assert.equal(formDaDati(parseDatiLimitatore(BASE).dati!).vn, '0,7');
  });

  it('reads with distrust: the old calculation and anything broken are no calculation', () => {
    assert.equal(
      datiSalvati({
        vn: 1.6,
        tipo: 'progressivo',
        norma: 'en81-20-2020',
        intervento: 'limitatore',
      }),
      null,
    );
    assert.equal(datiSalvati({ ...BASE, anno: 2005, vn: 1, tipo: 'progressivo' }), null);
    assert.equal(datiSalvati(null), null);
    assert.equal(
      datiSalvati({ anno: 1975, vn: 1, tipo: 'progressivo', limitatore: { id: 'x' }, fune: null }),
      null,
    );
  });

  it('proposes the year of installation and the speed of the scheda', () => {
    assert.deepEqual(prefillLimitatore({ annoInstallazione: 1972 }, { velocita: '0,70 m/s' }), {
      anno: '1972',
      vn: '0,7',
    });
    assert.deepEqual(prefillLimitatore({ annoInstallazione: null }, null), {});
    // A CE lift (after 1999) is proposed as it is: the form then says why it is not calculated here.
    assert.deepEqual(prefillLimitatore({ annoInstallazione: 2004 }, null), { anno: '2004' });
  });
});
