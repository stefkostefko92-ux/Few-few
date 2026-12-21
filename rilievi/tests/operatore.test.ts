import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { translatorFor } from '../src/i18n.js';
import { moduliDopo } from '../src/ordini/form.js';
import { SG } from '../src/ordini/moduli.js';
import { slotAperto, SLOTS } from '../src/ordini/registry.js';
import { activeFields, fieldByKey } from '../src/schede/fields.js';
import { SEZIONE_SERRATURE } from '../src/schede/fields-serrature.js';
import { parseScheda } from '../src/schede/validation.js';

const minimal = { data: '2026-10-12', matricola: '33871' };
/** The one 2SG form on the page, as the browser sends it. */
const so = { 'so-_': '1', 'so-ordNo': '78', 'so-semiautomatico': 'si' };
/** The suspensions' own form the page had until 7.1 (`sg-`): nobody reads it any more. */
const sg = { 'sg-_': '1', 'sg-ordNo': '77', 'sg-sogliaH90': 'si' };
const ordine2sg = { operatoreOrdine: 'si', operatoreModulo: 'MODULO_2SG' };
const valoriSo = { modulo: SG.id, valori: { ordNo: '78', semiautomatico: true } };

/**
 * The owner, 19 December 2026: "Modifica modulo ordine operatore e sospensioni. Inserire la scelta nella
 * parte iniziale e compilare un modulo unico per 2sg e non 2 moduli separati, se si cambia operatore e
 * sospensioni." His choice: the two questions first, then ONE "Vuoi compilare il modulo d'ordine?" →
 * "2SG / Altro" and one 2SG sheet under it; the suspensions no longer open the sheet by themselves.
 */
