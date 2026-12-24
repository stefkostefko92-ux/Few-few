// The intervention report ("Rapporto di intervento", the owner, 30 November 2026 — redone from scratch so
// that it has nothing in common with the paper pad it replaced): the rows of work, what the form may send,
// the finger signatures, the seal and the PDF, always one A4 page.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { assertPdfA2b } from './pdfa.js';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { translatorFor } from '../src/i18n.js';
import { viewHelpers } from '../src/http/view.js';
import { parseConferma } from '../src/interventi/conferma.js';
import { firmaDalForm, firmaSalvata, pathFirma } from '../src/interventi/firma.js';
import { formValuesFromIntervento, parseIntervento } from '../src/interventi/form.js';
import {
  AZIONI,
  ESITI,
  lavoriDalForm,
  lavoriInForm,
  lavoriSalvati,
  MAX,
  MAX_LAVORI,
  MOTIVI,
  PARTI,
  righeForm,
  TROVATO,
} from '../src/interventi/lavori.js';
import { misuraFoglio, renderInterventoPdf } from '../src/interventi/pdf.js';
import { numeroModulo, type InterventoFull } from '../src/interventi/service.js';
import {
  improntaContenuto,
  improntaFirma,
  sigilloDi,
  sigilloValido,
  type ContenutoIntervento,
} from '../src/interventi/sigillo.js';
import { pdfFontPaths } from '../src/schede/pdf.js';

const fontDir = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const fontsHere = existsSync(pdfFontPaths(fontDir).regular);
const t = translatorFor('it');
const FIRMA = JSON.stringify({
  s: [
    [10, 150, 120, 40, 260, 160],
    [400, 100],
  ],
});
const FIRMA_CLIENTE = JSON.stringify({ s: [[30, 120, 200, 60, 420, 150]] });

