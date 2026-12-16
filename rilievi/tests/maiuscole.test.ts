// "Only capital letters" on a scheda (the owner, 16 December 2026 — "дай възможност при създаване на scheda
// най-отгоре с чекбокс да може да се избере да се пише само с главни букви"): a tick at the top of the form, kept
// with the scheda. Ticked, the server turns into capitals every text of the scheda (its text fields and notes, the
// text columns of the old push-button measures) and of the order modules filled in it — never a choice, a yes/no,
// a number, a date or an e-mail address — also without JavaScript. Not ticked, nothing changes.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyFormValues } from '../src/schede/format.js';
import { inMaiuscolo, MAIUSCOLE_KEY, vuoleMaiuscole } from '../src/schede/maiuscole.js';
import { formValuesFromBody, parseScheda } from '../src/schede/validation.js';

const BODY = {
  [MAIUSCOLE_KEY]: '1',
  data: '2026-12-16',
  indirizzo: 'via Garibaldi 12, Milano — scala più alta',
  matricola: 'mi 4521a',
  noteImpianto: 'locale macchina al quinto piano',
  tipoImpianto: 'ELETTRICO',
  arganoPreventivo: 'no',
  arganoTipo: 'sassi mf48 2:1',
  fermate: '3',
  bottoniereMisure: 'si',
  'mb-1-piano': 'terra',
  'mb-1-lunghezzaMm': '120,5',
  'om-argano': 'montanari m65',
  'om-email': 'ufficio@ascensori-esempio.it',
  'om-controllo': 'plc',
  'om-marcaOpA': 'SELCOM',
};

describe('only capital letters on a scheda', () => {
  it('is wanted only when the tick is sent', () => {
    assert.equal(vuoleMaiuscole(BODY), true);
    assert.equal(vuoleMaiuscole({ ...BODY, [MAIUSCOLE_KEY]: '' }), false);
    assert.equal(vuoleMaiuscole({}), false);
    assert.equal(vuoleMaiuscole({ [MAIUSCOLE_KEY]: ['1', '1'] }), false);
  });

  it('turns every text of the scheda and of its modules into capitals, accents included', () => {
    const out = inMaiuscolo(BODY);
    assert.equal(out.indirizzo, 'VIA GARIBALDI 12, MILANO — SCALA PIÙ ALTA');
    assert.equal(out.matricola, 'MI 4521A');
    assert.equal(out.noteImpianto, 'LOCALE MACCHINA AL QUINTO PIANO');
    assert.equal(out.arganoTipo, 'SASSI MF48 2:1');
    assert.equal(out['mb-1-piano'], 'TERRA');
    assert.equal(out['om-argano'], 'MONTANARI M65');
  });

  it('never touches a choice, a yes/no, a number, a date or an e-mail address', () => {
    const out = inMaiuscolo(BODY);
    for (const key of [
      'data',
      'tipoImpianto',
      'arganoPreventivo',
      'fermate',
      'bottoniereMisure',
      'mb-1-lunghezzaMm',
      'om-email',
      'om-controllo',
      'om-marcaOpA',
    ] as const)
      assert.equal(out[key], BODY[key], key);
  });

  it('leaves the sent form as it is without the tick', () => {
    const body = { ...BODY, [MAIUSCOLE_KEY]: '' };
    assert.deepEqual(inMaiuscolo(body), body);
  });

  it('is kept with the scheda and comes back in the form', () => {
    const ticked = parseScheda(inMaiuscolo(BODY));
    assert.ok(ticked.ok, JSON.stringify(ticked.ok ? null : ticked.errors));
    assert.equal(ticked.data.maiuscole, true);
    assert.equal(ticked.data.indirizzo, 'VIA GARIBALDI 12, MILANO — SCALA PIÙ ALTA');
    const plain = parseScheda({ ...BODY, [MAIUSCOLE_KEY]: '' });
    assert.ok(plain.ok);
    assert.equal(plain.data.maiuscole, false);
    assert.equal(plain.data.indirizzo, BODY.indirizzo);
    assert.equal(formValuesFromBody(BODY)[MAIUSCOLE_KEY], '1');
    assert.equal(formValuesFromBody({})[MAIUSCOLE_KEY], '');
    assert.equal(emptyFormValues('2026-12-16')[MAIUSCOLE_KEY], '');
  });
});
