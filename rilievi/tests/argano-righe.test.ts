// What the machine calculation shows, as on the owner's sheet (4 November 2026): the hand-typed size of a
// compensation rope or chain is its diameter; with the car at the top T'1 is the car side and T'2 the
// counterweight side, as in the "Funi" sheet, and the ratio is T'2 / T'1; the speed after the change has
// two decimals. The numbers themselves do not change.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { calcolaArgano } from '../src/argano/calcolo.js';
import type { DatiArgano } from '../src/argano/dati.js';
import { numero } from '../src/argano/formato.js';
import { righeRisultato } from '../src/argano/righe.js';
import { translatorFor } from '../src/i18n.js';

const RT = JSON.parse(readFileSync(join(import.meta.dirname, 'argano-rt.json'), 'utf8')) as {
  casi: Record<string, { dati: DatiArgano }>;
};
const BASE = RT.casi.A_2v_11_cuneo!.dati;
const t = translatorFor('it');
const sezione = (key: string) =>
  righeRisultato(calcolaArgano(BASE), BASE, t).find((s) => s.key === key)!.righe;

describe('the machine calculation as on the owner sheet', () => {
  it('names the hand-typed compensation size a diameter', () => {
    assert.equal(t('argano.campo.compAltroD'), 'Diametro fune o catena (mm)');
  });

  it("puts the car side in T'1 and the counterweight side in T'2, and the ratio is T'2 / T'1", () => {
    for (const [nome, caso] of Object.entries(RT.casi)) {
      const r = calcolaArgano(caso.dati).aderenza;
      // Empty car at the top: the counterweight side is the heavier one, as T1 is at the bottom.
      assert.ok(r.t1Alto < r.t2Alto, nome);
      assert.equal(r.rapportoAlto, (r.c1 * r.c2 * r.t2Alto) / r.t1Alto, nome);
    }
    const r = calcolaArgano(BASE).aderenza;
    const righe = sezione('aderenza');
    const valore = (etichetta: string) => righe.find((x) => x.etichetta === etichetta)?.valore;
    assert.equal(valore("T'1 — lato cabina, cabina in alto vuota"), numero(r.t1Alto, 0));
    assert.equal(valore("T'2 — lato contrappeso, cabina in alto vuota"), numero(r.t2Alto, 0));
    assert.equal(valore("(T'2 / T'1) × C1 × C2, al massimo e^(f·α)"), numero(r.rapportoAlto, 3));
  });

  it('shows the speed after the change with two decimals', () => {
    const v = sezione('velocita').find((x) => x.etichetta === 'Velocità dopo la modifica')!;
    assert.match(v.valore, /^\d+,\d{2}$/);
  });
});

// The wrap angle worked out from the quotes (the owner, 19 December 2026): its own section before the traction
// check, with the results of the client's workbook (B, the two radii, the angle in radians and in degrees) and
// never the formula; the diverter must be at least 40 times the rope too, like the traction sheave.
describe('the wrap angle and the diverter among the results', () => {
  const CON_QUOTE: DatiArgano = {
    ...BASE,
    diametroPuleggia: 520,
    angoloAvvolgimento: 169.7,
    avvolgimento: { a: 1042, calata: 710, d2: 450 },
  };
  const sezioni = (d: DatiArgano) => righeRisultato(calcolaArgano(d), d, t);
  const valore = (righe: { etichetta: string; valore: string }[], etichetta: string) =>
    righe.find((x) => x.etichetta === etichetta)?.valore;

  it('has its own section before the traction check, with the numbers of the workbook', () => {
    const tutte = sezioni(CON_QUOTE);
    assert.deepEqual(
      tutte.map((s) => s.key),
      ['velocita', 'funi', 'compensazione', 'avvolgimento', 'aderenza', 'pressione', 'macchina'],
    );
    const righe = tutte.find((s) => s.key === 'avvolgimento')!.righe;
    assert.equal(valore(righe, t('argano.r.avvB')), '225');
    assert.equal(valore(righe, t('argano.r.avvR1')), '260');
    assert.equal(valore(righe, t('argano.r.avvR2')), '225');
    assert.equal(valore(righe, t('argano.r.avvRadianti')), '2,9617');
    assert.equal(valore(righe, t('argano.r.avvGradi')), '169,70');
    const testo = JSON.stringify(righe);
    assert.doesNotMatch(testo, /atan|arctan|arcotangente|π/i);
  });

  it('is not there when the angle is typed by hand', () => {
    assert.deepEqual(
      sezioni(BASE).map((s) => s.key),
      ['velocita', 'funi', 'compensazione', 'aderenza', 'pressione', 'macchina'],
    );
  });

  it('checks the diverter D/d: from the quotes, else from the survey, else no row', () => {
    const d = calcolaArgano(BASE).funi.d;
    const funi = (dati: DatiArgano) => sezioni(dati).find((s) => s.key === 'funi')!;
    const riga = (dati: DatiArgano) =>
      funi(dati).righe.find((x) => x.etichetta === t('argano.r.rapportoRinvio'));
    assert.equal(riga(BASE), undefined);
    const dalleQuote = riga(CON_QUOTE)!;
    assert.equal(dalleQuote.valore, numero(450 / d, 1));
    assert.equal(dalleQuote.ok, 450 / d >= 40);
    const piccola = { ...BASE, diametroRinvio: 38 * d };
    assert.equal(riga(piccola)!.ok, false);
    assert.equal(funi(piccola).esito.ok, false);
    assert.equal(funi(piccola).esito.testo, t('argano.esito.funi.no'));
  });
});
