// The overspeed governor calculation against the owner's workbook (the owner, 30 November 2026 — "Искам да
// премахнеш напълно calcolo limitatore и да то пресъздадем отначало базирайки се на тези два файла": the sheet
// «Limitatore» of «RT-E MOD 10411-1» vers. 1.36 and the note «Paracadute e intervento limitatore in base al
// collaudo»). tests/limitatore-rt-e.json holds 168 cases recalculated in the workbook itself (LibreOffice, no
// macros): the year of the final inspection (H39), Vn (G78), the safety gear (TABELLE B71), the governor (S72)
// and its rope (S88). Each cell is compared one to one — except where the workbook is wrong, and there the test
// says how it differs and why:
// - S96: `1.25*((v+0.25/v))`; here 1,25·(v + 0,25)/v — the formula of the owner's photo of the text (30 November
//   2026: "use this formula, the one of the norms is wrong"), not that of the notes on the norms (1,25·v + 0,25/v);
// - B27: "VELOCITA' NON VERIFICATA" compares the text "-" with a number, so it shows on every DL 600/45 and
//   DPR 1497/63 sheet; the meaning (the lowest tripping speed is not below the highest) is checked instead;
// - H81 and AU10 with a governor or a rope typed by hand ("altro") read the table, not the typed values (0 or
//   #VALUE!, and always "NO"); here the typed values count;
// - the De Biase rope of 8 mm has no breaking load in the table (U81): it is not offered.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { calcolaLimitatore, type DatiLimitatore } from '../src/limitatore/calcolo.js';
import { FUNI, LIMITATORI } from '../src/limitatore/fune.js';
import {
  limitiDiIntervento,
  normaDelCollaudo,
  type TipoParacadute,
} from '../src/limitatore/norme.js';

interface Caso {
  input: {
    anno: number;
    vn: number;
    tipo: 1 | 2 | 3 | 4;
    lim?: number;
    fune?: number;
    S5?: number;
    S9?: number;
    AC5?: number;
    AC7?: number;
    AC9?: string;
    AC11?: number;
  };
  celle: Record<string, string | number | null>;
}

const { casi } = JSON.parse(
  readFileSync(join(import.meta.dirname, 'limitatore-rt-e.json'), 'utf8'),
) as { casi: Caso[] };

const NORMA_DI = { 1: 'dlgt-600-1945', 2: 'dpr-1497-1963', 3: 'dm-587-1987' } as const;
const LIMITATORE_DI = ['pfb-r1', 'pfb-r3', 'pfb-r5', 'pfb-lk-200', 'pfb-lk-250', 'pfb-lk-300'];
const FUNE_DI: Array<string | null> = [
  'debiase-6',
  'debiase-7',
  null,
  'donati-6',
  'donati-7',
  'donati-8',
];

const vicino = (a: number, b: number, msg: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);

