// What is signed is what the PDF says (review of 22 December 2026): the fingerprint and the seal cover the whole
// text, the page to sign shows the whole text — the PDF cut it with "…" (a value of the "Scheda presa impianto"
// after about 85 characters, a note of the report after 400, the interruptions of the buono after 540). Here every
// text of the four signed documents is as long as its field allows, made of numbered words: each word must be in
// the PDF, on a page, above the foot. The usual documents stay one page.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { parseBuono } from '../src/buoni/form.js';
import { renderBuonoPdf } from '../src/buoni/pdf.js';
import {
  MAX as MAX_BUONO,
  MAX_LAVORI as MAX_LAVORI_BUONO,
  MAX_MATERIALI,
} from '../src/buoni/voci.js';
import { viewHelpers } from '../src/http/view.js';
import { translatorFor } from '../src/i18n.js';
import { AZIONI, MAX, MAX_LAVORI, PARTI } from '../src/interventi/lavori.js';
import { renderInterventoPdf } from '../src/interventi/pdf.js';
import type { InterventoFull } from '../src/interventi/service.js';
import {
  CAMPI,
  CAMPI_ANOMALIA,
  CONTROLLI,
  isColonna,
  MAX_ANOMALIE,
  MAX_NOTA_CONTROLLO,
} from '../src/prese/campi.js';
import { MAX as MAX_PREVENTIVO, parsePreventivo } from '../src/preventivi/form.js';
import { euro, imponibileRiga, quantitaTesto } from '../src/preventivi/importi.js';
import { renderPreventivoPdf } from '../src/preventivi/pdf.js';
import { renderPresaPdf } from '../src/prese/pdf.js';
import type { PresaFull } from '../src/prese/service.js';
import { pdfFontPaths } from '../src/schede/pdf.js';
import { renderVerbalePdf } from '../src/verbali/pdf.js';
import type { VerbaleFull } from '../src/verbali/service.js';
import { MAX_NOTA, MAX_RISERVE, PARTI_VERBALE } from '../src/verbali/voci.js';
import { assertPdfA2b } from './pdfa.js';

const t = translatorFor('it');
const fontDir = process.env.PDF_FONT_DIR ?? '/usr/share/fonts/truetype/dejavu';
const fontsHere = existsSync(pdfFontPaths(fontDir).regular);
const popplerHere = spawnSync('pdftotext', ['-v']).error === undefined;
const skip = (!fontsHere || !popplerHere) && 'DejaVu fonts or pdftotext are not installed here';
const options = { t, fmt: viewHelpers('it'), fontDir, logo: null };

const FIRMA = { s: [[10, 100, 200, 120, 400, 60, 590, 150]] };
const RAGIONE = 'Ascensori Fratelli Rossi & Figli S.r.l.';
const FIRMATARIO = 'Alessandro Montefalcone Bianchi';
const IMPRONTA = '0123456789abcdef'.repeat(4);
const COMUNE = {
  id: 'x',
  aziendaId: 'a',
  data: new Date('2026-12-20T00:00:00Z'),
  azienda: {
    id: 'a',
    name: RAGIONE,
    logoType: null,
    logoWidth: null,
    logoHeight: null,
    logoUpdatedAt: null,
  },
  firmaTecnico: FIRMA,
  firmaTecnicoNome: FIRMATARIO,
  firmaCliente: FIRMA,
  firmaClienteNome: FIRMATARIO,
  firmaSupervisore: FIRMA,
  firmaSupervisoreNome: FIRMATARIO,
  confermatoAt: new Date('2026-12-20T14:32:00Z'),
  confermatoBy: { name: 'Mario Rossi' },
  impronta: IMPRONTA,
  indirizzo: null,
  matricola: null,
  numeroImpianto: null,
};

/** Numbered words ("q12w034") up to `max` characters; with `righe` a new line every seven words. */
class Parole {
  readonly attese: string[] = [];
  private campo = 0;
  testo(max: number, righe = false): string {
    this.campo += 1;
    let s = '';
    for (let i = 1; ; i += 1) {
      const parola = `q${this.campo}w${i}`;
      const sep = i === 1 ? '' : righe && i % 7 === 0 ? '\n' : ' ';
      if (s.length + sep.length + parola.length > max) return s;
      s += sep + parola;
      this.attese.push(parola);
    }
  }
}

interface Parola {
  testo: string;
  pagina: number;
  basso: number;
  destra: number;
}