describe('one 2SG order form for the operator and the suspensions (the owner, 19 December 2026)', () => {
  it('asks what changes first, then the one order form, the sheet under it, then the locks', () => {
    assert.deepEqual(
      SEZIONE_SERRATURE.fields.map((f) => f.key),
      [
        'sospensioni',
        'sospensioniNumero',
        'operatore',
        'operatoreOrdine',
        'operatoreModulo',
        'operatoreModuloAltro',
        'serrature',
        'serratureNumero',
        'serratureTipo',
        'pattinoRetrattile',
        'pattinoRetrattileTipo',
        'contattiAntine',
        'bloccaPortineDaInstallare',
        'serratureNote',
      ],
    );
    // The sheet stands after the choice and the "Altro" field, before the locks.
    assert.deepEqual(
      [...moduliDopo(SEZIONE_SERRATURE.fields)],
      [['operatoreModuloAltro', ['operatoreModulo']]],
    );
    assert.equal(fieldByKey('sospensioni')?.modulo, undefined, 'the suspensions open no sheet');
    assert.equal(fieldByKey('operatoreModulo')?.modulo, 'ordineSospensioni');
    const t = translatorFor('it');
    assert.equal(t('scheda.question.sospensioni'), 'Sospensioni da cambiare?');
    assert.equal(t('scheda.question.operatore'), 'Vuoi cambiare operatore?');
    assert.equal(t('scheda.question.operatoreOrdine'), "Vuoi compilare il modulo d'ordine?");
    assert.equal(t('scheda.field.operatoreOrdine'), "Modulo d'ordine operatore e sospensioni");
    assert.equal(t('scheda.option.operatoreModulo.MODULO_2SG'), '2SG');
    assert.equal(t('scheda.option.operatoreModulo.ALTRO'), 'Altro');
  });

  it('asks for the order form when the operator or the suspensions change — one question for both', () => {
    const shown = (porte: string, values: Record<string, unknown>) =>
      activeFields((key) => ({ tipoPorte: [porte], ...values })[key]);
    // Automatic doors: either "Sì" is enough.
    const auto = (v: Record<string, unknown>) => shown('AUTOMATICHE', v);
    assert.ok(auto({ sospensioni: 'si' }).has('operatoreOrdine'));
    assert.ok(auto({ operatore: 'si' }).has('operatoreOrdine'));
    assert.ok(auto({ sospensioni: 'si', operatore: 'si' }).has('operatoreOrdine'));
    assert.ok(!auto({ sospensioni: 'no', operatore: 'no' }).has('operatoreOrdine'));
    assert.ok(!auto({}).has('operatoreOrdine'));
    assert.ok(auto({ sospensioni: 'si', operatoreOrdine: 'si' }).has('operatoreModulo'));
    assert.ok(!auto({ sospensioni: 'si', operatoreOrdine: 'no' }).has('operatoreModulo'));
    // Semi-automatic doors: no suspensions, only the operator asks (a forged "Sì" is not counted).
    const semi = (v: Record<string, unknown>) => shown('SEMIAUTOMATICHE', v);
    assert.ok(!semi({ sospensioni: 'si' }).has('sospensioni'));
    assert.ok(!semi({ sospensioni: 'si' }).has('operatoreOrdine'));
    assert.ok(semi({ operatore: 'si' }).has('operatoreOrdine'));
    assert.ok(!semi({ operatore: 'no' }).has('operatoreOrdine'));
    // "Altro": which one, by hand.
    assert.ok(!semi({ operatore: 'si', ...ordine2sg }).has('operatoreModuloAltro'));
    assert.ok(
      semi({ operatore: 'si', ...ordine2sg, operatoreModulo: 'ALTRO' }).has('operatoreModuloAltro'),
    );
  });

  it('has one slot for the 2SG sheet, opened by "2SG", with one PDF', () => {
    const slots = SLOTS.filter((s) => s.column === 'ordineSospensioni');
    assert.equal(slots.length, 1);
    const [slot] = slots;
    assert.deepEqual(
      [slot?.prefix, slot?.question, slot?.apertura, slot?.path, slot?.modulo.id],
      ['so', 'operatoreModulo', { valore: 'MODULO_2SG', anche: [] }, 'ordine-2sg', SG.id],
    );
    assert.ok(!SLOTS.some((s) => s.prefix === ('sg' as string)));
    assert.ok(!SLOTS.some((s) => 'cede' in s), 'no slot gives way to another');
  });

  it('opens the sheet with the suspensions, the operator or both — only on "2SG"', () => {
    const auto = { ...minimal, ...so, tipoPorte: 'AUTOMATICHE' };
    for (const domanda of [
      { sospensioni: 'si' },
      { operatore: 'si' },
      { sospensioni: 'si', operatore: 'si' },
      { sospensioni: 'si', operatore: 'no' },
      { sospensioni: 'no', operatore: 'si' },
    ]) {
      const r = parseScheda({ ...auto, ...domanda, ...ordine2sg });
      assert.ok(r.ok, JSON.stringify(domanda));
      assert.deepEqual(
        r.ok && [r.data.operatoreOrdine, r.data.operatoreModulo],
        [true, 'MODULO_2SG'],
        JSON.stringify(domanda),
      );
      assert.deepEqual(r.ok && r.data.ordineSospensioni, valoriSo, JSON.stringify(domanda));
    }
    const sospensioni = parseScheda({
      ...auto,
      sospensioni: 'si',
      sospensioniNumero: '6',
      ...ordine2sg,
    });
    assert.deepEqual(
      sospensioni.ok && [
        sospensioni.data.sospensioni,
        sospensioni.data.sospensioniNumero,
        sospensioni.data.operatore,
      ],
      [true, 6, null],
    );
    // "Sì" to the suspensions alone no longer opens it; no form, or another one: no sheet.
    for (const altro of [
      { sospensioni: 'si' },
      { sospensioni: 'si', operatoreOrdine: 'no' },
      { sospensioni: 'si', ...ordine2sg, operatoreModulo: 'ALTRO', operatoreModuloAltro: 'Wittur' },
      { operatore: 'si', operatoreOrdine: 'no' },
      { sospensioni: 'no', operatore: 'no', ...ordine2sg },
    ]) {
      const r = parseScheda({ ...auto, ...altro });
      assert.ok(r.ok, JSON.stringify(altro));
      assert.equal(r.ok && r.data.ordineSospensioni, null, JSON.stringify(altro));
    }
    const neither = parseScheda({ ...auto, sospensioni: 'no', operatore: 'no', ...ordine2sg });
    assert.deepEqual(
      neither.ok && [neither.data.operatoreOrdine, neither.data.operatoreModulo],
      [null, null],
      'the order form goes with a "Sì"',
    );
    const altro = parseScheda({
      ...auto,
      sospensioni: 'si',
      ...ordine2sg,
      operatoreModulo: 'ALTRO',
      operatoreModuloAltro: ' Wittur ',
    });
    assert.deepEqual(altro.ok && [altro.data.operatoreModulo, altro.data.operatoreModuloAltro], [
      'ALTRO',
      'Wittur',
    ]);
  });

  it('reads only the one form: the old suspensions’ form of a page left open is ignored', () => {
    const auto = { ...minimal, tipoPorte: 'AUTOMATICHE', sospensioni: 'si', ...ordine2sg };
    const both = parseScheda({ ...auto, ...sg, ...so });
    assert.deepEqual(both.ok && both.data.ordineSospensioni, valoriSo);
    const soloSg = parseScheda({ ...auto, ...sg });
    assert.ok(soloSg.ok);
    assert.deepEqual(
      soloSg.ok && soloSg.data.ordineSospensioni,
      { modulo: SG.id, valori: {} },
      'nothing of the sg- fields is kept',
    );
  });

  it('semi-automatic doors: the operator only; manual doors: none of it', () => {
    const semi = { ...minimal, ...so, tipoPorte: 'SEMIAUTOMATICHE' };
    const r = parseScheda({ ...semi, sospensioni: 'si', operatore: 'si', ...ordine2sg });
    assert.deepEqual(r.ok && [r.data.sospensioni, r.data.operatore, r.data.ordineSospensioni], [
      null,
      true,
      valoriSo,
    ]);
    const forged = parseScheda({ ...semi, sospensioni: 'si', ...ordine2sg });
    assert.deepEqual(
      forged.ok && [forged.data.operatoreOrdine, forged.data.ordineSospensioni],
      [null, null],
      'a forged "Sì" to the hidden suspensions opens nothing',
    );
    const manual = parseScheda({
      ...semi,
      tipoPorte: 'MANUALI',
      sospensioni: 'si',
      operatore: 'si',
      ...ordine2sg,
    });
    assert.deepEqual(
      manual.ok && [
        manual.data.sospensioni,
        manual.data.operatore,
        manual.data.operatoreOrdine,
        manual.data.ordineSospensioni,
      ],
      [null, null, null, null],
    );
    const option = parseScheda({ ...semi, operatore: 'si', ...ordine2sg, operatoreModulo: 'OTIS' });
    assert.equal(!option.ok && option.errors.operatoreModulo, 'option');
  });

  it('a saved card: the sheet is open on "2SG" after either "Sì"', () => {
    const slot = SLOTS.find((s) => s.column === 'ordineSospensioni')!;
    const saved = (values: Record<string, unknown>) => {
      const all: Record<string, unknown> = { tipoPorte: ['AUTOMATICHE'], ...values };
      return slotAperto(
        slot,
        activeFields((k) => all[k]),
        (k) => all[k],
      );
    };
    const ordine = { operatoreOrdine: true, operatoreModulo: 'MODULO_2SG' };
    assert.equal(saved({ sospensioni: true, ...ordine }), true);
    assert.equal(saved({ operatore: true, ...ordine }), true);
    assert.equal(saved({ sospensioni: true, operatore: true, ...ordine }), true);
    assert.equal(saved({ sospensioni: true }), false, 'the suspensions alone: closed');
    assert.equal(saved({ sospensioni: true, ...ordine, operatoreModulo: 'ALTRO' }), false);
    assert.equal(saved({ sospensioni: false, operatore: false, ...ordine }), false);
  });
});
