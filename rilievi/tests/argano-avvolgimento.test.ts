// The wrap angle of the traction sheave with the machine on top and a diverter pulley (the client's
// workbook "Calcolo avvolgimento frizione MA", sheet "Macchina in alto"; the owner, 19 December 2026 —
// "Остави arcotangente и замени 3.14 с π"): B = calata − r1 − r2, α = π − atan(B/A) + atan((r1 − r2)/L)
// with L = √(A² + B²), then α · 180/π. The expected numbers were worked out apart from the code (Python,
// math.atan); against the workbook only π changes, so the result is within a hundredth of a degree.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  angoloDaQuote,
  avvisiPulegge,
  calcolaAvvolgimento,
  MINIMO_D_SU_D,
} from '../src/argano/avvolgimento.js';

const vicino = (attuale: number, atteso: number, tolleranza: number, nome: string) =>
  assert.ok(Math.abs(attuale - atteso) <= tolleranza, `${nome}: ${attuale} instead of ${atteso}`);

describe('the wrap angle from the quotes', () => {
  it('gives the example of the workbook with π in place of 3,14', () => {
    const r = calcolaAvvolgimento({ a: 1042, calata: 710, d1: 520, d2: 450 })!;
    assert.equal(r.b, 225);
    assert.equal(r.r1, 260);
    assert.equal(r.r2, 225);
    vicino(r.radianti, 2.9617476455735057, 1e-12, 'radians');
    vicino(r.gradi, 169.69564007417026, 1e-9, 'degrees');
    // The workbook (3,14 in the sum and in the conversion) says 169,69041355320644°.
    vicino(r.gradi, 169.69041355320644, 0.01, 'workbook');
  });

  it('gives the same numbers as the formula worked out apart, case by case', () => {
    const casi: Array<[number, number, number, number, number]> = [
      [600, 820, 560, 250, 157.3245732356979],
      [400, 900, 640, 300, 149.07406977278967],
      [1500, 700, 400, 400, 168.6900675259798],
      [940, 820, 550, 500, 164.03018503000897],
    ];
    for (const [a, calata, d1, d2, gradi] of casi)
      vicino(calcolaAvvolgimento({ a, calata, d1, d2 })!.gradi, gradi, 1e-9, `${a}/${calata}`);
  });

  it('goes over 180° when the diverter pulls the rope under the traction sheave', () => {
    const r = calcolaAvvolgimento({ a: 900, calata: 450, d1: 520, d2: 450 })!;
    assert.equal(r.b, -35);
    vicino(r.gradi, 184.4524135019567, 1e-9, 'B below zero');
  });

  it('has no answer when the two pulleys cannot share a rope', () => {
    // r1 − r2 = 500 mm, the centres 100 mm apart: there is no tangent between them.
    assert.equal(calcolaAvvolgimento({ a: 100, calata: 1100, d1: 1200, d2: 200 }), null);
    assert.equal(calcolaAvvolgimento({ a: 0, calata: 710, d1: 520, d2: 450 }), null);
  });

  it('keeps two decimals for the angle that the traction check uses', () => {
    assert.equal(angoloDaQuote({ a: 1042, calata: 710, d1: 520, d2: 450 }), 169.7);
    assert.equal(angoloDaQuote({ a: 600, calata: 820, d1: 560, d2: 250 }), 157.32);
    assert.equal(angoloDaQuote({ a: 100, calata: 1100, d1: 1200, d2: 200 }), null);
  });
});

describe('the pulleys and the rope', () => {
  it('warns when a pulley is under 40 times the rope diameter', () => {
    assert.equal(MINIMO_D_SU_D, 40);
    // Ropes of 11 mm: the smallest pulley allowed is 440 mm.
    assert.deepEqual(avvisiPulegge({ d1: 430, d2: 500, d: 11 }), [
      { puleggia: 'trazione', diametro: 430, minimo: 440 },
    ]);
    assert.deepEqual(avvisiPulegge({ d1: 440, d2: 400, d: 11 }), [
      { puleggia: 'rinvio', diametro: 400, minimo: 440 },
    ]);
    assert.deepEqual(avvisiPulegge({ d1: 520, d2: 450, d: 11 }), []);
  });

  it('says nothing without the rope or without a pulley', () => {
    assert.deepEqual(avvisiPulegge({ d1: 300, d2: 300, d: null }), []);
    assert.deepEqual(avvisiPulegge({ d1: null, d2: 300, d: 11 }), [
      { puleggia: 'rinvio', diametro: 300, minimo: 440 },
    ]);
  });
});
