// The calculators never name the workbook they were checked against (the owner, 19 December 2026 — "Не искам никъде
// да пише, че формулите идват от ексел таблица"): no "RT-E" in any Italian text, no "Excel" in the texts of the
// calculations, and the result rows of a full calculation cite only the standards.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { calcolaArgano } from '../src/argano/calcolo.js';
import type { DatiArgano } from '../src/argano/dati.js';
import { righeRisultato } from '../src/argano/righe.js';
import { translatorFor } from '../src/i18n.js';

const LOCALI = join(import.meta.dirname, '..', 'locales', 'it');
const testo = (file: string) => readFileSync(join(LOCALI, file), 'utf8');

describe('the source of the formulas', () => {
  it('is never named in the Italian texts', () => {
    for (const file of readdirSync(LOCALI).filter((f) => f.endsWith('.json')))
      assert.doesNotMatch(testo(file), /RT-E/i, file);
    for (const file of ['argano.json', 'limitatore.json', 'calcoli.json'])
      assert.doesNotMatch(testo(file), /excel|relazione tecnica RT/i, file);
  });

  it('is not in the result rows of the machine calculation', () => {
    const rt = JSON.parse(readFileSync(join(import.meta.dirname, 'argano-rt.json'), 'utf8')) as {
      casi: Record<string, { dati: DatiArgano }>;
    };
    const t = translatorFor('it');
    for (const [nome, caso] of Object.entries(rt.casi)) {
      const righe = JSON.stringify(righeRisultato(calcolaArgano(caso.dati), caso.dati, t));
      assert.doesNotMatch(righe, /RT-E|excel|relazione tecnica/i, nome);
    }
  });
});