describe('the rows of work', () => {
  it('have our own words for every choice, and nothing of the old pad', () => {
    for (const [gruppo, valori] of [
      ['motivo', MOTIVI],
      ['trovato', TROVATO],
      ['esito', ESITI],
      ['parte', PARTI],
      ['azione', AZIONI],
    ] as const) {
      for (const v of valori) {
        const label = t(`interventi.${gruppo}.${v}`);
        assert.notEqual(label, `interventi.${gruppo}.${v}`, `${gruppo}.${v} has no text`);
      }
    }
    assert.equal(numeroModulo(42), '42', 'the number is the plain number, no zero padding');
    // The words of the paper pad the report replaced never come back.
    const testi = JSON.stringify(
      ['titolo', 'list', 'listSub', 'new', 'sezione', 'campo', 'colonnaLavori'].map((k) =>
        t(`interventi.${k}`),
      ),
    );
    for (const old of [
      'pronto intervento',
      'Servizio assistenza',
      'Matt.',
      'Pom.',
      'Effettuato il',
    ])
      assert.equal(testi.includes(old), false, old);
  });

  it('keep from the form only started rows, in order — a started row needs the part and the action', () => {
    const ok = lavoriDalForm({
      'l-0-parte': 'quadro',
      'l-0-azione': 'sostituzione',
      'l-0-descrizione': '  Scheda   di controllo\nporte ',
      'l-0-quantita': ' 1 pz ',
      'l-1-parte': '',
      'l-1-azione': '',
      'l-1-descrizione': '   ',
      'l-3-parte': 'funi',
      'l-3-azione': 'controllo',
      'l-99-parte': 'vano',
      'l-99-azione': 'pulizia',
    });
    assert.ok(ok.ok);
    assert.deepEqual(ok.ok && ok.lavori, [
      {
        parte: 'quadro',
        azione: 'sostituzione',
        descrizione: 'Scheda di controllo porte',
        quantita: '1 pz',
      },
      { parte: 'funi', azione: 'controllo', descrizione: '', quantita: '' },
    ]);
    const bad = lavoriDalForm({
      'l-0-descrizione': 'senza parte',
      'l-1-parte': 'tetto',
      'l-1-azione': 'smontato',
      'l-2-parte': 'cabina',
      'l-2-azione': 'pulizia',
      'l-2-descrizione': 'x'.repeat(MAX.descrizione + 1),
      'l-2-quantita': 'y'.repeat(MAX.quantita + 1),
      'l-3-parte': ['cabina'],
      'l-3-azione': 'pulizia',
    });
    assert.equal(bad.ok, false);
    assert.deepEqual(!bad.ok && bad.errors, {
      'l-0-parte': 'required',
      'l-0-azione': 'required',
      'l-1-parte': 'option',
      'l-1-azione': 'option',
      'l-2-descrizione': 'tooLong',
      'l-2-quantita': 'tooLong',
      'l-3-parte': 'required',
    });
    const troppi: Record<string, string> = {};
    for (let i = 0; i <= MAX_LAVORI; i += 1) {
      troppi[`l-${i}-parte`] = 'cabina';
      troppi[`l-${i}-azione`] = 'controllo';
    }
    assert.deepEqual(lavoriDalForm(troppi), { ok: false, errors: { lavori: 'troppi' } });
  });

  it('are read from the database with distrust and shown back in the shape of the form', () => {
    const salvati = lavoriSalvati([
      { parte: 'argano', azione: 'regolazione', descrizione: 'Freno\u0000 regolato', quantita: '' },
      { parte: 'argano', azione: 'esploso', descrizione: '', quantita: '' },
      'broken',
      {
        parte: 'luci',
        azione: 'sostituzione',
        descrizione: 'x'.repeat(MAX.descrizione + 1),
        quantita: '',
      },
      { parte: 'luci', azione: 'sostituzione', descrizione: 'Lampada', quantita: '2', extra: 1 },
    ]);
    assert.deepEqual(salvati, [
      { parte: 'argano', azione: 'regolazione', descrizione: 'Freno regolato', quantita: '' },
      { parte: 'luci', azione: 'sostituzione', descrizione: 'Lampada', quantita: '2' },
    ]);
    assert.deepEqual(lavoriSalvati({ parte: 'luci' }), []);
    assert.equal(
      lavoriSalvati(
        Array.from({ length: MAX_LAVORI + 5 }, () => ({
          parte: 'cabina',
          azione: 'pulizia',
          descrizione: '',
          quantita: '',
        })),
      ).length,
      MAX_LAVORI,
    );
    const form = lavoriInForm(salvati);
    assert.equal(form['l-1-descrizione'], 'Lampada');
    const back = lavoriDalForm(form);
    assert.deepEqual(back.ok && back.lavori, salvati);
    // The saved rows and three empty ones; a new report shows four.
    assert.equal(righeForm(form), 5);
    assert.equal(righeForm({}), 4);
    assert.equal(righeForm({ 'l-39-parte': 'cabina' }), 40);
  });
});

describe('the finger signatures', () => {
  it('are strokes of whole numbers in the 600 × 200 box, or nothing', () => {
    assert.deepEqual(firmaDalForm(''), { ok: true, firma: null });
    const ok = firmaDalForm(FIRMA);
    assert.ok(ok.ok && ok.firma);
    assert.equal(ok.ok && ok.firma && pathFirma(ok.firma), 'M10 150L120 40L260 160M400 100l0.1 0');
    for (const forged of [
      '{"s":[[601,10]]}',
      '{"s":[[10.5,10]]}',
      '{"s":[[10,10,20]]}',
      '{"s":[]}',
      '{"s":[[1,1]],"x":1}',
      'not json',
      JSON.stringify({ s: Array.from({ length: 201 }, () => [1, 1]) }),
      'x'.repeat(70_000),
    ]) {
      assert.deepEqual(firmaDalForm(forged), { ok: false }, forged.slice(0, 40));
    }
    assert.equal(firmaSalvata({ s: [[1, 2]] })?.s.length, 1);
    assert.equal(firmaSalvata('broken'), null);
  });

  it('confirm only with both signatures, both names and two different signatures', () => {
    const ok = parseConferma({
      firmaTecnico: FIRMA,
      firmaTecnicoNome: '  Mario   Rossi ',
      firmaCliente: FIRMA_CLIENTE,
      firmaClienteNome: 'Anna\nBianchi',
    });
    assert.ok(ok.ok);
    assert.deepEqual(ok.ok && [ok.data.firmaTecnicoNome, ok.data.firmaClienteNome], [
      'Mario Rossi',
      'Anna Bianchi',
    ]);
    assert.deepEqual(parseConferma({}), {
      ok: false,
      errors: {
        firmaTecnico: 'mancante',
        firmaTecnicoNome: 'mancante',
        firmaCliente: 'mancante',
        firmaClienteNome: 'mancante',
      },
    });
    const copied = parseConferma({
      firmaTecnico: FIRMA,
      firmaTecnicoNome: 'Mario',
      firmaCliente: FIRMA,
      firmaClienteNome: 'x'.repeat(121),
    });
    assert.deepEqual(!copied.ok && copied.errors, {
      firmaCliente: 'uguale',
      firmaClienteNome: 'tooLong',
    });
    const forged = parseConferma({
      firmaTecnico: '{"s":[[999,1]]}',
      firmaTecnicoNome: ['Mario'],
      firmaCliente: FIRMA_CLIENTE,
      firmaClienteNome: 'Anna',
    });
    assert.deepEqual(!forged.ok && forged.errors, {
      firmaTecnico: 'invalid',
      firmaTecnicoNome: 'invalid',
    });
  });
});