/** The words of the PDF with their page and place (poppler). */
function parole(pdf: Buffer): Parola[] {
  const out = spawnSync('pdftotext', ['-bbox', '-', '-'], { input: pdf, maxBuffer: 1 << 28 });
  assert.equal(out.status, 0, String(out.stderr));
  const lette: Parola[] = [];
  let pagina = 0;
  for (const riga of out.stdout.toString().split('\n')) {
    if (riga.includes('<page ')) pagina += 1;
    const m = /xMax="([\d.]+)" yMax="([\d.]+)">(.*)<\/word>/.exec(riga);
    if (m) lette.push({ testo: m[3]!, pagina, basso: Number(m[2]), destra: Number(m[1]) });
  }
  return lette;
}

/** Every word is there once, inside the page and above its foot; nothing was cut. */
async function tuttoNelPdf(pdf: Buffer, attese: readonly string[]): Promise<number> {
  await assertPdfA2b(pdf);
  const lette = parole(pdf);
  const viste = new Map<string, number>();
  for (const { testo, basso, destra } of lette) {
    // Two words can touch at the edge of a column: the numbered ones are read out of what poppler joins.
    for (const [parola] of testo.matchAll(/q\d+w\d+/g)) {
      viste.set(parola, (viste.get(parola) ?? 0) + 1);
      assert.ok(basso <= 841.89 - 34 + 1, `${parola} above the foot (${basso})`);
      assert.ok(destra <= 595.28 - 30, `${parola} inside the page (${destra})`);
    }
  }
  const mancano = attese.filter((p) => !viste.has(p));
  assert.deepEqual(
    mancano.slice(0, 5),
    [],
    `${mancano.length} of ${attese.length} words are missing`,
  );
  assert.deepEqual(
    lette.filter((p) => p.testo.includes('…')).map((p) => p.testo),
    [],
    'nothing is cut with "…"',
  );
  return (await PDFDocument.load(pdf)).getPageCount();
}

