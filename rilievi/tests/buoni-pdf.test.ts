// The PDF of the buono di lavoro: an A4 in our own look (like the intervention report), PDF/A-2b. A usual
// sheet (a few work rows) fits on one page with blank rows to write by hand; a long one continues on the next page; every page says its
// number. Signatures are drawn where they are valid; a missing one is a blank space, an altered one is
// named as such, never drawn.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { parseBuono } from '../src/buoni/form.js';
import { renderBuonoPdf, type FirmaPdf } from '../src/buoni/pdf.js';
import { viewHelpers } from '../src/http/view.js';
import { translatorFor } from '../src/i18n.js';
import { pdfFontPaths } from '../src/schede/pdf.js';
import { assertPdfA2b } from './pdfa.js';

const fontDir = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const fontsHere = existsSync(pdfFontPaths(fontDir).regular);

function data(body: Record<string, unknown>) {
  // The first new row gets "abcdef01", the next ones other ids (a constant would never be free twice).
  let n = 0;
  const parsed = parseBuono(body, () => (n++ === 0 ? 'abcdef01' : `0000000${n}`));
  assert.ok(parsed.ok);
  return parsed.data;
}

const options = (firme: Map<string, FirmaPdf> = new Map()) => ({
  t: translatorFor('it'),
  fmt: viewHelpers('it'),
  fontDir,
  logo: null,
  azienda: {
    name: 'Ascensori Rossi S.r.l.',
    buonoCodice: 'Mod. 05 rev. 2',
    buonoClausola:
      'La ditta in subappalto conferma di aver ricevuto il piano di sicurezza del cantiere.',
  },
  firme,
  impronta: null,
  generatoIl: new Date('2026-11-16T10:00:00.000Z'),
});

const pages = async (pdf: Buffer) => (await PDFDocument.load(pdf)).getPageCount();

describe(
  'buono di lavoro: the PDF',
  { skip: !fontsHere && 'DejaVu fonts are not installed here' },
  () => {
    it('a usual sheet is one A4 page in PDF/A-2b, signed or not', async () => {
      const d = data({
        numero: '118',
        committente: 'Condominio Via Roma 1',
        indirizzo: 'Via Roma 1, Milano',
        matricola: 'MI 123',
        riferimento: 'Ordine 4512',
        responsabile: 'Mario Rossi',
        inizioPrevisto: '2026-11-16',
        finePrevista: '2026-11-27',
        pos: 'si',
        note: 'Chiavi dal portiere',
        'lav-0-parte': 'quadro',
        'lav-0-descrizione': 'Smontaggio del quadro esistente',
        'lav-0-stato': 'fatto',
        'lav-0-data': '2026-11-16',
        'lav-1-parte': 'quadro',
        'lav-1-descrizione': 'Montaggio del quadro nuovo',
        'mat-0-descrizione': 'Quadro di manovra VVVF',
        'mat-0-quantita': '1',
        'ver-paracadute-esito': 'negativo',
        tecnici: 'Bianchi, Verdi',
      });
      const firma = { s: [[10, 100, 200, 120, 400, 60, 590, 150]] };
      const firme = new Map<string, FirmaPdf>([
        ['l-abcdef01', { firma, valida: true }],
        ['v-paracadute', { firma, valida: false }],
        ['f-responsabile', { firma, valida: true }],
      ]);
      for (const set of [new Map<string, FirmaPdf>(), firme]) {
        const pdf = await renderBuonoPdf(d, options(set));
        await assertPdfA2b(pdf);
        assert.equal(await pages(pdf), 1);
      }
    });

    it('an empty sheet is still the whole form, to fill by hand', async () => {
      const pdf = await renderBuonoPdf(data({}), {
        ...options(),
        azienda: { name: 'X', buonoCodice: null, buonoClausola: null },
      });
      await assertPdfA2b(pdf);
      assert.equal(await pages(pdf), 1);
    });

    it('a long sheet continues on the next pages', async () => {
      const body: Record<string, string> = {
        note: 'n '.repeat(1500),
        interruzioni: 'c '.repeat(1500),
      };
      for (let i = 0; i < 30; i += 1) body[`lav-${i}-descrizione`] = `Lavoro ${i} `.repeat(30);
      for (let i = 0; i < 30; i += 1) body[`mat-${i}-descrizione`] = `Materiale ${i}`;
      const parsed = parseBuono(body);
      assert.ok(parsed.ok);
      const pdf = await renderBuonoPdf(parsed.data, options());
      await assertPdfA2b(pdf);
      assert.ok((await pages(pdf)) >= 2);
    });
  },
);
