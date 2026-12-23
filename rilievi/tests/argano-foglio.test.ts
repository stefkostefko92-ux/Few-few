// The PDF of the machine calculation after the notes the client wrote by hand on a printed sheet (23 December
// 2026): the year of the first inspection beside the serial number; the section of the data to survey gone,
// with the suspension and the old wrap angle; no "nuova" in D1, no A and no calata; the ropes by what they
// are, never by maker or lay; the wrap angle in whole degrees and without B, r1 and r2; the estimated static
// load on the machine; the box that the technical director of the company doing the change may sign. The page
// of the portal keeps every row, and no number of the checks changes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, it } from 'node:test';
import { calcolaArgano } from '../src/argano/calcolo.js';
import { formDaDati } from '../src/argano/da-scheda.js';
import { datiSchema, parseDatiArgano, type DatiArgano } from '../src/argano/dati.js';
import { renderCalcoloArgano } from '../src/argano/pdf.js';
import { righeRisultato } from '../src/argano/righe.js';
import { translatorFor } from '../src/i18n.js';
import { fontDir, fontsHere } from './scheda-pdf.js';

const t = translatorFor('it');
const RT = JSON.parse(readFileSync(join(import.meta.dirname, 'argano-rt.json'), 'utf8')) as {
  casi: Record<string, { dati: DatiArgano }>;
};

/** The lift of the printed sheet. */
const FOGLIO: DatiArgano = datiSchema.parse({
  portata: 450,
  massaCabina: 500,
  massaContrappeso: 680,
  velocita: 0.8,
  corsa: 28.17,
  sospensione: '1:1',
  macchina: 'alto',
  azionamento: 'VVVF',
  giriMotore: null,
  velocitaVvvf: 0.8,
  motoreVvvf: 1500,
  rapportoA: 1,
  rapportoB: 53,
  diametroPuleggia: 560,
  gola: 'cuneo',
  angoloGola: 35,
  angoloAvvolgimento: 158.75,
  avvolgimento: { a: 633, calata: 810, d2: 450 },
  funiSostituzione: true,
  funiNumero: 4,
  fune: 'telcal-11-152',
  funeCordatura: 'sZ',
  funeAltro: null,
  compensazione: 'nessuna',
  compNumero: 0,
  compMisura: 0,
  compMetaCorsa: false,
  massaTenditore: 0,
  diametroTenditore: 0,
  decelerazioneRidotta: true,
  annoCollaudo: 1974,
  marca: 'Bassetti',
  piani: 10,
  capienza: 5,
  funiNumeroLibretto: 4,
  funiDiametroLibretto: 11,
  funiTrefoliLibretto: 8,
  diametroPuleggiaRilevato: 560,
  mano: 'sx',
  rapportoRilevatoA: 1,
  rapportoRilevatoB: 53,
  gole: 4,
  funiDiametro: 11,
  avvolgimentoRilevato: 162,
  motoreRilevato: 'VVVF',
  potenzaInverter: 7.5,
  potenzaKw: 4,
  giriRilevati: 1500,
  poli: 4,
  tensioneFreno: 60,
  diametroRinvio: 450,
});

async function parole(dati: DatiArgano): Promise<string | null> {
  const pdf = await renderCalcoloArgano({
    dati,
    sezioni: righeRisultato(calcolaArgano(dati), dati, t),
    t,
    impianto: { indirizzo: 'Via Roma 1, Milano', matricola: '23703', numeroImpianto: '' },
    salvato: { quando: '23/12/2026, 09:10', autore: 'Giulia Bianchi' },
    generato: {
      quando: '23/12/2026, 09:20',
      autore: 'Marco Neri',
      build: '0a1b2c3d4e',
      impronta: 'AB12-CD34-EF56',
    },
    testata: { intestazione: { nome: 'Ascensori Esempio S.r.l.', righe: [] }, logo: null },
    fontDir,
  });
  const text = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf });
  return text.error === undefined ? text.stdout.toString('utf8').replace(/\s+/g, ' ') : null;
}

