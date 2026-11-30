// "Buono di lavoro", redone from scratch (the owner, 30 November 2026 — "nothing in common with what it is now",
// his choice: "Lavori, materiali, verifiche nostre"): the site, the work part by part (as many rows as needed,
// each with its state, day and an optional signature), the materials, our checks before handing the lift back,
// safety and interruptions, times and team, and two signatures at the bottom. Every signature is optional and
// bound to what it signs: a work row to its row, a check to its outcome, the bottom ones to the whole sheet.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formValuesDaBuono,
  formValuesDalBody,
  indiciRighe,
  valoriDaScheda,
} from '../src/buoni/form-valori.js';
import { lavoriSalvati, materialiSalvati, verificheSalvate } from '../src/buoni/dati.js';
import { MAX_LAVORI, MAX_MATERIALI, VERIFICHE } from '../src/buoni/voci.js';
import { translatorFor } from '../src/i18n.js';
import { errors, firma, FULL, json, parsed } from './buoni-dati.js';

describe('buono di lavoro: the form', () => {
  it('reads an empty form as an empty sheet: no rows, every check without outcome', () => {
    const { data, firme } = parsed({});
    assert.equal(data.numero, null);
    assert.equal(data.pos, null);
    assert.deepEqual(data.lavori, []);
    assert.deepEqual(data.materiali, []);
    assert.equal(Object.keys(data.verifiche).length, VERIFICHE.length);
    for (const key of VERIFICHE) assert.deepEqual(data.verifiche[key], { esito: null, data: null });
    assert.equal(firme.nuove.size, 0);
  });

  it('reads every part of the sheet', () => {
    const { data } = parsed(FULL);
    assert.equal(data.committente, 'Condominio Via Roma 1');
    assert.equal(data.riferimento, 'Ordine 4512');
    assert.equal(data.pos, true);
    assert.equal(data.inizioOra, '08:00');
    assert.equal(data.interruzioni, 'Fermo il 20/11 per mancanza materiale');
    assert.deepEqual(data.verifiche.paracadute, { esito: 'negativo', data: '2026-11-20' });
    // Rows by their place in the form; the gaps are not rows; the new work row gets a new id.
    assert.deepEqual(data.lavori, [
      {
        id: 'aaaaaaaa',
        parte: 'quadro',
        descrizione: 'Smontaggio del quadro esistente',
        stato: 'fatto',
        data: '2026-11-16',
      },
      {
        id: '00000000',
        parte: null,
        descrizione: 'Montaggio del quadro nuovo',
        stato: null,
        data: null,
      },
    ]);
    assert.deepEqual(data.materiali, [
      { descrizione: 'Quadro di manovra VVVF', quantita: '1', fornitore: 'Fornitore Uno' },
      { descrizione: 'Cavo flessibile 24 poli', quantita: null, fornitore: null },
    ]);
  });

  it('has our own words for every choice, and none of the paper sheet it replaced', () => {
    const t = translatorFor('it');
    const testi = JSON.stringify([t('buoni.sezione'), t('buoni.campo'), t('buoni.verifica')]);
    for (const old of [
      'Sequenze di lavoro',
      'Resoconto attività',
      'Geometra',
      'Capo Officina',
      'Custode',
      'extra-corsa',
      'NON OK',
      'Far firmare',
    ])
      assert.equal(testi.toLowerCase().includes(old.toLowerCase()), false, old);
  });

  it('keeps a work row id only once and only in its shape', () => {
    const { data } = parsed({
      'lav-0-id': 'abcdef01',
      'lav-0-descrizione': 'a',
      'lav-1-id': 'abcdef01',
      'lav-1-descrizione': 'b',
      'lav-2-id': 'NOT-AN-ID',
      'lav-2-descrizione': 'c',
    });
    const got = data.lavori.map((r) => r.id);
    assert.equal(got[0], 'abcdef01');
    assert.equal(new Set(got).size, 3);
    assert.ok(got.every((id) => /^[0-9a-f]{8}$/.test(id)));
  });

  it('asks for the description of a row that says anything else', () => {
    assert.equal(errors({ 'lav-0-stato': 'fatto' })['lav-0-descrizione'], 'required');
    assert.equal(errors({ 'lav-3-firma': json(firma(1)) })['lav-3-descrizione'], 'required');
    assert.equal(errors({ 'mat-1-quantita': '2' })['mat-1-descrizione'], 'required');
  });

  it('refuses more rows than the sheet holds', () => {
    const body: Record<string, string> = {};
    for (let i = 0; i <= MAX_LAVORI; i += 1) body[`lav-${i}-descrizione`] = `lavoro ${i}`;
    for (let i = 0; i <= MAX_MATERIALI; i += 1) body[`mat-${i}-descrizione`] = `materiale ${i}`;
    const e = errors(body);
    assert.equal(e.lavori, 'range');
    assert.equal(e.materiali, 'range');
  });

  it('checks days, hours, choices and lengths', () => {
    assert.equal(errors({ inizioPrevisto: '2026-02-31' }).inizioPrevisto, 'invalidDate');
    assert.equal(
      errors({ 'lav-0-descrizione': 'x', 'lav-0-data': 'ieri' })['lav-0-data'],
      'invalidDate',
    );
    assert.equal(errors({ inizioLavori: '2026-11-16', inizioOra: '25:00' }).inizioOra, 'invalid');
    assert.equal(errors({ fineOra: '10:00' }).fineLavori, 'required');
    assert.equal(errors({ 'ver-porte-esito': 'forse' })['ver-porte-esito'], 'option');
    assert.equal(
      errors({ 'lav-0-descrizione': 'x', 'lav-0-stato': 'quasi' })['lav-0-stato'],
      'option',
    );
    assert.equal(
      errors({ 'lav-0-descrizione': 'x', 'lav-0-parte': 'tetto' })['lav-0-parte'],
      'option',
    );
    assert.equal(errors({ pos: 'boh' }).pos, 'option');
    assert.equal(errors({ responsabile: 'x'.repeat(81) }).responsabile, 'tooLong');
    assert.equal(errors({ 'lav-0-descrizione': 'x'.repeat(301) })['lav-0-descrizione'], 'tooLong');
    assert.equal(
      errors({ 'mat-0-descrizione': 'x', 'mat-0-quantita': 'x'.repeat(21) })['mat-0-quantita'],
      'tooLong',
    );
    assert.equal(errors({ committente: ['a', 'b'] }).committente, 'invalid');
  });

  it('does not let the end come before the start', () => {
    assert.equal(
      errors({ inizioPrevisto: '2026-11-16', finePrevista: '2026-11-15' }).finePrevista,
      'range',
    );
    assert.equal(
      errors({
        inizioLavori: '2026-11-16',
        inizioOra: '10:00',
        fineLavori: '2026-11-16',
        fineOra: '09:00',
      }).fineLavori,
      'range',
    );
    // The same day without hours is fine.
    parsed({ inizioLavori: '2026-11-16', fineLavori: '2026-11-16' });
  });

  it('reads the signatures sent with the work rows and the checks, by their place', () => {
    const { firme, campi } = parsed({
      'lav-0-id': 'aaaaaaaa',
      'lav-0-descrizione': 'x',
      'lav-0-stato': 'fatto',
      'lav-0-firma': json(firma(1)),
      'ver-porte-esito': 'positivo',
      'ver-porte-firma': json(firma(2)),
      togli: ['v-paracadute', 'f-committente', 'junk'],
    });
    assert.deepEqual([...firme.nuove.keys()], ['l-aaaaaaaa', 'v-porte']);
    assert.deepEqual([...firme.togli], ['v-paracadute']);
    assert.equal(campi.get('l-aaaaaaaa'), 'lav-0-firma');
    assert.equal(campi.get('v-porte'), 'ver-porte-firma');
  });

  it('refuses a forged signature, a work row signed without its state and a check without outcome', () => {
    assert.equal(
      errors({ 'lav-0-descrizione': 'x', 'lav-0-firma': '{"s":[[1]]}' })['lav-0-firma'],
      'invalid',
    );
    assert.equal(
      errors({ 'lav-0-descrizione': 'x', 'lav-0-firma': json(firma(1)) })['lav-0-stato'],
      'required',
    );
    assert.equal(
      errors({ 'ver-paracadute-firma': json(firma(1)) })['ver-paracadute-esito'],
      'required',
    );
  });

  it('gives the saved sheet back to the form, and the form back after an error', () => {
    const { data } = parsed(FULL);
    const values = formValuesDaBuono(data);
    assert.equal(values.pos, 'si');
    assert.equal(values['lav-1-descrizione'], 'Montaggio del quadro nuovo');
    assert.equal(values['mat-1-descrizione'], 'Cavo flessibile 24 poli');
    assert.deepEqual(indiciRighe(values, 'lav'), [0, 1]);
    assert.deepEqual(indiciRighe(values, 'mat'), [0, 1]);
    const again = parsed(values);
    assert.deepEqual(again.data, data);
    const back = formValuesDalBody({ ...FULL, extra: 'x', 'lav-5-firma': json(firma(3)) });
    assert.equal(back.extra, undefined);
    assert.equal(back['lav-5-firma'], json(firma(3)));
    assert.deepEqual(indiciRighe(back, 'lav'), [0, 2, 5]);
    assert.deepEqual(indiciRighe(back, 'mat'), [0, 3]);
  });

  it('reads the saved rows with distrust', () => {
    assert.deepEqual(
      lavoriSalvati([
        { id: 'aaaaaaaa', parte: 'cabina', descrizione: 'ok', stato: 'fatto', data: null },
        { id: 'aaaaaaaa', parte: null, descrizione: 'repeated id', stato: null, data: null },
        { id: 'bbbbbbbb', parte: 'tetto', descrizione: 'x', stato: null, data: null },
        { id: 'cccccccc', parte: null, descrizione: 'x', stato: null, data: null, extra: 1 },
        'broken',
      ]).map((l) => l.descrizione),
      ['ok'],
    );
    assert.deepEqual(materialiSalvati({ descrizione: 'x' }), []);
    assert.deepEqual(verificheSalvate({ porte: { esito: 'ok', data: null } }).porte, {
      esito: null,
      data: null,
    });
  });

  it('fills a new sheet from the scheda: number, matricola, address and the works it says, to do', () => {
    const values = valoriDaScheda({
      indirizzo: 'Via Roma 1, Milano',
      matricola: 'MI 1',
      buonoLavoro: '118',
      tipoImpianto: ['ELETTRICO'],
      quadroSostituire: true,
      bottoniereSostituire: true,
    });
    assert.equal(values.numero, '118');
    assert.equal(values.matricola, 'MI 1');
    assert.equal(values.indirizzo, 'Via Roma 1, Milano');
    assert.equal(values['lav-0-descrizione'], 'Sostituzione del quadro di manovra');
    assert.equal(values['lav-0-stato'], 'daFare');
    assert.equal(values['lav-1-descrizione'], 'Sostituzione delle bottoniere');
    const empty = valoriDaScheda({ indirizzo: null, matricola: null, buonoLavoro: null });
    assert.deepEqual(indiciRighe(empty, 'lav'), []);
  });
});