describe('the report form', () => {
  const body = {
    data: '2026-11-30',
    oraArrivo: '08:30',
    oraFine: '10:15',
    tecnici: 'Mario Rossi\nLuca Verdi',
    indirizzo: ' Via Roma  12 ',
    citta: 'Milano',
    matricola: 'MI 4521',
    numeroImpianto: '0042',
    motivo: 'guasto',
    segnalazione: 'La porta al piano 3 non chiude.',
    trovato: 'fermo',
    'l-0-parte': 'portePiano',
    'l-0-azione': 'regolazione',
    'l-0-descrizione': 'Serratura piano 3',
    esito: 'servizio',
    prove: 'si',
    oreTecnico: '1,5',
    oreTotali: '3',
    note: 'Consigliata la sostituzione dei pattini.',
    // Sent anyway (an old page, a forged form): the draft takes no signature and no name.
    firmaTecnico: FIRMA,
    firmaTecnicoNome: 'Mario Rossi',
    firmaClienteNome: 'Anna Bianchi',
  };

  it('reads the header, the call, the rows and the outcome — never a signature', () => {
    const parsed = parseIntervento(body);
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.data.indirizzo, 'Via Roma 12');
    assert.equal(parsed.data.tecnici, 'Mario Rossi\nLuca Verdi');
    assert.deepEqual([parsed.data.oraArrivo, parsed.data.oraFine], ['08:30', '10:15']);
    assert.equal(parsed.data.numeroImpianto, '0042', 'the leading zero stays');
    assert.deepEqual(
      [parsed.data.motivo, parsed.data.trovato, parsed.data.esito],
      ['guasto', 'fermo', 'servizio'],
    );
    assert.deepEqual(parsed.data.lavori, [
      {
        parte: 'portePiano',
        azione: 'regolazione',
        descrizione: 'Serratura piano 3',
        quantita: '',
      },
    ]);
    assert.equal(parsed.data.prove, true);
    assert.deepEqual([parsed.data.oreTecnico, parsed.data.oreTotali], ['1.50', '3.00']);
    for (const key of ['firmaTecnico', 'firmaTecnicoNome', 'firmaCliente', 'firmaClienteNome'])
      assert.equal(key in parsed.data, false, key);
    // A draft may be saved half-done: only the date is required.
    const vuoto = parseIntervento({ data: '2026-11-30' });
    assert.ok(vuoto.ok);
    assert.deepEqual(vuoto.ok && [vuoto.data.esito, vuoto.data.lavori, vuoto.data.oraArrivo], [
      null,
      [],
      null,
    ]);
  });

  it('reports every error at once, under the name of its field', () => {
    const parsed = parseIntervento({
      ...body,
      data: '',
      oraArrivo: '25:00',
      motivo: 'noia',
      esito: ['servizio'],
      oreTecnico: 'tre',
      matricola: 'x'.repeat(41),
      numeroImpianto: '12a',
      prove: 'yes',
      'l-0-azione': 'x',
    });
    assert.equal(parsed.ok, false);
    assert.deepEqual(!parsed.ok && parsed.errors, {
      data: 'required',
      oraArrivo: 'invalid',
      matricola: 'tooLong',
      numeroImpianto: 'digitsOnly',
      motivo: 'option',
      esito: 'invalid',
      oreTecnico: 'decimal',
      prove: 'invalid',
      'l-0-azione': 'option',
    });
    // A night call past midnight (the review of Kodadjiyata): 23:30 – 00:40 is a valid report of one day.
    const notte = parseIntervento({ ...body, oraArrivo: '23:30', oraFine: '00:40' });
    assert.deepEqual(notte.ok && [notte.data.oraArrivo, notte.data.oraFine], ['23:30', '00:40']);
  });

  it('opens a saved draft in the shape of the form', () => {
    const values = formValuesFromIntervento({
      data: new Date('2026-11-30T00:00:00Z'),
      oraArrivo: '08:30',
      oraFine: null,
      tecnici: null,
      indirizzo: 'Via Roma 12',
      citta: null,
      matricola: null,
      numeroImpianto: '0042',
      motivo: 'guasto',
      segnalazione: null,
      trovato: null,
      lavori: [{ parte: 'cabina', azione: 'pulizia', descrizione: 'Pavimento', quantita: '' }],
      esito: null,
      prove: false,
      oreTecnico: { toString: () => '1.50' },
      oreTotali: null,
      note: null,
    });
    assert.equal(values.data, '2026-11-30');
    assert.equal(values.oraArrivo, '08:30');
    assert.equal(values.numeroImpianto, '0042');
    assert.equal(values['l-0-parte'], 'cabina');
    assert.equal(values['l-0-descrizione'], 'Pavimento');
    assert.equal(values.prove, '');
    assert.equal(values.oreTecnico, '1,5');
  });
});

