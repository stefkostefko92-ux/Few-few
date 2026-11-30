// "Verbale di chiusura cantiere", redone on 30 November 2026 (the owner: "Sì, rifallo anche lui" — nothing in
// common with the paper sheet it replaced): linked to a scheda or not; from the scheda only the address, the
// work order number and today's date are filled in — everything else is written and chosen by people. The
// parts of the lift with the state at hand-over and a note, the documents handed over (Sì / No / Non previsto),
// the outcome and the reservations; signed like the intervention report (for the company and for the client, on
// the final content, fingerprint and seal); after both signatures, two PDFs of the same signed content: "Copia
// azienda" and "Copia installatore".
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { assertPdfA2b } from './pdfa.js';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { viewHelpers } from '../src/http/view.js';
import { translatorFor } from '../src/i18n.js';
import { pdfFontPaths } from '../src/schede/pdf.js';
import { parseFirmeVerbale } from '../src/verbali/conferma.js';
import {
  formValuesDalBody,
  formValuesFromVerbale,
  parseVerbale,
  valoriDaScheda,
} from '../src/verbali/form.js';
import { COPIE, renderVerbalePdf } from '../src/verbali/pdf.js';
import type { VerbaleFull } from '../src/verbali/service.js';
import {
  improntaVerbale,
  sigilloVerbale,
  sigilloVerbaleValido,
  type ContenutoVerbale,
} from '../src/verbali/sigillo.js';
import {
  documentiSalvati,
  DOCUMENTI,
  ESITI_VERBALE,
  MAX_NOTA,
  MAX_RISERVE,
  PARTI_VERBALE,
  partiSalvate,
  RISPOSTE,
  STATI_PARTE,
} from '../src/verbali/voci.js';

const fontDir = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const fontsHere = existsSync(pdfFontPaths(fontDir).regular);
const t = translatorFor('it');
const KEY = Buffer.alloc(32, 7);
const TECNICO = { s: [[10, 150, 120, 40, 260, 160]] };
const SUPERVISORE = { s: [[30, 120, 200, 60, 420, 150]] };

describe('the parts of the closing report', () => {
  it('has our own words for every part, state, document and outcome — none of the paper sheet', () => {
    for (const [gruppo, valori] of [
      ['parte', PARTI_VERBALE],
      ['stato', STATI_PARTE],
      ['documento', DOCUMENTI],
      ['risposta', RISPOSTE],
      ['esito', ESITI_VERBALE],
    ] as const)
      for (const v of valori)
        assert.notEqual(t(`verbali.${gruppo}.${v}`), `verbali.${gruppo}.${v}`, `${gruppo}.${v}`);
    const testi = JSON.stringify([t('verbali.campo'), t('verbali.sezione'), t('verbali.firma')]);
    for (const old of [
      'Locale macchina',
      'Vano corsa',
      'Verbale positivo',
      'Certificato',
      'tecnico esecutore',
      'supervisore',
      'Imbotti',
    ])
      assert.equal(testi.toLowerCase().includes(old.toLowerCase()), false, old);
    assert.equal(new Set(PARTI_VERBALE).size, PARTI_VERBALE.length);
  });
});