describe('the governor calculation against the workbook RT-E 1.36', () => {
  it('picks the standard by the year of the final inspection, and stops after 1999', () => {
    for (const { input, celle } of casi) {
      const attesa = celle.N43 === '-' ? null : NORMA_DI[celle.N43 as 1 | 2 | 3];
      assert.equal(normaDelCollaudo(input.anno), attesa, String(input.anno));
      // After 1999 the workbook says to use the RT for UNI 10411-11 and has no limit (H90 = 0).
      if (attesa === null) {
        assert.match(String(celle.I39), /10411\.11/);
        assert.equal(celle.H90, 0);
      }
    }
  });

  it('gives the highest tripping speed of H90 for D.Lgt. 600/1945 and D.P.R. 1497/1963 (no lowest)', () => {
    let n = 0;
    for (const { input, celle } of casi) {
      if (celle.N43 !== 1 && celle.N43 !== 2) continue;
      const norma = NORMA_DI[celle.N43];
      // The workbook ignores the type here; the gear allowed is checked apart (limitatore-norme.test.ts).
      const l = limitiDiIntervento(norma, input.vn, 'progressivo');
      // "< 0,85 m/s" (V ≤ 0,60, D.P.R. 1497/1963) is 0,84 on the sheet (V109): our value to set is the same.
      if (l.max.incluso) vicino(l.max.valore, celle.H90 as number, `${norma} Vn ${input.vn}`);
      else {
        assert.equal(l.max.valore, 0.85);
        assert.equal(l.max2, celle.H90, `${norma} Vn ${input.vn}`);
      }
      assert.equal(l.min, null, 'no lowest tripping speed (H87 "-")');
      assert.equal(celle.H87, '-');
      // B27 shows on every such sheet (text "-" against a number) — here there is nothing to warn about.
      assert.match(String(celle.B27), /NON VERIFICATA/);
      assert.equal(l.verificata, true);
      n += 1;
    }
    assert.equal(n, 47);
  });

  it("gives H87 and H90 for D.M. 587/1987 — the progressive one above 1 m/s by the owner's formula, not by S96", () => {
    let uguali = 0;
    let formula = 0;
    for (const { input, celle } of casi) {
      if (celle.N43 !== 3) continue;
      const { vn } = input;
      // TABELLE B71: 1 wedges, 2 rollers, 3 progressive ≤ 1 m/s, 4 progressive > 1 m/s. Ours follows Vn;
      // a 3 or a 4 on the wrong side of 1 m/s is a choice the workbook lets through and is not compared.
      const tipo: TipoParacadute | null =
        input.tipo === 1
          ? 'cunei'
          : input.tipo === 2
            ? 'rulli'
            : (input.tipo === 3) === vn <= 1
              ? 'progressivo'
              : null;
      if (!tipo) continue;
      const l = limitiDiIntervento('dm-587-1987', vn, tipo);
      vicino(l.min!.valore, celle.H87 as number, `115 % Vn ${vn}`);
      assert.equal(l.min!.incluso, true);
      assert.equal(l.max.incluso, false, 'B 9.9.1: before the car reaches it');
      if (input.tipo === 4) {
        // S96 = 1,25·(v + 0,25/v): 1,25·(v − 1) above the owner's 1,25·(v + 0,25)/v.
        vicino(l.max.valore, (1.25 * (vn + 0.25)) / vn, `formula Vn ${vn}`);
        vicino((celle.H90 as number) - l.max.valore, 1.25 * (vn - 1), `S96 Vn ${vn}`);
        formula += 1;
      } else {
        vicino(l.max.valore, celle.H90 as number, `${tipo} Vn ${vn}`);
        uguali += 1;
      }
      // B27 as meant: warn when the lowest speed is not below the highest.
      const avvisa = (celle.H87 as number) >= (celle.H90 as number);
      if (input.tipo !== 4) assert.equal(l.verificata, !avvisa, `B27 ${tipo} Vn ${vn}`);
      assert.equal(celle.B27 !== null, avvisa, 'B27 works under D.M. 587/1987');
    }
    // 2 years × (10 wedges + 10 rollers + 6 progressive ≤ 1) + the 39 rope cases (progressive, 1 m/s).
    assert.equal(uguali, 91);
    assert.equal(formula, 8);
  });

  it('the safety gear "presa istantanea con effetto ammortizzato" has the limit of S95 (1,5 m/s)', () => {
    for (const vn of [0.4, 0.63, 0.8, 1]) {
      const l = limitiDiIntervento('dm-587-1987', vn, 'ammortizzato');
      assert.equal(l.max.valore, 1.5);
      assert.equal(l.max.incluso, false);
    }
  });

  it('checks the governor and its rope as H65–H81 and AU4–AU10 (the tables of S64:W70 and S79:X85)', () => {
    let n = 0;
    for (const { input, celle } of casi) {
      if (!input.lim || input.lim > 6 || !input.fune || input.fune > 6) continue;
      const fune = FUNE_DI[input.fune - 1] ?? null;
      if (fune === null) {
        // De Biase 8 mm: no breaking load in the table (U81 empty → H75 = 0, x = 0, "NO").
        assert.equal(celle.H75, 0);
        assert.match(String(celle.AU6), /^NO/);
        continue;
      }
      const d: DatiLimitatore = {
        anno: 1990,
        vn: 1,
        tipo: 'progressivo',
        limitatore: { id: LIMITATORE_DI[input.lim - 1]! },
        fune: { id: fune },
      };
      const v = calcolaLimitatore(d).fune!;
      assert.equal(v.fune.diametro, celle.H65);
      assert.equal(v.limitatore.forza, celle.H73);
      assert.equal(v.fune.carico, celle.H75);
      vicino(v.coefficiente, celle.H77 as number, 'x = FRm/Fad');
      assert.equal(v.dMin, celle.H79);
      vicino(v.rapporto, celle.H81 as number, 'D/d');
      assert.equal(v.diametroOk, String(celle.AU4).startsWith('OK'));
      assert.equal(v.coefficienteOk, String(celle.AU6).startsWith('OK'));
      assert.equal(v.rapportoOk, String(celle.AU8).startsWith('OK'));
      assert.equal(v.rapportoOk, celle.AU10 === '=> 30');
      n += 1;
    }
    assert.equal(n, 30);
  });

  it('uses the values typed by hand for "altro" (the workbook reads the table there)', () => {
    const altri = casi.filter((c) => c.input.lim === 7 || c.input.fune === 7);
    assert.equal(altri.length, 3);
    for (const { input, celle } of altri) {
      const d: DatiLimitatore = {
        anno: 1990,
        vn: 1,
        tipo: 'progressivo',
        limitatore:
          input.lim === 7
            ? { altro: { nome: null, forza: input.S5!, puleggia: input.S9! } }
            : { id: LIMITATORE_DI[input.lim! - 1]! },
        fune:
          input.fune === 7
            ? {
                altro: {
                  diametro: input.AC5!,
                  carico: input.AC11!,
                  trefoli: input.AC7!,
                  formazione: input.AC9!,
                },
              }
            : { id: FUNE_DI[input.fune! - 1]! },
      };
      const v = calcolaLimitatore(d).fune!;
      // What the workbook gets right with "altro": Fad, FRm, x, d and Dmin.
      assert.equal(v.limitatore.forza, celle.H73);
      assert.equal(v.fune.carico, celle.H75);
      vicino(v.coefficiente, celle.H77 as number, 'x');
      assert.equal(v.dMin, celle.H79);
      assert.equal(v.diametroOk, String(celle.AU4).startsWith('OK'));
      assert.equal(v.coefficienteOk, String(celle.AU6).startsWith('OK'));
      // What it gets wrong: D/d from the table (0 or #VALUE!) and the pulley always "NO".
      assert.ok(celle.H81 === 0 || celle.H81 === '#VALUE!', String(celle.H81));
      vicino(v.rapporto, v.limitatore.puleggia / v.fune.diametro, 'D/d with the typed values');
      assert.equal(v.rapportoOk, v.limitatore.puleggia >= 30 * v.fune.diametro);
    }
    // The three typed cases: 240/7 ≥ 30 (but the workbook says NO), 255/6,5 ≥ 30, 150/5 = 30 exactly.
    const rapporti = altri.map((c) => {
      const lim = c.input.lim === 7 ? c.input.S9! : 255;
      const d = c.input.fune === 7 ? c.input.AC5! : 7;
      return lim >= 30 * d;
    });
    assert.deepEqual(rapporti, [true, true, true]);
    assert.ok(altri.every((c) => c.celle.AU10 !== '=> 30' || c.input.lim !== 7));
  });

  it('offers the six governors and the five ropes with a breaking load, with the data of the tables', () => {
    assert.deepEqual(
      LIMITATORI.map((l) => [l.nome, l.forza, l.puleggia]),
      [
        ['PFB R1', 1292, 300],
        ['PFB R3', 300, 255],
        ['PFB R5', 550, 200],
        ['PFB LK-200', 1233, 200],
        ['PFB LK-250', 1766, 250],
        ['PFB LK-300', 1668, 300],
      ],
    );
    assert.deepEqual(
      FUNI.map((f) => [f.marca, f.diametro, f.carico, f.trefoli]),
      [
        ['De Biase', 6, 21100, 6],
        ['De Biase', 7, 29420, 6],
        ['Donati', 6, 18700, 6],
        ['Donati', 7, 25400, 6],
        ['Donati', 8, 33200, 6],
      ],
    );
    assert.ok(FUNI.every((f) => f.formazione === '6 × (9 + 9 + 1) + AT = 114 fili'));
  });
});
