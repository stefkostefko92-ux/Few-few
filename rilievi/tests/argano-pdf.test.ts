// The machine calculation around the numbers: the form filled from the machine survey sheet (Italian
// numbers, "1:50" and "2:53", the motor poles, the compensation), a saved calculation read back into the
// form and parsed again to the same input, and the A4 PDF — every case of the workbook, at most two pages.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { calcolaArgano } from '../src/argano/calcolo.js';
import { formDaDati, prefillArgano } from '../src/argano/da-scheda.js';
import { parseDatiArgano, type DatiArgano } from '../src/argano/dati.js';
import { renderCalcoloArgano } from '../src/argano/pdf.js';
import { righeRisultato } from '../src/argano/righe.js';
import { translatorFor } from '../src/i18n.js';
import { fontDir, fontsHere } from './scheda-pdf.js';

const RT = JSON.parse(readFileSync(join(import.meta.dirname, 'argano-rt.json'), 'utf8')) as {
  casi: Record<string, { dati: DatiArgano }>;
};
const t = translatorFor('it');
const SCHEDA_VUOTA = {
  portataKg: 320,
  capienzaPersone: null,
  fermate: null,
  marca: null,
  annoInstallazione: null,
};

describe('the calculation form filled from the machine survey sheet', () => {
  it('reads Italian numbers, the reduction ratio, the drive, the poles and the compensation', () => {
    const form = prefillArgano(
      {
        portata: '630 kg',
        pesoCabina: '1.100',
        pesoContrappeso: '1.415 kg',
        velocita: '1,6 m/s',
        corsa: 'Mt 32',
        taglia11: true,
        macchina: 'basso',
        rapportoRiduzione: '1/50',
        diametroPuleggia: 'Ø 520',
        cuneo: '40°',
        avvolgimento: '180°',
        funiN: '5',
        funiDiametro: '11',
        motoreAc2: true,
        giri: '1400',
        poli: '6',
        catenaSi: true,
      },
      SCHEDA_VUOTA,
    );
    assert.deepEqual(form, {
      portata: '630',
      massaCabina: '1100',
      massaContrappeso: '1415',
      velocita: '1,6',
      corsa: '32',
      sospensione: '1:1',
      macchina: 'basso',
      azionamento: '2V',
      giriMotore: '1400',
      motoreVvvf: '1000',
      rapportoA: '1',
      rapportoB: '50',
      diametroPuleggia: '520',
      gola: 'cuneo',
      angoloGola: '40',
      angoloAvvolgimento: '180',
      funiNumero: '5',
      fune: 'telcal-11-152',
      compensazione: 'catene',
      // The same survey as the existing machine of the sheet "Dati per RT".
      diametroPuleggiaRilevato: '520',
      rapportoRilevatoA: '1',
      rapportoRilevatoB: '50',
      funiDiametro: '11',
      avvolgimentoRilevato: '180',
      motoreRilevato: '2V',
      giriRilevati: '1400',
      poli: '6',
    });
  });

  it('fills the booklet and the surveyed lift of "Dati per RT" from the sheet, then from the scheda', () => {
    const form = prefillArgano(
      {
        marca: 'Stigler',
        persone: '6',
        piani: '7',
        mano: 'Destra',
        gole: '4',
        pulegginaRinvio: 'Ø 450',
        potenzaInverter: '7,5',
        potenzaKw: '5,5 kW',
        potenzaCv: '7,5',
        tensioneFreno: '190 V',
      },
      { portataKg: 480, capienzaPersone: 8, fermate: 9, marca: 'Altra', annoInstallazione: 1987 },
    );
    assert.deepEqual(form, {
      portata: '480',
      annoCollaudo: '1987',
      marca: 'Stigler',
      piani: '7',
      capienza: '6',
      mano: 'dx',
      gole: '4',
      potenzaInverter: '7,5',
      potenzaKw: '5,5',
      potenzaCv: '7,5',
      tensioneFreno: '190',
      // The diverter of the survey is D2 of the wrap angle too: without A and the calata it is not read.
      diametroRinvio: '450',
      avvolgimentoD2: '450',
    });
    assert.deepEqual(
      prefillArgano(
        { mano: 'sx' },
        {
          portataKg: null,
          capienzaPersone: 8,
          fermate: 9,
          marca: 'Un costruttore dal nome molto lungo, oltre quaranta lettere',
          annoInstallazione: null,
        },
      ),
      {
        marca: 'Un costruttore dal nome molto lungo, olt',
        piani: '9',
        capienza: '8',
        mano: 'sx',
      },
    );
  });

  it('falls back on the load of the scheda and leaves the rest empty without a survey sheet', () => {
    assert.deepEqual(prefillArgano(null, { ...SCHEDA_VUOTA, portataKg: 480 }), { portata: '480' });
    assert.deepEqual(prefillArgano({ rapportoRiduzione: '2:53' }, null), {
      rapportoA: '2',
      rapportoB: '53',
      rapportoRilevatoA: '2',
      rapportoRilevatoB: '53',
    });
  });
});

