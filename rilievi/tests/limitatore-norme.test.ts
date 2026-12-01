// The governor calculation by the standard of the final inspection (the owner, 30 November 2026 — the note
// «Paracadute e intervento limitatore in base al collaudo» and the sheet «Limitatore» of RT-E 1.36; the scope is
// the workbook's: lifts inspected up to 1999, UNI 10411-1:2024; "Cosa si modifica" is gone — the limits are always
// those of the standard of the final inspection, UNI 10411-1:2024, punto 18). Here: the years, the safety gear
// allowed by each standard (the tables of the note), the values to set with two decimals, the contact, the
// warnings. The cells of the workbook — limitatore-rt-e.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calcolaLimitatore, type DatiLimitatore } from '../src/limitatore/calcolo.js';
import {
  ammissione,
  annoDiConfine,
  contattoElettrico,
  limitiDiIntervento,
  normaDelCollaudo,
  TIPI_PARACADUTE,
} from '../src/limitatore/norme.js';

const calcolo = (d: Partial<DatiLimitatore>) =>
  calcolaLimitatore({
    anno: 1975,
    vn: 0.7,
    tipo: 'progressivo',
    limitatore: null,
    fune: null,
    ...d,
  });

describe('the standard of the final inspection', () => {
  it('follows the years of the workbook (Dati Generali F39): ≤ 1963, ≤ 1987, ≤ 1999, then none', () => {
    const casi: Array<[number, string | null]> = [
      [1900, 'dlgt-600-1945'],
      [1945, 'dlgt-600-1945'],
      [1963, 'dlgt-600-1945'],
      [1964, 'dpr-1497-1963'],
      [1987, 'dpr-1497-1963'],
      [1988, 'dm-587-1987'],
      [1999, 'dm-587-1987'],
      [2000, null],
      [2017, null],
    ];
    for (const [anno, norma] of casi) assert.equal(normaDelCollaudo(anno), norma, String(anno));
  });

  it('marks the years where two standards meet (the workbook takes the older one)', () => {
    for (const anno of [1963, 1987, 1999]) assert.equal(annoDiConfine(anno), true, String(anno));
    for (const anno of [1962, 1964, 1975, 1988, 1998]) assert.equal(annoDiConfine(anno), false);
  });
});

describe('the safety gear allowed (the tables of the note)', () => {
  it('D.P.R. 1497/1963: instantaneous or progressive up to 0,85 m/s, then progressive only', () => {
    for (const tipo of TIPI_PARACADUTE) {
      for (const vn of [0.3, 0.6, 0.61, 0.84, 0.85])
        assert.equal(ammissione('dpr-1497-1963', vn, tipo), 'ammesso', `${tipo} ${vn}`);
      assert.equal(
        ammissione('dpr-1497-1963', 0.86, tipo),
        tipo === 'progressivo' ? 'ammesso' : 'serveProgressivo',
      );
    }
  });

  it('D.M. 587/1987: instantaneous to 0,63, with buffered effect to 1,00, then progressive', () => {
    const atteso = (tipo: string, vn: number) => {
      if (tipo === 'progressivo') return 'ammesso';
      if (tipo === 'ammortizzato') return vn <= 1 ? 'ammesso' : 'serveProgressivo';
      return vn <= 0.63 ? 'ammesso' : vn <= 1 ? 'serveAmmortizzato' : 'serveProgressivo';
    };
    for (const tipo of TIPI_PARACADUTE)
      for (const vn of [0.4, 0.63, 0.64, 0.8, 1, 1.01, 2.5])
        assert.equal(ammissione('dm-587-1987', vn, tipo), atteso(tipo, vn), `${tipo} ${vn}`);
  });

  it('D.Lgt. 600/1945: the note and the workbook set no type — every one is taken', () => {
    for (const tipo of TIPI_PARACADUTE)
      for (const vn of [0.4, 1, 3]) assert.equal(ammissione('dlgt-600-1945', vn, tipo), 'ammesso');
  });

  it('gives no setting when the gear is not allowed, and says what is needed', () => {
    const r = calcolo({ anno: 1990, vn: 0.8, tipo: 'cunei' });
    assert.equal(r.ammissione, 'serveAmmortizzato');
    assert.equal(r.limiti, null);
    const p = calcolo({ anno: 1975, vn: 1, tipo: 'rulli' });
    assert.equal(p.ammissione, 'serveProgressivo');
    assert.equal(p.limiti, null);
  });
});