describe('the estimated static load on the machine', () => {
  const m = (dati: DatiArgano) => calcolaArgano(dati).macchina;

  it('is the sum the client wrote on the sheet: 1695,3 kg', () => {
    assert.deepEqual(m(FOGLIO), {
      cabina: 500,
      contrappeso: 680,
      portata: 450,
      funi: 47.3,
      cavi: 18,
      compensazione: 0,
      tenditore: 0,
      taglia: 1,
      totale: 1695.3,
    });
  });

  it('adds the compensation once, at its heavier side, and the whole tensioner', () => {
    const catene = { ...FOGLIO, compensazione: 'catene', compNumero: 2, compMisura: 0 } as const;
    const con: DatiArgano = { ...catene, compAltro: { d: 8, massa: 1.5 } };
    const comp = Math.round(2 * 1.5 * 28.17 * 10) / 10;
    assert.equal(m(con).compensazione, comp);
    assert.equal(m(con).totale, Math.round((1695.3 + comp) * 10) / 10);
    // Chains from mid travel to the counterweight: half of them hang.
    const meta = m({ ...con, compMetaCorsa: true });
    assert.equal(meta.compensazione, Math.round(1.5 * 28.17 * 10) / 10);
    const tenditore = m({ ...con, massaTenditore: 120 });
    assert.equal(tenditore.tenditore, 120);
    assert.equal(tenditore.totale, Math.round((1695.3 + comp + 120) * 10) / 10);
  });

  it('halves with the 1:2 suspension, and leaves out the ropes when the machine is below', () => {
    const due = m({ ...FOGLIO, sospensione: '1:2' });
    // Twice the rope length, as in the rope check.
    assert.equal(due.funi, 94.7);
    assert.equal(due.taglia, 2);
    assert.equal(due.totale, Math.round(((500 + 680 + 450 + 94.7 + 18) / 2) * 10) / 10);
    const { avvolgimento: _, ...senzaQuote } = FOGLIO;
    const sotto = m({ ...senzaQuote, macchina: 'basso' });
    assert.equal(sotto.funi, 0);
    assert.equal(sotto.totale, 1648);
  });

  it('is the last section of the results, with the rows that add up to the total', () => {
    const sezione = righeRisultato(calcolaArgano(FOGLIO), FOGLIO, t).at(-1)!;
    assert.equal(sezione.key, 'macchina');
    assert.match(sezione.titolo, /stimato/);
    assert.deepEqual(
      sezione.righe.map((r) => `${r.valore} ${r.unita}`),
      ['500 kg', '680 kg', '450 kg', '47,3 kg', '18,0 kg', '1695,3 kg'],
    );
    assert.ok(
      sezione.righe.every((r) => r.ok === undefined),
      'an estimate, not a check',
    );
    assert.match(sezione.esito.testo, /20 conduttori/);
  });
});