const testoDi = (pdf: Buffer) =>
  parole(pdf)
    .map((p) => p.testo)
    .join(' ')
    .replace(/&amp;/g, '&')
    .replace(/&apos;|&#39;/g, "'");

describe('the signed PDFs carry the whole text', { skip }, () => {
  it('scheda presa impianto: every field, note, check and anomaly', async () => {
    const p = new Parole();
    const colonne: Record<string, unknown> = {};
    const dati: Record<string, unknown> = {};
    for (const c of CAMPI) {
      const valore =
        c.tipo === 'testo' || c.tipo === 'nota'
          ? p.testo(c.max, c.tipo === 'nota')
          : c.tipo === 'data'
            ? '2026-12-20'
            : c.tipo === 'scelta'
              ? c.opzioni[0]
              : [...c.opzioni];
      if (c.k === 'data') continue;
      if (isColonna(c.k)) colonne[c.k] = valore;
      else dati[c.k] = valore;
    }
    for (const c of CONTROLLI)
      dati[c.k] = { e: c.scala === 'presenza' ? 'si' : 'anom', n: p.testo(MAX_NOTA_CONTROLLO) };
    const anomalie = Array.from({ length: MAX_ANOMALIE }, () => ({
      zona: p.testo(CAMPI_ANOMALIA.zona),
      anomalia: p.testo(CAMPI_ANOMALIA.anomalia),
      priorita: 'p1',
      azione: p.testo(CAMPI_ANOMALIA.azione),
      termine: p.testo(CAMPI_ANOMALIA.termine),
    }));
    const row = { ...COMUNE, ...colonne, dati, anomalie, esito: 'riserve' };
    const pdf = await renderPresaPdf(row as unknown as PresaFull, options);
    await tuttoNelPdf(pdf, p.attese);
    // The labels too: every one is read whole next to its value.
    const testo = testoDi(pdf).replace(/\s+/g, '');
    for (const c of CAMPI) {
      const parola = t(`prese.campo.${c.k}`).split(/\s+/).at(-1)!;
      assert.ok(testo.includes(parola), `label of ${c.k}`);
    }
  });

  it('verbale di chiusura cantiere: address, order, notes of the parts, reservations', async () => {
    const p = new Parole();
    const row = {
      ...COMUNE,
      indirizzo: p.testo(200),
      buono: p.testo(60),
      parti: Object.fromEntries(
        PARTI_VERBALE.map((k) => [k, { s: 'riserva', n: p.testo(MAX_NOTA) }]),
      ),
      documenti: {},
      esito: 'conRiserve',
      riserve: p.testo(MAX_RISERVE, true),
    };
    for (const copia of ['azienda', 'installatore'] as const)
      await tuttoNelPdf(
        await renderVerbalePdf(row as unknown as VerbaleFull, { ...options, copia }),
        p.attese,
      );
  });

  it('rapporto di intervento: the call, the works and the note to the client', async () => {
    const p = new Parole();
    const row = {
      ...COMUNE,
      numero: 42,
      oraArrivo: '08:00',
      oraFine: '12:30',
      indirizzo: p.testo(200),
      citta: p.testo(120),
      matricola: p.testo(40),
      numeroImpianto: '9'.repeat(20),
      tecnici: p.testo(300),
      motivo: 'verifica',
      trovato: 'anomalie',
      segnalazione: p.testo(500, true),
      lavori: Array.from({ length: MAX_LAVORI }, (_, i) => ({
        parte: PARTI[i % PARTI.length],
        azione: AZIONI[i % AZIONI.length],
        descrizione: p.testo(MAX.descrizione),
        quantita: p.testo(MAX.quantita),
      })),
      esito: 'sicurezza',
      prove: true,
      oreTecnico: '9999.99',
      oreTotali: '9999.99',
      note: p.testo(1000, true),
    };
    const pdf = await renderInterventoPdf(row as unknown as InterventoFull, options);
    const pagine = await tuttoNelPdf(pdf, p.attese);
    // More than a page: every page says its number.
    assert.ok(pagine >= 2, `${pagine}`);
    const testo = testoDi(pdf);
    for (let n = 1; n <= pagine; n += 1)
      assert.ok(testo.includes(`Pagina ${n} di ${pagine}`), `page ${n}`);
  });

  it('buono di lavoro: the site, the rows, safety, interruptions and notes', async () => {
    const p = new Parole();
    const body: Record<string, string> = {
      inizioPrevisto: '2026-12-01',
      finePrevista: '2026-12-20',
    };
    for (const k of [
      'numero',
      'committente',
      'indirizzo',
      'matricola',
      'riferimento',
      'responsabile',
      'tecnici',
    ] as const)
      body[k] = p.testo(MAX_BUONO[k]);
    for (const k of ['sicurezza', 'interruzioni', 'note'] as const)
      body[k] = p.testo(MAX_BUONO[k], true);
    for (let i = 0; i < MAX_LAVORI_BUONO; i += 1)
      body[`lav-${i}-descrizione`] = p.testo(MAX_BUONO.descrizione);
    for (let i = 0; i < MAX_MATERIALI; i += 1) {
      body[`mat-${i}-descrizione`] = p.testo(MAX_BUONO.materiale);
      body[`mat-${i}-quantita`] = p.testo(MAX_BUONO.quantita);
      body[`mat-${i}-fornitore`] = p.testo(MAX_BUONO.fornitore);
    }
    const parsed = parseBuono(body);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    const pdf = await renderBuonoPdf(parsed.data, {
      ...options,
      azienda: {
        name: RAGIONE,
        buonoCodice: p.testo(80),
        buonoClausola: p.testo(1000, true),
      },
      firme: new Map(),
      impronta: null,
      generatoIl: new Date('2026-12-20T10:00:00Z'),
    });
    await tuttoNelPdf(pdf, p.attese);
  });

  it('preventivo: the customer, the object, the lines, notes and conditions the customer accepts', async () => {
    const p = new Parole();
    const body: Record<string, string> = { data: '2026-12-20', clienteEmail: '' };
    for (const k of ['cliente', 'clienteIndirizzo', 'oggetto', 'impianto'] as const)
      body[k] = p.testo(MAX_PREVENTIVO[k]);
    for (const k of ['note', 'condizioni'] as const) body[k] = p.testo(MAX_PREVENTIVO[k], true);
    for (let i = 0; i < 20; i += 1) {
      body[`r-${i}-codice`] = p.testo(MAX_PREVENTIVO.codice);
      body[`r-${i}-descrizione`] = p.testo(MAX_PREVENTIVO.descrizione);
      body[`r-${i}-unita`] = p.testo(MAX_PREVENTIVO.unita);
      body[`r-${i}-quantita`] = '1';
      body[`r-${i}-prezzo`] = '10';
      body[`r-${i}-iva`] = '22';
    }
    const parsed = parsePreventivo(body);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    const pdf = await renderPreventivoPdf(parsed.data, {
      ...options,
      intestazione: { nome: `${RAGIONE} ${p.testo(80)}`, righe: [p.testo(160), p.testo(90)] },
      numero: 12,
      generatoIl: new Date('2026-12-20T10:00:00Z'),
      informativa: p.testo(4000, true),
    });
    await tuttoNelPdf(pdf, p.attese);
  });

  it('preventivo: a large quantity and a large price are never cut', async () => {
    const parsed = parsePreventivo({
      cliente: 'Condominio Via Roma 1',
      oggetto: 'Fornitura',
      data: '2026-12-20',
      'r-0-codice': 'DMG.FS5.123456-789',
      'r-0-descrizione': 'Bullone',
      'r-0-unita': 'confezioni',
      'r-0-quantita': '12345,678',
      'r-0-prezzo': '1234,56',
      'r-0-sconto': '12,75',
      'r-0-iva': '22',
    });
    assert.ok(parsed.ok, JSON.stringify(parsed));
    const pdf = await renderPreventivoPdf(parsed.data, {
      ...options,
      intestazione: { nome: RAGIONE, righe: [] },
      numero: 12,
      generatoIl: new Date('2026-12-20T10:00:00Z'),
      informativa: 'Informativa',
    });
    const lette = parole(pdf).map((w) => w.testo);
    // 12 345,678 × 1 234,56 € less 12,75%.
    const importo = euro(imponibileRiga(parsed.data.righe[0]!));
    for (const valore of [quantitaTesto(12_345_678), euro(123_456), importo, 'confezioni'])
      assert.ok(lette.includes(valore), valore);
    // A long code goes on a second line rather than in letters nobody reads.
    assert.ok(lette.join('').includes('DMG.FS5.123456-789'), lette.join(' '));
  });
});

describe('a cell of 150 one-letter lines stays on its page', { skip }, () => {
  // A row of a table is never taller than a page: past that the lines of its cell run on, divided by "/".
  const colonna = Array.from({ length: 150 }, () => 'Q').join('\n');
  const verifica = async (pdf: Buffer) => {
    await assertPdfA2b(pdf);
    const lette = parole(pdf);
    assert.equal(lette.filter((w) => w.testo === 'Q').length, 150, 'every line');
    for (const w of lette) assert.ok(w.basso <= 841.89 - 18, `${w.testo} at ${w.basso}`);
    assert.ok((await PDFDocument.load(pdf)).getPageCount() <= 2);
  };
  const generatoIl = new Date('2026-12-20T10:00:00Z');

  it('buono di lavoro', async () => {
    const parsed = parseBuono({ 'lav-0-descrizione': colonna, 'lav-1-descrizione': 'dopo' });
    assert.ok(parsed.ok);
    const azienda = { name: RAGIONE, buonoCodice: null, buonoClausola: null };
    const altro = { azienda, firme: new Map(), impronta: null, generatoIl };
    await verifica(await renderBuonoPdf(parsed.data, { ...options, ...altro }));
  });

  it('preventivo', async () => {
    const parsed = parsePreventivo({
      cliente: 'Condominio',
      oggetto: 'Fornitura',
      data: '2026-12-20',
      'r-0-descrizione': colonna,
      'r-0-quantita': '1',
      'r-0-prezzo': '10',
      'r-0-iva': '22',
    });
    assert.ok(parsed.ok);
    const intestazione = { nome: RAGIONE, righe: [] };
    const altro = { intestazione, numero: 1, generatoIl, informativa: 'Informativa' };
    await verifica(await renderPreventivoPdf(parsed.data, { ...options, ...altro }));
  });

  it('rapporto di intervento', async () => {
    const row = { ...COMUNE, numero: 1, tecnici: colonna, lavori: [], prove: true };
    const dato = { ...row, esito: 'sicurezza' } as unknown as InterventoFull;
    await verifica(await renderInterventoPdf(dato, options));
  });
});

describe('names and the fingerprint on the signed PDFs', { skip }, () => {
  const vuoto = parseBuono({ note: 'x' });
  assert.ok(vuoto.ok);
  const documenti: Record<string, () => Promise<Buffer>> = {
    presa: () =>
      renderPresaPdf(
        {
          ...COMUNE,
          cliente: null,
          esito: 'completata',
          dati: {},
          anomalie: [],
        } as unknown as PresaFull,
        options,
      ),
    verbale: () =>
      renderVerbalePdf(
        {
          ...COMUNE,
          buono: null,
          parti: {},
          documenti: {},
          esito: 'consegnato',
          riserve: null,
        } as unknown as VerbaleFull,
        { ...options, copia: 'azienda' },
      ),
    rapporto: () =>
      renderInterventoPdf(
        {
          ...COMUNE,
          numero: 1,
          lavori: [],
          prove: true,
          esito: 'sicurezza',
        } as unknown as InterventoFull,
        options,
      ),
    buono: () =>
      renderBuonoPdf(vuoto.data, {
        ...options,
        azienda: { name: RAGIONE, buonoCodice: null, buonoClausola: null },
        firme: new Map(),
        impronta: null,
        generatoIl: new Date('2026-12-20T10:00:00Z'),
      }),
  };
  for (const [nome, render] of Object.entries(documenti))
    it(`${nome}: the company and who signed are written in full, on one page`, async () => {
      const pdf = await render();
      const testo = testoDi(pdf).replace(/\s+/g, '');
      assert.ok(testo.includes(RAGIONE.replace(/\s+/g, '')), 'company');
      assert.ok(!testo.includes('…'), 'nothing cut');
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
      if (nome === 'buono') return;
      assert.equal(testo.split(FIRMATARIO.replace(/\s+/g, '')).length - 1, 2, 'both names');
      assert.ok(testo.toLowerCase().includes(IMPRONTA), 'fingerprint');
    });
});