describe('the tripping speed to set, with two decimals', () => {
  it('the example of the note: 0,85 m/s under D.P.R. 1497/1963 → up to 1,19 m/s (+40 %, included)', () => {
    const l = limitiDiIntervento('dpr-1497-1963', 0.85, 'progressivo');
    assert.equal(l.aumento, 40);
    assert.equal(l.max.incluso, true);
    assert.equal(l.max2, 1.19);
    assert.equal(l.min, null);
  });

  it('D.P.R. 1497/1963: below 0,85 up to 0,60 m/s, then +40 / +33 / +25 % rounded down', () => {
    const casi: Array<[number, number, number | null]> = [
      [0.5, 0.84, null],
      [0.6, 0.84, null],
      [0.61, 0.85, 40], // 0,854
      [0.73, 1.02, 40], // 1,022
      [1.23, 1.72, 40], // 1,722
      [1.5, 2.1, 40],
      [1.51, 2.0, 33], // 2,0083
      [2.5, 3.32, 33], // 3,325
      [2.51, 3.13, 25], // 3,1375
    ];
    for (const [vn, max2, aumento] of casi) {
      const l = limitiDiIntervento('dpr-1497-1963', vn, 'cunei');
      assert.equal(l.max2, max2, String(vn));
      assert.equal(l.aumento, aumento, String(vn));
      assert.equal(l.max.incluso, aumento !== null);
    }
  });

  it('D.Lgt. 600/1945: +40 % (art. 25 in the workbook), included, rounded down', () => {
    const l = limitiDiIntervento('dlgt-600-1945', 0.73, 'cunei');
    assert.equal(l.aumento, 40);
    assert.equal(l.max2, 1.02);
    assert.equal(l.min, null);
  });

  it('D.M. 587/1987: from 115 % of Vn rounded up to below the limit (excluded)', () => {
    const casi: Array<[string, number, number, number]> = [
      ['cunei', 0.5, 0.58, 0.79], // 0,575 → 0,58
      ['rulli', 0.5, 0.58, 0.99],
      ['ammortizzato', 0.8, 0.92, 1.49],
      ['progressivo', 0.7, 0.81, 1.49], // 0,805 (0,8049999… as a float) → 0,81
      ['progressivo', 1, 1.15, 1.49],
      ['progressivo', 1.01, 1.17, 1.55], // 1,25·(1,01 + 0,25)/1,01 = 1,5594…
      ['progressivo', 1.2, 1.38, 1.51], // 1,5104…
    ];
    for (const [tipo, vn, min2, max2] of casi) {
      const l = limitiDiIntervento('dm-587-1987', vn, tipo as 'cunei');
      assert.equal(l.min2, min2, `${tipo} ${vn}`);
      assert.equal(l.max2, max2, `${tipo} ${vn}`);
      assert.equal(l.verificata, true);
    }
  });

  it('the progressive one above 1 m/s is 1,25·(v + 0,25)/v — the formula of the owner — for every speed', () => {
    // The owner, 30 November 2026, with a photo of the text: „Използвай тази формула, тази от нормативите е
    // грешна“ — chosen after the numbers: above ~1,3 m/s nothing fits between 115 % of Vn and it.
    let senza = 0;
    for (let i = 101; i <= 1000; i += 1) {
      const vn = i / 100;
      const l = limitiDiIntervento('dm-587-1987', vn, 'progressivo');
      assert.ok(Math.abs(l.max.valore - (1.25 * (vn + 0.25)) / vn) < 1e-12, String(vn));
      assert.equal(l.formula, true);
      assert.ok(l.max2 < l.max.valore && l.max.valore - l.max2 <= 0.01 + 1e-9, String(vn));
      assert.equal(l.verificata, l.min2! <= l.max2, String(vn));
      if (!l.verificata) senza += 1;
    }
    // From 1,30 m/s up (1,15 · 1,3 = 1,495 > 1,25 · 1,55 / 1,3 = 1,4904…): no value to set.
    assert.equal(senza, 1000 - 130 + 1);
    assert.equal(limitiDiIntervento('dm-587-1987', 1.29, 'progressivo').verificata, true);
    assert.equal(limitiDiIntervento('dm-587-1987', 1.3, 'progressivo').verificata, false);
  });

  it('says it as the result when nothing fits (Vn 1,6 m/s, progressive, D.M. 587/1987)', () => {
    const r = calcolo({ anno: 1990, vn: 1.6, tipo: 'progressivo' });
    assert.equal(r.limiti?.max.valore, 1.4453125);
    assert.equal(r.limiti?.min2, 1.84);
    assert.equal(r.limiti?.max2, 1.44);
    assert.equal(r.limiti?.verificata, false);
  });

  it('warns when no value fits: the lowest is not below the highest (B27)', () => {
    const l = limitiDiIntervento('dm-587-1987', 0.7, 'cunei');
    assert.equal(l.min2, 0.81);
    assert.equal(l.max2, 0.79);
    assert.equal(l.verificata, false);
  });
});