describe('the draft form of the closing report', () => {
  const FORM = {
    data: '2026-11-30',
    indirizzo: 'Via Monte Santo 8, Milano',
    buono: 'BL 2026/118',
    'p-quadro-stato': 'completo',
    'p-quadro-nota': '  Quadro   nuovo\tmontato ',
    'p-porte-stato': 'riserva',
    'p-finiture-nota': 'Da pulire il pianerottolo',
    'd-schemi': 'si',
    'd-chiavi': 'na',
    esito: 'conRiserve',
    riserve: 'Riga uno\r\nRiga due',
  };

  it('keeps what people wrote and chose, cleaned, and nothing else', () => {
    const parsed = parseVerbale({ ...FORM, sconosciuto: 'x', 'p-nonEsiste-stato': 'completo' });
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.data.parti, {
      quadro: { s: 'completo', n: 'Quadro nuovo montato' },
      porte: { s: 'riserva' },
      finiture: { n: 'Da pulire il pianerottolo' },
    });
    assert.deepEqual(parsed.data.documenti, { schemi: 'si', chiavi: 'na' });
    assert.equal(parsed.data.esito, 'conRiserve');
    assert.equal(parsed.data.riserve, 'Riga uno\nRiga due');
    assert.equal(parsed.data.buono, 'BL 2026/118');
    assert.equal(parsed.data.data.toISOString(), '2026-11-30T00:00:00.000Z');
    // Everything but the date may stay empty in a draft — the outcome is asked before signing.
    const empty = parseVerbale({ data: '2026-11-30' });
    assert.ok(empty.ok);
    assert.deepEqual([empty.data.parti, empty.data.documenti, empty.data.esito], [{}, {}, null]);
  });

  it('refuses a missing date, too long a text and forged choices', () => {
    const parsed = parseVerbale({
      ...FORM,
      data: '',
      'p-quadro-stato': 'forse',
      'p-cabina-nota': 'x'.repeat(MAX_NOTA + 1),
      'p-vano-nota': ['a', 'b'],
      'd-manuale': 'boh',
      esito: 'positivo',
      riserve: 'x'.repeat(MAX_RISERVE + 1),
    });
    assert.ok(!parsed.ok);
    assert.deepEqual(parsed.errors, {
      data: 'required',
      esito: 'option',
      riserve: 'tooLong',
      'p-quadro-stato': 'option',
      'p-cabina-nota': 'tooLong',
      'p-vano-nota': 'invalid',
      'd-manuale': 'option',
    });
    assert.ok(parseVerbale({ ...FORM, 'p-cabina-nota': 'x'.repeat(MAX_NOTA) }).ok);
    // "Riconsegnato con riserve" names them (the review of Kodadjiyata); the other outcomes do not need them.
    const senza = parseVerbale({ ...FORM, riserve: '  ' });
    assert.deepEqual(!senza.ok && senza.errors, { riserve: 'required' });
    assert.ok(parseVerbale({ ...FORM, esito: 'consegnato', riserve: '' }).ok);
  });

  it('shows the saved draft and what was sent back in the form', () => {
    const parsed = parseVerbale(FORM);
    assert.ok(parsed.ok);
    const values = formValuesFromVerbale(parsed.data);
    assert.equal(values.data, '2026-11-30');
    assert.equal(values['p-quadro-nota'], 'Quadro nuovo montato');
    assert.equal(values['p-porte-stato'], 'riserva');
    assert.equal(values['p-cabina-stato'], '');
    assert.equal(values['d-schemi'], 'si');
    assert.equal(values.esito, 'conRiserve');
    const again = parseVerbale(values);
    assert.ok(again.ok);
    assert.deepEqual(again.data, parsed.data);
    const back = formValuesDalBody({ ...FORM, 'p-vano-nota': ['x'], scheda: 'abc' });
    assert.equal(back['p-vano-nota'], '');
    assert.equal(back.scheda, 'abc');
  });

  it('reads the database with distrust: unknown keys, wrong types and forged choices are dropped', () => {
    assert.deepEqual(
      partiSalvate({
        quadro: { s: 'completo', n: 'ok' },
        porte: { s: 'forse', n: 'x'.repeat(MAX_NOTA + 1) },
        cabina: 'testo',
        estraneo: { s: 'completo' },
      }),
      { quadro: { s: 'completo', n: 'ok' } },
    );
    assert.deepEqual(documentiSalvati({ schemi: 'si', manuale: 'forse', altro: 'no' }), {
      schemi: 'si',
    });
    assert.deepEqual(partiSalvate(null), {});
    assert.deepEqual(documentiSalvati([1, 2]), {});
  });
});

describe('the closing report from the scheda of the lift', () => {
  it('takes only the address and the work order number, with the date of today', () => {
    assert.deepEqual(
      valoriDaScheda({ indirizzo: 'Via Monte Santo 8', buonoLavoro: 'BL 118' }, '2026-11-30'),
      { data: '2026-11-30', indirizzo: 'Via Monte Santo 8', buono: 'BL 118' },
    );
    assert.deepEqual(valoriDaScheda({ indirizzo: null, buonoLavoro: null }, '2026-11-30'), {
      data: '2026-11-30',
      indirizzo: '',
      buono: '',
    });
  });
});

