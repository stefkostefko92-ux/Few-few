// A text cut to the room of an order-module field (the owner, 16 December 2026 — "tipo di argano: perché a volte non
// escono tutte le lettere e i numeri"): MoviLift's "Argano" has room for 11 characters, "Tipo argano esistente" for
// 120, and the fill cuts the text to the field. When a module field holds the beginning of a longer text of its link,
// the form says so under it (views/schede/_modulo.ejs; live — public/js/taglio.js) — also on a saved scheda reopened,
// also without JavaScript. Its own text, or a text that fits, says nothing.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { tagliatiDi } from '../src/ordini/collegati.js';

const BASE = {
  arganoPreventivo: 'no',
  arganoTipo: 'Sassi MF48 2:1 con encoder',
  quadroMarca: 'MOVILIFT',
  quadroOrdine: 'si',
};

describe('a text cut to the field of a module', () => {
  it('is found where the module field holds the beginning of a longer linked text', () => {
    const tagliati = tagliatiDi({ ...BASE, 'om-argano': 'Sassi MF48' });
    assert.deepEqual(tagliati.get('om-argano'), { max: 11, testo: 'Sassi MF48 2:1 con encoder' });
  });

  it('is found in capitals too (the "only capital letters" tick)', () => {
    const tagliati = tagliatiDi({
      ...BASE,
      arganoTipo: 'SASSI MF48 2:1 CON ENCODER',
      'om-argano': 'SASSI MF48',
    });
    assert.equal(tagliati.get('om-argano')?.max, 11);
  });

  it('says nothing for a text written in the module or a text that fits', () => {
    assert.equal(tagliatiDi({ ...BASE, 'om-argano': 'MF48 2:1' }).size, 0);
    assert.equal(
      tagliatiDi({ ...BASE, arganoTipo: 'Sassi MF48', 'om-argano': 'Sassi MF48' }).size,
      0,
    );
    assert.equal(tagliatiDi({ ...BASE, 'om-argano': '' }).size, 0);
  });

  it('says nothing for a module that is not open', () => {
    assert.equal(tagliatiDi({ ...BASE, quadroOrdine: 'no', 'om-argano': 'Sassi MF48' }).size, 0);
  });
});