// The client, the same day: "give me a way to put in the weight of the cables, kg/m, myself", then "instead of
// typing the double weight for two cables, let me choose how many they are and multiply".
describe('the weight of the travelling cables typed by hand', () => {
  const sezione = (dati: DatiArgano) => righeRisultato(calcolaArgano(dati), dati, t).at(-1)!;
  const cavi = (dati: DatiArgano) =>
    sezione(dati).righe.find((r) => r.etichetta.startsWith('Cavi flessibili'))!;
  const leggi = (massaCavo: string) => parseDatiArgano({ ...formDaDati({ ...FOGLIO }), massaCavo });

  it('goes into the sum instead of the average', () => {
    const dati: DatiArgano = { ...FOGLIO, massaCavo: 0.425 };
    const m = calcolaArgano(dati).macchina;
    assert.equal(m.cavi, 12);
    assert.equal(m.totale, 1689.3);
    assert.equal(cavi(dati).valore, '12,0');
    assert.equal(cavi(dati).etichetta, 'Cavi flessibili (0,425 kg/m per la corsa)');
    assert.doesNotMatch(sezione(dati).esito.testo, /media|20 conduttori/);
    assert.match(sezione(dati).esito.testo, /inserit/);
    // Two decimals at least, as in the average.
    assert.match(cavi({ ...FOGLIO, massaCavo: 1 }).etichetta, /\(1,00 kg\/m/);
  });

  it('is the weight of one cable, times how many they are', () => {
    const due: DatiArgano = { ...FOGLIO, massaCavo: 0.46, numeroCavi: 2 };
    assert.equal(calcolaArgano(due).macchina.cavi, 25.9);
    assert.equal(calcolaArgano(due).macchina.totale, 1703.2);
    assert.equal(cavi(due).etichetta, 'Cavi flessibili (2 × 0,46 kg/m per la corsa)');
    // One cable, chosen or not: the same row and the same number.
    const uno: DatiArgano = { ...FOGLIO, massaCavo: 0.46, numeroCavi: 1 };
    assert.deepEqual(cavi(uno), cavi({ ...FOGLIO, massaCavo: 0.46 }));
    assert.equal(cavi(uno).valore, '13,0');
    // The average is of one cable too.
    const media: DatiArgano = { ...FOGLIO, numeroCavi: 2 };
    assert.equal(calcolaArgano(media).macchina.cavi, 36.1);
    assert.equal(cavi(media).etichetta, 'Cavi flessibili (2 × 0,64 kg/m per la corsa)');
  });

  it('takes from one to ten cables, whole; without a choice nothing is saved', () => {
    const conta = (numeroCavi: string) =>
      parseDatiArgano({ ...formDaDati({ ...FOGLIO }), numeroCavi });
    assert.equal(conta('3').dati!.numeroCavi, 3);
    assert.equal(formDaDati({ ...conta('3').dati! }).numeroCavi, '3');
    assert.ok(!('numeroCavi' in conta('').dati!));
    assert.equal(conta('1,5').errori.numeroCavi, 'integer');
    for (const v of ['0', '11']) assert.equal(conta(v).errori.numeroCavi, 'range', v);
  });

  it('changes nothing else: every check has the same numbers', () => {
    const { macchina: _a, ...prima } = calcolaArgano(FOGLIO);
    const { macchina: _b, ...dopo } = calcolaArgano({
      ...FOGLIO,
      massaCavo: 1.2,
      numeroCavi: 3,
    });
    assert.deepEqual(dopo, prima);
  });

  it('is optional: empty is the average, and is not saved', () => {
    const { dati, errori } = leggi('');
    assert.deepEqual(errori, {});
    assert.ok(!('massaCavo' in dati!));
    assert.equal(cavi(dati!).etichetta, 'Cavi flessibili (0,64 kg/m per la corsa)');
    assert.equal(calcolaArgano(dati!).macchina.totale, 1695.3);
  });

  it('is read with the Italian comma and comes back in the form', () => {
    const { dati } = leggi('0,46');
    assert.equal(dati!.massaCavo, 0.46);
    assert.equal(formDaDati({ ...dati! }).massaCavo, '0,46');
  });

  it('is refused when it is not a number or cannot be true', () => {
    assert.equal(leggi('circa 0,5').errori.massaCavo, 'decimal');
    for (const v of ['0', '0,04', '21']) assert.equal(leggi(v).errori.massaCavo, 'range', v);
    assert.equal(datiSchema.safeParse({ ...FOGLIO, massaCavo: 0 }).success, false);
  });
});

describe('the page of the portal', () => {
  it('keeps the rows that the PDF no longer has', () => {
    const righe = righeRisultato(calcolaArgano(FOGLIO), FOGLIO, t).flatMap((s) => s.righe);
    for (const chiave of ['costruttore', 'cordatura', 'avvB', 'avvR1', 'avvR2'])
      assert.ok(
        righe.some((r) => r.etichetta === t(`argano.r.${chiave}`)),
        chiave,
      );
    assert.equal(righe.find((r) => r.etichetta === t('argano.r.avvGradi'))?.valore, '158,75');
  });
});

describe(
  'the PDF after the notes on the printed sheet',
  { skip: !fontsHere && 'DejaVu fonts are not installed here' },
  () => {
    let testo: string | null = null;
    before(async () => {
      testo = await parole(FOGLIO);
    });

    it('has the year of the first inspection beside the serial number, also when it is missing', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /Matricola 23703 Anno di collaudo 1974 Dati da libretto/);
      assert.equal(testo.split('1974').length, 2, 'once');
      const { annoCollaudo: _, ...senza } = FOGLIO;
      assert.match((await parole(senza))!, /Matricola 23703 Anno di collaudo — Dati da libretto/);
    });

    it('has no section of the data to survey, nor any of its rows', (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.doesNotMatch(
        testo,
        /rilevare|Sospensione|Diretta 1:1|Mano|Sinistra|Numero gole|Potenza|Poli|Tensione freno|Avvolgimento \(°\)/,
      );
      assert.match(testo, /Massa totale contrappeso \(kg\) 680 Nuovo argano Azionamento/);
    });

    it('names D1 without "nuova" and leaves out A and the calata, not D2', (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /D1 — diametro puleggia di trazione \(mm\) 560/);
      assert.match(testo, /D2 — diametro puleggia di rinvio \(mm\) 450/);
      assert.doesNotMatch(testo, /trazione nuova|distanza verticale|633|Calata funi \(mm\)|810/);
    });

    it('gives the ropes by what they are, never the maker nor the lay', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /4 × Ø 11 mm, 8×19 \+ FC/);
      assert.doesNotMatch(testo, /TELCAL|DONATI|Costruttore|Cordatura|Crociata/);
      const aMano: DatiArgano = {
        ...FOGLIO,
        fune: 'altro',
        funeAltro: { d: 10.5, sezione: 41.2, rottura: 52_000, massa: 0.39, formazione: '8×19 S' },
      };
      const altro = (await parole(aMano))!;
      assert.match(altro, /4 × Ø 10,5 mm, 8×19 S/);
      assert.doesNotMatch(altro, /ati a mano/);
    });

    it('rounds the wrap angle worked out from the quotes, and only on paper', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /Angolo di avvolgimento \(°\) 159/);
      assert.match(testo, /Angolo di avvolgimento in gradi 159 °/);
      assert.match(testo, /Angolo di avvolgimento in radianti 2,7707 rad/);
      assert.doesNotMatch(testo, /158,75|distanza orizzontale|raggio della puleggia/);
      // The check still runs on the exact angle.
      assert.match(testo, /e\^\(f·α\) 2,292/);
      // Typed by hand: as it was typed.
      const { avvolgimento: _, ...senzaQuote } = FOGLIO;
      const aMano = (await parole({ ...senzaQuote, angoloAvvolgimento: 162.5 }))!;
      assert.match(aMano, /Angolo di avvolgimento \(°\) 162,5/);
      // The diverter of the survey still goes into the D/d check: its diameter stays on the sheet.
      assert.match(aMano, /D2 — diametro puleggia di rinvio \(mm\) 450/);
    });

    it('has the estimated static load on the machine', (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /Carico statico sulla macchina \(stimato\)/);
      assert.match(testo, /1695,3 kg/);
    });

    it('says the weight of the cables that was typed', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      const mano = (await parole({ ...FOGLIO, massaCavo: 0.46, numeroCavi: 2 }))!;
      assert.match(mano, /Cavi flessibili \(2 × 0,46 kg\/m per la corsa\) 25,9 kg/);
      assert.match(mano, /1703,2 kg/);
    });

    it('lets the technical director of the company doing the change sign, on every page', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(
        testo,
        /Verifica del tecnico abilitato o del direttore tecnico dell'azienda che esegue la modifica/,
      );
      const piede =
        /privo di validità senza verifica e firma del tecnico abilitato o del direttore tecnico dell'azienda che esegue la modifica/g;
      const pagine = Number(/1\s*\/\s*(\d)/.exec(testo)![1]);
      assert.equal(testo.match(piede)?.length, pagine);
      // The notice is the one of the rules of use the users accepted: word for word.
      assert.ok(testo.includes('sottoscritti da un tecnico abilitato e competente'));
    });

    it('stays within two pages, the lift of the sheet and every case of the workbook', async (c) => {
      if (testo === null) return c.skip('no pdftotext');
      assert.match(testo, /1\s*\/\s*2/);
      for (const [nome, caso] of Object.entries(RT.casi))
        assert.match((await parole(caso.dati))!, /1\s*\/\s*[12]\b/, nome);
    });
  },
);