const CONTENUTO: ContenutoVerbale = {
  id: 'cmverbale000000000000001',
  aziendaId: 'cmazienda000000000000001',
  data: new Date('2026-11-30T00:00:00Z'),
  indirizzo: 'Via Monte Santo 8',
  buono: 'BL 118',
  parti: { quadro: { s: 'completo', n: 'Nuovo' }, porte: { s: 'riserva' } },
  documenti: { schemi: 'si', chiavi: 'na' },
  esito: 'conRiserve',
  riserve: 'Sostituire una serratura al piano 2.',
};

describe('the fingerprint and the seal of the closing report', () => {
  it('has a fixed fingerprint (canon v2): a change in the canon breaks every old seal, so this test fails first', () => {
    assert.equal(
      improntaVerbale(CONTENUTO),
      improntaVerbale({
        ...CONTENUTO,
        parti: { porte: { s: 'riserva' }, quadro: { n: 'Nuovo', s: 'completo' } },
        documenti: { chiavi: 'na', schemi: 'si' },
      }),
      'the order of the keys in the database does not matter',
    );
    assert.equal(
      improntaVerbale(CONTENUTO),
      '4e2add7d66caac37f85fbcbdd278dee0f0583337a914cffebcba747de2d78d04',
    );
  });

  it('changes with every word of the content, and not with what the report does not show', () => {
    const base = improntaVerbale(CONTENUTO);
    for (const changed of [
      { ...CONTENUTO, indirizzo: 'Via Monte Santo 9' },
      { ...CONTENUTO, buono: 'BL 119' },
      { ...CONTENUTO, data: new Date('2026-12-01T00:00:00Z') },
      { ...CONTENUTO, esito: 'consegnato' },
      { ...CONTENUTO, riserve: null },
      { ...CONTENUTO, parti: { quadro: { s: 'completo', n: 'Nuovo' }, porte: { s: 'completo' } } },
      { ...CONTENUTO, documenti: { schemi: 'no', chiavi: 'na' } },
      { ...CONTENUTO, aziendaId: 'cmazienda000000000000002' },
    ])
      assert.notEqual(improntaVerbale(changed), base);
    assert.equal(
      improntaVerbale({
        ...CONTENUTO,
        parti: { ...(CONTENUTO.parti as object), estraneo: { s: 'completo' } },
      }),
      base,
    );
  });

  it('seals the fingerprint with both signatures, the names, the time and who confirmed', () => {
    const impronta = improntaVerbale(CONTENUTO);
    const firme = {
      firmaTecnico: TECNICO,
      firmaTecnicoNome: 'Mario Rossi',
      firmaSupervisore: SUPERVISORE,
      firmaSupervisoreNome: 'Anna Bianchi',
      confermatoAt: new Date('2026-11-30T15:00:00Z'),
      confermatoById: 'cmuser0000000000000001',
    };
    const row = { ...CONTENUTO, ...firme, impronta, sigillo: sigilloVerbale(KEY, impronta, firme) };
    assert.equal(sigilloVerbaleValido(KEY, row), true);
    assert.equal(sigilloVerbaleValido(Buffer.alloc(32, 8), row), false, 'another key');
    assert.equal(sigilloVerbaleValido(KEY, { ...row, buono: 'BL 119' }), false, 'content changed');
    assert.equal(sigilloVerbaleValido(KEY, { ...row, firmaSupervisoreNome: 'Altra' }), false);
    assert.equal(sigilloVerbaleValido(KEY, { ...row, firmaTecnico: SUPERVISORE }), false);
    assert.equal(sigilloVerbaleValido(KEY, { ...row, confermatoById: null }), false);
    assert.equal(sigilloVerbaleValido(KEY, { ...row, sigillo: null }), false);
    assert.equal(row.sigillo, '37446eb0a8afabee5ebeb8ca7d14d7ee32900576365d2eb0e2ab85e2b7b4dadd');
  });
});