describe('the seal of a confirmed report', () => {
  const KEY = Buffer.alloc(32, 7);
  const content: ContenutoIntervento = {
    id: 'cm0intervento',
    aziendaId: 'cm0azienda',
    numero: 42,
    data: new Date('2026-11-30T00:00:00Z'),
    oraArrivo: '08:30',
    oraFine: '10:15',
    tecnici: 'Mario Rossi',
    indirizzo: 'Via Roma 12',
    citta: 'Milano',
    matricola: 'MI 4521',
    numeroImpianto: '0042',
    motivo: 'guasto',
    segnalazione: 'La porta al piano 3 non chiude.',
    trovato: 'fermo',
    lavori: [
      {
        parte: 'portePiano',
        azione: 'regolazione',
        descrizione: 'Serratura piano 3',
        quantita: '',
      },
      { parte: 'cabina', azione: 'sostituzione', descrizione: 'Pattini', quantita: '4' },
    ],
    esito: 'servizio',
    prove: true,
    oreTecnico: { toString: () => '1.5' },
    oreTotali: { toString: () => '3' },
    note: 'Consigliata la sostituzione dei pattini.',
  };
  const firme = {
    firmaTecnico: JSON.parse(FIRMA) as { s: number[][] },
    firmaTecnicoNome: 'Mario Rossi',
    firmaCliente: JSON.parse(FIRMA_CLIENTE) as { s: number[][] },
    firmaClienteNome: 'Anna Bianchi',
    confermatoAt: new Date('2026-11-30T10:20:00.123Z'),
    confermatoById: 'cm0utente',
  };
  const impronta = improntaContenuto(content);
  const sealed = { ...content, ...firme, impronta, sigillo: sigilloDi(KEY, impronta, firme) };
  const lavori = content.lavori as Array<Record<string, string>>;

  it('fingerprints exactly what the report shows', () => {
    assert.match(impronta, /^[0-9a-f]{64}$/);
    assert.equal(
      improntaContenuto({
        ...content,
        lavori: [
          {
            quantita: '',
            descrizione: 'Serratura piano 3',
            azione: 'regolazione',
            parte: 'portePiano',
          },
          'broken',
          { ...lavori[1], extra: 'not shown' },
        ],
        oreTecnico: { toString: () => '1.50' },
      }),
      impronta,
      'same rows in other key order, a row the report does not show, "1.50" — the same fingerprint',
    );
    const changes: Array<Partial<ContenutoIntervento>> = [
      { id: 'cm0altro' },
      { aziendaId: 'cm0altra' },
      { numero: 43 },
      { data: new Date('2026-12-01T00:00:00Z') },
      { oraArrivo: '08:31' },
      { oraFine: null },
      { tecnici: 'Luca Verdi' },
      { indirizzo: 'Via Roma 13' },
      { citta: 'Monza' },
      { matricola: 'MI 4522' },
      { numeroImpianto: '42' },
      { motivo: 'programmata' },
      { segnalazione: null },
      { trovato: 'anomalie' },
      { lavori: [lavori[1], lavori[0]] },
      { lavori: [lavori[0]] },
      { lavori: [lavori[0], { ...lavori[1], quantita: '5' }] },
      { lavori: [lavori[0], { ...lavori[1], azione: 'montaggio' }] },
      { esito: 'ricontrollo' },
      { prove: false },
      { oreTecnico: { toString: () => '2' } },
      { oreTotali: null },
      { note: 'Altro.' },
    ];
    for (const change of changes)
      assert.notEqual(
        improntaContenuto({ ...content, ...change }),
        impronta,
        JSON.stringify(change),
      );
  });

  it('holds only for the signed content, the same signatures, names and time, and the same key', () => {
    assert.equal(sigilloValido(KEY, sealed), true);
    assert.equal(sigilloValido(Buffer.alloc(32, 8), sealed), false, 'another key');
    const broken: Array<Partial<typeof sealed>> = [
      { citta: 'Monza' },
      { lavori: [] },
      { esito: 'sicurezza' },
      { firmaClienteNome: 'Altra Persona' },
      { firmaTecnicoNome: 'Mario Rossi.' },
      { firmaCliente: { s: [[30, 120, 200, 60, 420, 151]] } },
      { firmaTecnico: JSON.parse(FIRMA_CLIENTE) as { s: number[][] } },
      { confermatoAt: new Date('2026-11-30T10:20:00.124Z') },
      { confermatoById: 'cm0altro' },
      { sigillo: sealed.sigillo.replace(/^./, (c) => (c === '0' ? '1' : '0')) },
      { sigillo: sealed.sigillo.slice(0, 62) },
      { impronta: improntaContenuto({ ...content, citta: 'Monza' }), citta: 'Monza' },
    ];
    for (const change of broken)
      assert.equal(sigilloValido(KEY, { ...sealed, ...change }), false, JSON.stringify(change));
    // A damaged signature or a report never confirmed: not verified, never "ok".
    assert.equal(sigilloValido(KEY, { ...sealed, impronta: null, sigillo: null }), false);
    assert.equal(sigilloValido(KEY, { ...sealed, firmaCliente: 'broken' }), false);
    assert.equal(sigilloValido(KEY, { ...sealed, confermatoAt: null }), false);
    assert.equal(sigilloValido(KEY, { ...sealed, confermatoById: null }), false);
  });

  it('keeps its canon: the fingerprints and the seal of a fixed report never move', () => {
    // A change here invalidates every seal already in the database (their PDF and email stop): a new
    // canon needs a new label ("v3") and the old one kept for checking — never an edit of these values.
    assert.equal(impronta, '3a7a416104aedf0fc1deedba4875ea407f42502554c8b6cf6a2b1d2162ba5781');
    assert.equal(
      sealed.sigillo,
      'b9b2367b666e1d918766e80cb6d31330b049a93b885b9baa1eb975daf0a83a58',
    );
    // The same string PostgreSQL builds: replace(("firmaTecnico" -> 's')::text, ' ', '').
    assert.equal(
      improntaFirma(firme.firmaTecnico),
      'dd17b62727793691e2d850eab2abc84c5a4673e003b06b8f0bfdf3c34b198f4d',
    );
  });
});

