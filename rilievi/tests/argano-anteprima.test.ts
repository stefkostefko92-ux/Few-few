// The wrap angle in the form while it is typed (the owner, 19 December 2026): the server gives the numbers ready,
// in Italian, from the same fields the save reads — the browser never computes and never sees the formula —
// and warns when a pulley is under 40 times the rope ("es. funi 11mm diametro minimo consentito 440mm").
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { anteprimaAvvolgimento } from '../src/argano/anteprima.js';
import { translatorFor } from '../src/i18n.js';

const t = translatorFor('it');
const BASE = {
  macchina: 'alto',
  diametroPuleggia: '520',
  avvolgimentoA: '1042',
  avvolgimentoCalata: '710',
  avvolgimentoD2: '450',
  fune: 'altro',
  altroD: '11',
};

describe('the live wrap angle', () => {
  it('gives the angle for the field and the rows of the workbook, without the formula', () => {
    const a = anteprimaAvvolgimento(BASE, t);
    assert.equal(a.attivo, true);
    assert.equal(a.angolo, '169,7');
    assert.equal(a.errore, null);
    assert.deepEqual(
      a.righe.map((r) => r.valore),
      ['225', '260', '225', '2,9617', '169,70'],
    );
    assert.deepEqual(a.avvisi, []);
    assert.doesNotMatch(JSON.stringify(a), /atan|arctan|arcotangente|π/i);
  });

  it('asks for what is missing and says when the quotes give no angle', () => {
    const manca = anteprimaAvvolgimento({ ...BASE, avvolgimentoD2: '' }, t);
    assert.equal(manca.angolo, null);
    assert.equal(manca.errore, t('argano.avvolgimento.mancano'));
    const fuori = anteprimaAvvolgimento({ ...BASE, avvolgimentoD2: '30' }, t);
    assert.equal(fuori.errore, t('argano.avvolgimento.fuoriLimite'));
    const nessuna = anteprimaAvvolgimento(
      {
        ...BASE,
        diametroPuleggia: '1200',
        avvolgimentoA: '100',
        avvolgimentoCalata: '1100',
        avvolgimentoD2: '200',
      },
      t,
    );
    assert.equal(nessuna.errore, t('argano.errore.geometria'));
    assert.deepEqual(nessuna.righe, []);
  });

  it('is off with the machine at the bottom or without A and the calata', () => {
    for (const v of [
      { ...BASE, macchina: 'basso' },
      { ...BASE, avvolgimentoA: '', avvolgimentoCalata: ' ' },
    ]) {
      const a = anteprimaAvvolgimento(v, t);
      assert.equal(a.attivo, false);
      assert.equal(a.angolo, null);
      assert.equal(a.errore, null);
    }
  });

  it('warns for each pulley under 40 times the rope, from the quotes or else from the survey', () => {
    const piccola = anteprimaAvvolgimento({ ...BASE, diametroPuleggia: '430' }, t);
    assert.deepEqual(piccola.avvisi, [
      'Puleggia di trazione D1 = 430 mm: sotto il minimo di 440 mm (40 volte la fune da 11 mm).',
    ]);
    // With the machine at the bottom the quotes are not read: the diverter of the survey counts.
    const rilievo = anteprimaAvvolgimento(
      { ...BASE, macchina: 'basso', avvolgimentoD2: '300', diametroRinvio: '400' },
      t,
    );
    assert.deepEqual(rilievo.avvisi, [
      'Puleggia di rinvio D2 = 400 mm: sotto il minimo di 440 mm (40 volte la fune da 11 mm).',
    ]);
    // The rope of the tables, else the rope measured on the lift.
    const tabella = anteprimaAvvolgimento(
      { ...BASE, fune: 'telcal-10-114', diametroPuleggia: '390' },
      t,
    );
    assert.match(tabella.avvisi[0]!, /sotto il minimo di 400 mm \(40 volte la fune da 10 mm\)/);
    const rilevata = anteprimaAvvolgimento({ ...BASE, fune: '', funiDiametro: '13' }, t);
    // 40 × 13 = 520: D1 of 520 mm is enough, the diverter of 450 mm is not.
    assert.deepEqual(rilevata.avvisi, [
      'Puleggia di rinvio D2 = 450 mm: sotto il minimo di 520 mm (40 volte la fune da 13 mm).',
    ]);
    assert.deepEqual(anteprimaAvvolgimento({ ...BASE, fune: '', altroD: '' }, t).avvisi, []);
  });
});