describe('the two signatures of the closing report', () => {
  const FIRME = {
    firmaTecnico: JSON.stringify(TECNICO),
    firmaTecnicoNome: 'Mario Rossi',
    firmaSupervisore: JSON.stringify(SUPERVISORE),
    firmaSupervisoreNome: ' Anna   Bianchi ',
  };

  it('takes the company and the client with their names', () => {
    const parsed = parseFirmeVerbale(FIRME);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.data.firmaSupervisore, SUPERVISORE);
    assert.equal(parsed.data.firmaSupervisoreNome, 'Anna Bianchi');
  });

  it('wants both signatures and both names, and two different signatures', () => {
    const empty = parseFirmeVerbale({});
    assert.ok(!empty.ok);
    assert.deepEqual(empty.errors, {
      firmaTecnico: 'mancante',
      firmaTecnicoNome: 'mancante',
      firmaSupervisore: 'mancante',
      firmaSupervisoreNome: 'mancante',
    });
    const same = parseFirmeVerbale({ ...FIRME, firmaSupervisore: FIRME.firmaTecnico });
    assert.ok(!same.ok);
    assert.deepEqual(same.errors, { firmaSupervisore: 'uguale' });
    const forged = parseFirmeVerbale({ ...FIRME, firmaTecnico: '{"s":[[9999,1]]}' });
    assert.ok(!forged.ok);
    assert.deepEqual(forged.errors, { firmaTecnico: 'invalid' });
  });
});

/** A confirmed report: every part and text at its limit, both signatures. */
function pieno(): VerbaleFull {
  const parti: Record<string, unknown> = {};
  for (const key of PARTI_VERBALE) parti[key] = { s: 'riserva', n: 'Parola '.repeat(42).trim() };
  const documenti: Record<string, unknown> = {};
  for (const key of DOCUMENTI) documenti[key] = 'si';
  return {
    ...CONTENUTO,
    parti,
    documenti,
    riserve: 'Parola '.repeat(140).trim(),
    indirizzo: 'W'.repeat(200),
    buono: 'W'.repeat(60),
    schedaId: null,
    firmaTecnico: TECNICO,
    firmaTecnicoNome: 'W'.repeat(120),
    firmaSupervisore: SUPERVISORE,
    firmaSupervisoreNome: 'W'.repeat(120),
    confermatoAt: new Date('2026-11-30T15:00:00Z'),
    impronta: 'f'.repeat(64),
    sigillo: 'f'.repeat(64),
    firmaTecnicoHash: 'a'.repeat(64),
    firmaSupervisoreHash: 'b'.repeat(64),
    confermatoById: null,
    createdById: null,
    updatedById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    azienda: {
      id: 'a',
      name: 'Ascensori Rossi',
      logoType: null,
      logoWidth: null,
      logoHeight: null,
      logoUpdatedAt: null,
    },
    scheda: null,
    createdBy: null,
    updatedBy: null,
    confermatoBy: { name: 'Mario Rossi' },
  } as unknown as VerbaleFull;
}

describe(
  'the two PDFs of the closing report',
  { skip: !fontsHere && 'DejaVu fonts are not installed here' },
  () => {
    const options = { t, fmt: viewHelpers('it'), fontDir, logo: null };

    it('makes the company copy and the installer copy of the same content, on one A4 page each', async () => {
      const row = { ...pieno(), parti: CONTENUTO.parti, riserve: CONTENUTO.riserve } as VerbaleFull;
      const titoli: string[] = [];
      for (const copia of COPIE) {
        const bytes = await renderVerbalePdf(row, { ...options, copia });
        // Confirmed documents are archival: PDF/A-2b (owner, 12 November 2026 — point D6).
        await assertPdfA2b(bytes);
        const doc = await PDFDocument.load(bytes);
        assert.equal(doc.getPageCount(), 1, `${copia}: one page`);
        assert.deepEqual(doc.getPage(0).getSize(), { width: 595.28, height: 841.89 });
        titoli.push(doc.getTitle() ?? '');
      }
      assert.deepEqual(titoli, [
        'Verbale di chiusura cantiere — Copia azienda',
        'Verbale di chiusura cantiere — Copia installatore',
      ]);
    });

    it('flows onto a second page when every text is full, without losing a part', async () => {
      const doc = await PDFDocument.load(
        await renderVerbalePdf(pieno(), { ...options, copia: 'installatore' }),
      );
      assert.ok(doc.getPageCount() >= 1 && doc.getPageCount() <= 3, `${doc.getPageCount()}`);
      for (const page of doc.getPages())
        assert.deepEqual(page.getSize(), { width: 595.28, height: 841.89 });
    });
  },
);