describe('a saved calculation', () => {
  const altro: DatiArgano = {
    ...RT.casi.A_2v_11_cuneo!.dati,
    fune: 'altro',
    funeAltro: { d: 10.5, sezione: 41.2, rottura: 52_000, massa: 0.39 },
  };
  // Every field of the sheet "Dati per RT" and the wrap angle from the quotes (A 1042, calata 710, D1 520,
  // D2 450 → 169,70°): the form keeps all of it, the PDF what the client left on it, never the formula.
  const completo: DatiArgano = {
    ...RT.casi.A_2v_11_cuneo!.dati,
    macchina: 'alto',
    diametroPuleggia: 520,
    angoloAvvolgimento: 169.7,
    avvolgimento: { a: 1042, calata: 710, d2: 450 },
    annoCollaudo: 1987,
    marca: 'Schindler',
    piani: 6,
    capienza: 8,
    funiNumeroLibretto: 4,
    funiDiametroLibretto: 11,
    funiTrefoliLibretto: 8,
    angoloGolaDichiarato: 40,
    diametroPuleggiaRilevato: 500,
    mano: 'sx',
    rapportoRilevatoA: 1,
    rapportoRilevatoB: 50,
    gole: 5,
    funiDiametro: 11,
    avvolgimentoRilevato: 165,
    motoreRilevato: '2V',
    potenzaInverter: 11,
    potenzaKw: 7.5,
    potenzaCv: 10.2,
    giriRilevati: 1400,
    poli: 4,
    tensioneFreno: 190,
    diametroRinvio: 450,
  };
  const casi = { ...RT.casi, altro: { dati: altro }, completo: { dati: completo } };

  it('goes back into the form and is parsed again to the same input', () => {
    for (const [nome, caso] of Object.entries(casi)) {
      const { dati, errori } = parseDatiArgano(formDaDati(caso.dati));
      assert.deepEqual(errori, {}, nome);
      assert.deepEqual(dati, caso.dati, nome);
    }
  });

  it(
    'is drawn as an A4 PDF of at most two pages, with the company head',
    { skip: !fontsHere && 'DejaVu fonts are not installed here' },
    async () => {
      for (const [nome, caso] of Object.entries(casi)) {
        const pdf = await renderCalcoloArgano({
          dati: caso.dati,
          sezioni: righeRisultato(calcolaArgano(caso.dati), caso.dati, t),
          t,
          impianto: { indirizzo: 'Via Roma 1, Milano', matricola: '0012345', numeroImpianto: '7' },
          salvato: { quando: '31/10/2026, 10:00', autore: 'Giulia Bianchi' },
          generato: {
            quando: '31/10/2026, 10:00',
            autore: 'Marco Neri',
            build: '0a1b2c3d4e',
            impronta: 'AB12-CD34-EF56',
          },
          testata: {
            intestazione: { nome: 'Ascensori Esempio S.r.l.', righe: ['Via Roma 12, Milano'] },
            logo: null,
          },
          fontDir,
        });
        const doc = await PDFDocument.load(pdf);
        assert.ok(
          doc.getPageCount() >= 1 && doc.getPageCount() <= 2,
          `${nome}: ${doc.getPageCount()} pages`,
        );
        const { width, height } = doc.getPage(0).getSize();
        assert.deepEqual([Math.round(width), Math.round(height)], [595, 842], nome);
        // The head of the company is there in words, not only a page of the right size.
        const text = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf });
        if (text.error === undefined) {
          const words = text.stdout.toString('utf8');
          assert.match(words, /Ascensori Esempio S\.r\.l\./, nome);
          assert.match(words, /Via Roma 12, Milano/, nome);
        }
      }
    },
  );

  it(
    'shows the booklet, the new machine and the wrap angle from the quotes with its drawing, never the formula',
    { skip: !fontsHere && 'DejaVu fonts are not installed here' },
    async () => {
      const pdf = await renderCalcoloArgano({
        dati: completo,
        sezioni: righeRisultato(calcolaArgano(completo), completo, t),
        t,
        impianto: { indirizzo: 'Via Roma 1, Milano', matricola: '0012345', numeroImpianto: '7' },
        salvato: { quando: '19/12/2026, 10:00', autore: 'Giulia Bianchi' },
        generato: {
          quando: '19/12/2026, 10:00',
          autore: 'Marco Neri',
          build: '0a1b2c3d4e',
          impronta: 'AB12-CD34-EF56',
        },
        testata: { intestazione: { nome: 'Ascensori Esempio S.r.l.', righe: [] }, logo: null },
        fontDir,
      });
      const doc = await PDFDocument.load(pdf);
      assert.ok(doc.getPageCount() <= 2, `${doc.getPageCount()} pages`);
      const text = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf });
      if (text.error !== undefined) return;
      const words = text.stdout.toString('utf8').replace(/\s+/g, ' ');
      for (const titolo of ['Dati da libretto', 'Nuovo argano', 'Funi di trazione'])
        assert.ok(words.includes(titolo), titolo);
      for (const valore of [
        '1987',
        'Schindler',
        '1 : 50',
        '450',
        '170',
        // The drawing of the quotes beside the rows of the wrap angle.
        'Puleggia di trazione',
        'Calata funi',
        'Schema non in scala',
      ])
        assert.ok(words.includes(valore), valore);
      // Struck off by the client on a printed sheet (23 December 2026) — argano-foglio.test.ts.
      assert.doesNotMatch(words, /Dati da rilevare|Sinistra|AC2|10,2|1042|710|169,70/);
      assert.doesNotMatch(words, /atan|arctan|arcotangente|π|radice|RT-E|excel/i);
    },
  );
});