describe('the rest of the result', () => {
  it('the contact acts before V1 above 1 m/s, at the latest at V1 up to it', () => {
    assert.equal(contattoElettrico(1), 'alPiuTardi');
    assert.equal(contattoElettrico(1.01), 'prima');
    assert.equal(calcolo({ vn: 1.6 }).contatto, 'prima');
  });

  it('warns about the bed lifts of category A under D.P.R. 1497/1963 (progressive above 0,50 m/s)', () => {
    assert.equal(calcolo({ anno: 1975, vn: 0.6, tipo: 'cunei' }).montalettighe, true);
    assert.equal(calcolo({ anno: 1975, vn: 0.5, tipo: 'cunei' }).montalettighe, false);
    assert.equal(calcolo({ anno: 1975, vn: 0.6, tipo: 'progressivo' }).montalettighe, false);
    assert.equal(calcolo({ anno: 1990, vn: 0.6, tipo: 'cunei' }).montalettighe, false);
  });

  it('says the year of passage, and the standard', () => {
    const r = calcolo({ anno: 1987 });
    assert.equal(r.norma, 'dpr-1497-1963');
    assert.equal(r.confine, true);
    assert.equal(calcolo({ anno: 1975 }).confine, false);
  });

  it('checks the rope only with both the governor and the rope', () => {
    assert.equal(calcolo({}).fune, null);
    const r = calcolo({ limitatore: { id: 'pfb-r3' }, fune: { id: 'donati-6' } });
    assert.ok(r.fune);
    assert.equal(r.fune.forzaOk, true, '300 N is enough (at least 300 N)');
    assert.equal(r.fune.diametroOk, true);
    assert.equal(r.fune.coefficiente, 18700 / 300);
    // 255 mm ≥ 30 × 6 = 180 mm.
    assert.equal(r.fune.rapportoOk, true);
    const debole = calcolo({
      limitatore: { altro: { nome: 'Vecchio', forza: 290, puleggia: 170 } },
      fune: { altro: { diametro: 6, carico: 2300, trefoli: null, formazione: null } },
    }).fune!;
    assert.equal(debole.forzaOk, false);
    assert.equal(debole.coefficienteOk, false);
    assert.equal(debole.rapportoOk, false);
    assert.equal(debole.dMin, 180);
  });
});
