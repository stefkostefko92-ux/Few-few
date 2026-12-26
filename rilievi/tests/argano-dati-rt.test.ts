// The machine calculation laid out as the client's sheet "Dati per RT" (the owner, 19 December 2026): the data
// from the booklet and the data surveyed on the lift are all optional and stay out of the saved input when
// empty (a calculation saved before them reads and computes as it was); "Nuovo argano" carries the wrap angle
// worked out from the quotes A, calata, D1 and D2 — only with the machine on top, once A or the calata is
// written all three are needed, and then the angle typed by hand is not read. D2 alone (it comes from the
// diverter of the survey) is not read. A saved angle that does not match its quotes is not trusted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { formDaDati } from '../src/argano/da-scheda.js';
import { datiSalvati, parseDatiArgano, type DatiArgano } from '../src/argano/dati.js';

const RT = JSON.parse(readFileSync(join(import.meta.dirname, 'argano-rt.json'), 'utf8')) as {
  casi: Record<string, { dati: DatiArgano }>;
};
const BASE = RT.casi.A_2v_11_cuneo!.dati;
const FORM = formDaDati(BASE as unknown as Record<string, unknown>);

const DATI_RT: Record<string, string> = {
  annoCollaudo: '1987',
  marca: 'Stigler',
  piani: '6',
  capienza: '6',
  funiNumeroLibretto: '4',
  funiDiametroLibretto: '10',
  funiTrefoliLibretto: '6',
  angoloGolaDichiarato: '40',
  diametroPuleggiaRilevato: '500',
  mano: 'sx',
  rapportoRilevatoA: '1',
  rapportoRilevatoB: '50',
  gole: '4',
  funiDiametro: '10',
  avvolgimentoRilevato: '180',
  motoreRilevato: '2V',
  potenzaInverter: '7,5',
  potenzaKw: '5,5',
  potenzaCv: '7,5',
  giriRilevati: '1400',
  poli: '4',
  tensioneFreno: '190',
  diametroRinvio: '450',
};

describe('the data of the sheet "Dati per RT"', () => {
  it('are kept when filled, with numbers read the Italian way', () => {
    const { dati, errori } = parseDatiArgano({ ...FORM, ...DATI_RT });
    assert.deepEqual(errori, {});
    assert.equal(dati!.annoCollaudo, 1987);
    assert.equal(dati!.marca, 'Stigler');
    assert.equal(dati!.mano, 'sx');
    assert.equal(dati!.motoreRilevato, '2V');
    assert.equal(dati!.potenzaInverter, 7.5);
    assert.equal(dati!.rapportoRilevatoA, 1);
    assert.equal(dati!.rapportoRilevatoB, 50);
    assert.equal(dati!.diametroRinvio, 450);
  });

  it('stay out of the saved input when empty, so an old calculation is the same input', () => {
    const vuoti = Object.fromEntries(Object.keys(DATI_RT).map((k) => [k, '']));
    const { dati, errori } = parseDatiArgano({ ...FORM, ...vuoti });
    assert.deepEqual(errori, {});
    assert.deepEqual(dati, BASE);
  });

  it('refuse what is out of range, not a number or not an option', () => {
    const { dati, errori } = parseDatiArgano({
      ...FORM,
      annoCollaudo: '1700',
      piani: '2,5',
      mano: 'centro',
      motoreRilevato: 'AC3',
      diametroRinvio: 'molto',
      marca: 'x'.repeat(41),
    });
    assert.equal(dati, null);
    assert.deepEqual(errori, {
      annoCollaudo: 'range',
      piani: 'integer',
      mano: 'option',
      motoreRilevato: 'option',
      diametroRinvio: 'decimal',
      marca: 'tooLong',
    });
  });

  it('go back into the form and are read again to the same input', () => {
    const { dati } = parseDatiArgano({ ...FORM, ...DATI_RT });
    const again = parseDatiArgano(formDaDati(dati as unknown as Record<string, unknown>));
    assert.deepEqual(again.errori, {});
    assert.deepEqual(again.dati, dati);
  });
});

describe('the wrap angle in "Nuovo argano"', () => {
  const QUOTE = { avvolgimentoA: '1042', avvolgimentoCalata: '710', avvolgimentoD2: '450' };

  it('comes from the quotes with the new traction sheave as D1, whatever was typed by hand', () => {
    const { dati, errori } = parseDatiArgano({
      ...FORM,
      diametroPuleggia: '520',
      angoloAvvolgimento: 'non letto',
      ...QUOTE,
    });
    assert.deepEqual(errori, {});
    assert.deepEqual(dati!.avvolgimento, { a: 1042, calata: 710, d2: 450 });
    assert.equal(dati!.angoloAvvolgimento, 169.7);
  });

  it('wants all three quotes once A or the calata is written', () => {
    const { dati, errori } = parseDatiArgano({ ...FORM, avvolgimentoA: '1042' });
    assert.equal(dati, null);
    assert.deepEqual(errori, { avvolgimentoCalata: 'required', avvolgimentoD2: 'required' });
    const soloCalata = parseDatiArgano({ ...FORM, avvolgimentoCalata: '710' });
    assert.deepEqual(soloCalata.errori, { avvolgimentoA: 'required', avvolgimentoD2: 'required' });
  });

  it('does not read D2 alone: the angle typed by hand stays', () => {
    const { dati, errori } = parseDatiArgano({ ...FORM, avvolgimentoD2: '450' });
    assert.deepEqual(errori, {});
    assert.deepEqual(dati, BASE);
  });

  it('says so when the quotes give no rope between the pulleys or an angle out of range', () => {
    const nessuna = parseDatiArgano({
      ...FORM,
      diametroPuleggia: '1200',
      avvolgimentoA: '100',
      avvolgimentoCalata: '1100',
      avvolgimentoD2: '200',
    });
    assert.deepEqual(nessuna.errori, { avvolgimentoA: 'geometria' });
    // A diverter far wider than the sheave, far to the side and almost level: the angle drops under 90°.
    const stretto = parseDatiArgano({
      ...FORM,
      avvolgimentoA: '20',
      avvolgimentoCalata: '5000',
      avvolgimentoD2: '1200',
    });
    assert.deepEqual(stretto.errori, { avvolgimentoA: 'geometria' });
  });

  it('is not read with the machine at the bottom: the angle is typed by hand', () => {
    const { dati, errori } = parseDatiArgano({
      ...FORM,
      macchina: 'basso',
      angoloAvvolgimento: '160',
      ...QUOTE,
    });
    assert.deepEqual(errori, {});
    assert.equal(dati!.avvolgimento, undefined);
    assert.equal(dati!.angoloAvvolgimento, 160);
  });

  it('goes back into the form and is worked out again to the same input', () => {
    const { dati } = parseDatiArgano({ ...FORM, diametroPuleggia: '520', ...QUOTE });
    const again = parseDatiArgano(formDaDati(dati as unknown as Record<string, unknown>));
    assert.deepEqual(again.errori, {});
    assert.deepEqual(again.dati, dati);
  });

  it('is not trusted when saved with an angle that its quotes do not give', () => {
    const giusto = {
      ...BASE,
      diametroPuleggia: 520,
      avvolgimento: { a: 1042, calata: 710, d2: 450 },
    };
    assert.ok(datiSalvati({ ...giusto, angoloAvvolgimento: 169.7 }));
    assert.equal(datiSalvati({ ...giusto, angoloAvvolgimento: 180 }), null);
    assert.equal(datiSalvati({ ...giusto, angoloAvvolgimento: 169.7, macchina: 'basso' }), null);
  });
});
