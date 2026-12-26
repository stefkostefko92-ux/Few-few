// "Buono di lavoro": every signature is optional and bound to what it signs — a work row signature to its row,
// a check signature to its outcome, the bottom ones to the whole sheet (rows and their signatures included);
// a signed place does not change silently, the same strokes twice are a copy, and a signature counts only
// with its seal, its strokes and the same signed content.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  improntaBuono,
  improntaVerifica,
  improntaLavoro,
  pianoFirme,
  sigilloFirma,
  statoFirme,
  type FirmaDelBuono,
} from '../src/buoni/firme.js';
import type { BuonoData } from '../src/buoni/form.js';
import { postoVerifica, postoFinale, postoLavoro, tipoPosto } from '../src/buoni/posti.js';
import { FIRME_FINALI } from '../src/buoni/voci.js';
import { improntaFirma } from '../src/interventi/sigillo.js';
import { firma, FULL, parsed } from './buoni-dati.js';

function sheet(): BuonoData {
  return parsed(FULL).data;
}

const KEY = Buffer.alloc(32, 7);

describe('buono di lavoro: signatures bound to what they sign', () => {
  it('names every place of a signature', () => {
    assert.equal(tipoPosto(postoLavoro('0a1b2c3d')), 'lavoro');
    assert.equal(tipoPosto(postoVerifica('porte')), 'verifica');
    for (const f of FIRME_FINALI) assert.equal(tipoPosto(postoFinale(f)), 'finale');
    for (const bad of ['l-XYZ', 'v-nope', 'f-custode', 'l-0a1b2c3d ', 's-0a1b2c3d', 'c-porte', 42])
      assert.equal(tipoPosto(bad), null);
  });

  it('a new row signature signs its row', () => {
    const data = sheet();
    const plan = pianoFirme({
      ambito: 'modulo',
      salvate: [],
      data,
      nuove: new Map([['l-aaaaaaaa', firma(1)]]),
      togli: new Set(),
    });
    assert.ok(plan.ok);
    assert.equal(plan.aggiungi[0]!.impronta, improntaLavoro(data.lavori[0]!));
    assert.equal(plan.aggiungi[0]!.hash, improntaFirma(firma(1)));
  });

  it('a signed row does not change silently; "Togli la firma" lets it change', () => {
    const data = sheet();
    const salvata = {
      posto: 'l-aaaaaaaa',
      hash: improntaFirma(firma(1)),
      impronta: improntaLavoro(data.lavori[0]!),
    };
    const changed = structuredClone(data);
    changed.lavori[0]!.stato = 'inCorso';
    const blocked = pianoFirme({
      ambito: 'modulo',
      salvate: [salvata],
      data: changed,
      nuove: new Map(),
      togli: new Set(),
    });
    assert.deepEqual(blocked, { ok: false, errori: { 'l-aaaaaaaa': 'modificata' } });
    const freed = pianoFirme({
      ambito: 'modulo',
      salvate: [salvata],
      data: changed,
      nuove: new Map(),
      togli: new Set(['l-aaaaaaaa']),
    });
    assert.deepEqual(freed, { ok: true, togli: ['l-aaaaaaaa'], aggiungi: [] });
    // Unchanged: nothing to do.
    assert.deepEqual(
      pianoFirme({
        ambito: 'modulo',
        salvate: [salvata],
        data,
        nuove: new Map(),
        togli: new Set(),
      }),
      { ok: true, togli: [], aggiungi: [] },
    );
  });

  it('a signed row cannot be removed, a signed check cannot change its outcome', () => {
    const data = sheet();
    const riga = { posto: 'l-aaaaaaaa', hash: 'h1', impronta: improntaLavoro(data.lavori[0]!) };
    const ctl = {
      posto: 'v-paracadute',
      hash: 'h2',
      impronta: improntaVerifica('paracadute', data.verifiche.paracadute),
    };
    const changed = structuredClone(data);
    changed.lavori.shift();
    changed.verifiche.paracadute.data = '2026-11-21';
    const plan = pianoFirme({
      ambito: 'modulo',
      salvate: [riga, ctl],
      data: changed,
      nuove: new Map(),
      togli: new Set(),
    });
    assert.deepEqual(plan, {
      ok: false,
      errori: { 'l-aaaaaaaa': 'tolta', 'v-paracadute': 'modificata' },
    });
  });

  it('the same strokes on two places are a copied signature', () => {
    const data = sheet();
    const twice = pianoFirme({
      ambito: 'modulo',
      salvate: [],
      data,
      nuove: new Map([
        ['l-aaaaaaaa', firma(1)],
        ['l-00000000', firma(1)],
      ]),
      togli: new Set(),
    });
    assert.deepEqual(twice, { ok: false, errori: { 'l-00000000': 'uguale' } });
    const again = pianoFirme({
      ambito: 'modulo',
      salvate: [
        {
          posto: 'l-aaaaaaaa',
          hash: improntaFirma(firma(1)),
          impronta: improntaLavoro(data.lavori[0]!),
        },
      ],
      data,
      nuove: new Map([['l-00000000', firma(1)]]),
      togli: new Set(),
    });
    assert.deepEqual(again, { ok: false, errori: { 'l-00000000': 'uguale' } });
  });

  it('each form touches only its own places', () => {
    const data = sheet();
    const lavoro = pianoFirme({
      ambito: 'modulo',
      salvate: [],
      data,
      nuove: new Map([['f-responsabile', firma(1)]]),
      togli: new Set(),
    });
    assert.deepEqual(lavoro, { ok: true, togli: [], aggiungi: [] });
    const finali = pianoFirme({
      ambito: 'finali',
      salvate: [],
      data,
      nuove: new Map([
        ['l-aaaaaaaa', firma(1)],
        ['f-responsabile', firma(2)],
      ]),
      togli: new Set(),
    });
    assert.ok(finali.ok);
    assert.deepEqual(
      finali.aggiungi.map((f) => f.posto),
      ['f-responsabile'],
    );
  });

  it('the bottom signatures sign the whole sheet, row signatures included', () => {
    const data = sheet();
    const rowSig = {
      posto: 'l-aaaaaaaa',
      hash: improntaFirma(firma(1)),
      impronta: improntaLavoro(data.lavori[0]!),
    };
    const plan = pianoFirme({
      ambito: 'finali',
      salvate: [rowSig],
      data,
      nuove: new Map([['f-committente', firma(2)]]),
      togli: new Set(),
    });
    assert.ok(plan.ok);
    const whole = improntaBuono(data, [rowSig]);
    assert.equal(plan.aggiungi[0]!.impronta, whole);
    // Anything written, and any row signature, changes what the bottom signatures signed.
    const other = structuredClone(data);
    other.tecnici = 'Bianchi';
    assert.notEqual(improntaBuono(other, [rowSig]), whole);
    assert.notEqual(improntaBuono(data, []), whole);
    // The bottom signatures themselves are not part of it.
    assert.equal(improntaBuono(data, [rowSig, { posto: 'f-committente', hash: 'x' }]), whole);
  });

  it('a signature is valid only with its seal, its strokes and the same signed content', () => {
    const data = sheet();
    const firmatoAt = new Date('2026-11-16T09:00:00.000Z');
    const base = {
      buonoId: 'cbuono00000000000000000001',
      posto: 'l-aaaaaaaa',
      hash: improntaFirma(firma(1)),
      impronta: improntaLavoro(data.lavori[0]!),
      firmatoAt,
      firmatoDaId: 'cuser',
      tratti: firma(1),
    };
    const ok: FirmaDelBuono = { ...base, sigillo: sigilloFirma(KEY, base) };
    assert.equal(statoFirme(KEY, data, [ok]).get('l-aaaaaaaa')!.valida, true);

    const otherKey = statoFirme(Buffer.alloc(32, 8), data, [ok]).get('l-aaaaaaaa')!;
    assert.equal(otherKey.valida, false);
    const moved = statoFirme(KEY, data, [{ ...ok, buonoId: 'cbuono00000000000000000002' }]);
    assert.equal(moved.get('l-aaaaaaaa')!.valida, false);
    const strokes = statoFirme(KEY, data, [{ ...ok, tratti: firma(9) }]);
    assert.equal(strokes.get('l-aaaaaaaa')!.valida, false);
    const changed = structuredClone(data);
    changed.lavori[0]!.data = '2026-11-17';
    assert.equal(statoFirme(KEY, changed, [ok]).get('l-aaaaaaaa')!.valida, false);
    const garbage = statoFirme(KEY, data, [{ ...ok, sigillo: 'zz' }]);
    assert.equal(garbage.get('l-aaaaaaaa')!.valida, false);
  });

  it('keeps its canon (v2): the fingerprints and the seal of a fixed signature never move', () => {
    // A change here invalidates every signature already in the database: a new canon needs a new label ("v3")
    // and the old one kept for checking — never an edit of these values.
    assert.equal(
      improntaLavoro({
        id: 'aaaaaaaa',
        parte: 'quadro',
        descrizione: 'Smontaggio del quadro esistente',
        stato: 'fatto',
        data: '2026-11-16',
      }),
      '195eddd69eac9d0feb8836419a4c7576d0e3011e172aebe1565a8f97fa3c7dfb',
    );
    assert.equal(
      improntaVerifica('paracadute', { esito: 'negativo', data: '2026-11-20' }),
      'd1544c18c8f3946bba28054f4fc7fece0fda1f3262f99e845db049870d03df02',
    );
    assert.equal(
      sigilloFirma(KEY, {
        buonoId: 'cbuono00000000000000000001',
        posto: 'l-aaaaaaaa',
        hash: 'a'.repeat(64),
        impronta: 'b'.repeat(64),
        firmatoAt: new Date('2026-11-16T09:00:00.000Z'),
        firmatoDaId: 'cuser',
      }),
      '10214c929aca15fe77f3abcba8557921849dbc6db86356c220fbc5f23da969ea',
    );
  });
});