/** The fullest report possible: every row and every text at its maximum. */
function fullest(): InterventoFull {
  const firma = JSON.parse(FIRMA) as object;
  return {
    id: 'x',
    aziendaId: 'a',
    numero: 999999,
    data: new Date('2026-11-30T00:00:00Z'),
    oraArrivo: '23:58',
    oraFine: '23:59',
    tecnici: 'W'.repeat(300),
    indirizzo: 'W'.repeat(200),
    citta: 'W'.repeat(120),
    matricola: 'W'.repeat(40),
    numeroImpianto: '9'.repeat(20),
    motivo: 'verifica',
    segnalazione: 'W '.repeat(250),
    trovato: 'anomalie',
    lavori: Array.from({ length: MAX_LAVORI }, (_, i) => ({
      parte: PARTI[i % PARTI.length],
      azione: AZIONI[i % AZIONI.length],
      descrizione: 'W'.repeat(MAX.descrizione),
      quantita: 'W'.repeat(MAX.quantita),
    })),
    esito: 'sicurezza',
    prove: true,
    oreTecnico: '9999.99',
    oreTotali: '9999.99',
    note: 'W '.repeat(500),
    firmaTecnico: firma,
    firmaTecnicoNome: 'W'.repeat(120),
    firmaCliente: firma,
    firmaClienteNome: 'W'.repeat(120),
    confermatoAt: new Date('2026-11-30T14:32:00Z'),
    impronta: 'f'.repeat(64),
    sigillo: 'f'.repeat(64),
    confermatoById: null,
    createdById: null,
    updatedById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    azienda: {
      id: 'a',
      name: 'W'.repeat(120),
      logoType: null,
      logoWidth: null,
      logoHeight: null,
      logoUpdatedAt: null,
    },
    createdBy: null,
    updatedBy: null,
    confermatoBy: { name: 'W'.repeat(120) },
  } as unknown as InterventoFull;
}

describe('the report PDF', { skip: !fontsHere && 'DejaVu fonts are not installed here' }, () => {
  const options = { t, fmt: viewHelpers('it'), fontDir, logo: null };
  /** The full report with the texts of an ordinary one. */
  const ordinario = () => ({
    ...fullest(),
    tecnici: 'Mario Rossi, Luca Verdi',
    indirizzo: 'Via Roma 12',
    citta: 'Milano',
    segnalazione: 'La porta al piano 3 non chiude.',
    note: null,
    firmaTecnicoNome: 'Mario Rossi',
    firmaClienteNome: 'Anna Bianchi',
    azienda: { ...fullest().azienda, name: 'Ascensori Rossi' },
    confermatoBy: { name: 'Mario Rossi' },
  });

  // Until 22 December 2026 it was always one page and cut the long texts with "…": the client signed more than
  // the PDF said. Now nothing is cut (tests/pdf-testo-intero.test.ts) and what does not fit goes on.
  it('goes on to a next A4 page when every row and text is full', async () => {
    const row = fullest();
    const bytes = await renderInterventoPdf(row, options);
    // Confirmed documents are archival: PDF/A-2b (owner, 12 November 2026 — point D6).
    await assertPdfA2b(bytes);
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() > 1 && doc.getPageCount() <= 6, `${doc.getPageCount()}`);
    for (const page of doc.getPages())
      assert.deepEqual(page.getSize(), { width: 595.28, height: 841.89 });
    assert.equal(doc.getTitle(), 'Rapporto di intervento n. 999999');
  });

  it('makes the text smaller to keep a report of many ordinary rows on one page', () => {
    const lavori = Array.from({ length: MAX_LAVORI }, (_, i) => ({
      parte: PARTI[i % PARTI.length],
      azione: AZIONI[i % AZIONI.length],
      descrizione: `Controllo e registrazione del componente ${i + 1}, pulizia e prova di marcia`,
      quantita: '1',
    }));
    const row = { ...ordinario(), lavori } as unknown as InterventoFull;
    const misura = misuraFoglio(row, options);
    assert.equal(misura.pagine, 1);
    assert.ok(misura.corpo < 8.5, `${misura.corpo}`);
  });

  it('keeps the usual size for an ordinary report', () => {
    const row = {
      ...ordinario(),
      lavori: [
        {
          parte: 'portePiano',
          azione: 'regolazione',
          descrizione: 'Serratura piano 3',
          quantita: '',
        },
        { parte: 'cabina', azione: 'sostituzione', descrizione: 'Pattini', quantita: '4' },
      ],
    } as unknown as InterventoFull;
    assert.deepEqual(misuraFoglio(row, options), { corpo: 8.5, pagine: 1 });
  });

  it('says so when no work was written', async () => {
    const row = { ...ordinario(), lavori: [] } as unknown as InterventoFull;
    const bytes = await renderInterventoPdf(row, options);
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  });
});
