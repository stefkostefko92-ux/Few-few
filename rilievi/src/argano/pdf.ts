import PDFDocument from 'pdfkit';
import type { AziendaCartello } from '../cartelli/pdf.js';
import type { Translator } from '../i18n.js';
import type { DatiArgano } from './dati.js';
import { datiPerSezione } from './dati-righe.js';
import {
  disegnaAvvertenza,
  disegnaPiede,
  disegnaTestata,
  fontsOf,
  inBuffer,
  INK,
  M,
  MUTED,
  PAGE,
  W,
} from './pdf-testata.js';
import type { SezioneRisultati } from './righe.js';
import { altezzaSchemaPdf, disegnaSchemaAvvolgimento, LARGHEZZA_SCHEMA_PDF } from './pdf-schema.js';
import { schemaAvvolgimento } from './schema-avvolgimento.js';

/**
 * PDF-ът на изчислението за аргано (A4, отделен от картата — собственикът, 31 октомври 2026): горе логото
 * и данните на фирмата, заглавието и уредбата с годината на колаудо, после входните данни в две колони
 * (`dati-righe.ts`) и раздели с резултатите (стойност, мярка, ОК/НЕ) и заключение на всеки, без редовете с
 * `pdf: false` (`righe.ts`), предупреждението и полето за подпис — на техника или на техническия директор на
 * фирмата, която прави промяната (клиентът, 23 декември 2026); долу на всяка страница кой и кога е генерирал
 * листа и кога и от кого е записано. В раздела „Angolo di avvolgimento“
 * редовете са вляво, а схемата на котите — вдясно (`pdf-schema.ts`). DejaVu Sans, вграден.
 */

export interface CalcoloPdfOptions {
  dati: DatiArgano;
  sezioni: SezioneRisultati[];
  t: Translator;
  impianto: { indirizzo: string; matricola: string; numeroImpianto: string };
  salvato: { quando: string; autore: string };
  /** Кой тегли PDF-а и кога — „Generato con Rilievi Impianti da …“ на всяка страница. */
  generato: { quando: string; autore: string; build: string; impronta: string };
  testata: AziendaCartello;
  fontDir: string;
}

export function renderCalcoloArgano(o: CalcoloPdfOptions): Promise<Buffer> {
  const fonts = fontsOf(o.fontDir);
  const doc = new PDFDocument({
    size: 'A4',
    margin: M,
    bufferPages: true,
    info: {
      Title: o.t('argano.titolo'),
      Author: o.testata.intestazione.nome,
      Creator: 'Rilievi Impianti — Carbon Stealth VCC',
    },
  });
  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('Sans-Bold', fonts.bold);
  const { t } = o;

  // Логото вляво (без лого — името), данните на фирмата вдясно.
  let y = disegnaTestata(doc, o.testata) + 14;
  doc.font('Sans-Bold').fontSize(16).fillColor(INK).text(t('argano.titolo'), M, y, { width: W });
  doc
    .font('Sans')
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(t('argano.normativa'), M, doc.y + 2, { width: W });
  const impianto = [
    o.impianto.indirizzo,
    o.impianto.matricola && `${t('argano.matricola')} ${o.impianto.matricola}`,
    o.impianto.numeroImpianto && `${t('argano.nImpianto')} ${o.impianto.numeroImpianto}`,
    // Винаги: без година личи, че липсва.
    `${t('argano.campo.annoCollaudo')} ${o.dati.annoCollaudo ?? '—'}`,
  ].filter(Boolean);
  doc
    .font('Sans-Bold')
    .fontSize(10)
    .fillColor(INK)
    .text(impianto.join('   '), M, doc.y + 6, { width: W });
  y = doc.y + 10;

  const titolo = (testo: string) => {
    if (y > PAGE.height - M - 90) {
      doc.addPage();
      y = M;
    }
    doc
      .lineWidth(0.8)
      .strokeColor(INK)
      .moveTo(M, y)
      .lineTo(M + W, y)
      .stroke();
    doc
      .font('Sans-Bold')
      .fontSize(10)
      .fillColor(INK)
      .text(testo, M, y + 4, { width: W });
    y = doc.y + 3;
  };
  // Височината на реда е по-високото от надписа и стойността (дългата стойност минава на нов ред).
  // `larga` — ширината на редовете (по-тясна, когато вдясно стои схемата на ъгъла).
  const riga = (etichetta: string, valore: string, esito?: boolean, larga = W) => {
    const larghe = { label: larga * 0.58, value: larga * 0.28 };
    doc.font('Sans').fontSize(8);
    const hLabel = doc.heightOfString(etichetta, { width: larghe.label });
    doc.font('Sans-Bold');
    const h = Math.max(hLabel, doc.heightOfString(valore, { width: larghe.value }), 10);
    if (y + h > PAGE.height - M - 14) {
      doc.addPage();
      y = M;
    }
    doc.font('Sans').fillColor(INK).text(etichetta, M, y, { width: larghe.label });
    doc.font('Sans-Bold').text(valore, M + larga * 0.6, y, { width: larghe.value, align: 'right' });
    if (esito !== undefined)
      doc.text(esito ? t('argano.r.ok') : t('argano.r.no'), M + larga * 0.89, y, {
        width: larga * 0.11,
        align: 'right',
      });
    y += h + 1.5;
  };

  // Входните данни — две двойки „надпис — стойност“ на ред; стойността взима колкото ѝ трябва (между 30 и
  // 60 % от колоната), надписът — останалото; височината на реда е по-високата от двете двойки.
  const inColonne = (righe: Array<[string, string]>) => {
    const gap = 18;
    const larga = (W - gap) / 2;
    const misura = ([etichetta, valore]: [string, string]) => {
      doc.fontSize(8);
      const value = Math.min(
        larga * 0.6,
        Math.max(larga * 0.3, doc.font('Sans-Bold').widthOfString(valore) + 2),
      );
      const label = larga - value - 6;
      const h = Math.max(
        doc.font('Sans').heightOfString(etichetta, { width: label }),
        doc.font('Sans-Bold').heightOfString(valore, { width: value }),
      );
      return { etichetta, valore, label, value, h };
    };
    for (let i = 0; i < righe.length; i += 2) {
      const coppia = righe.slice(i, i + 2).map(misura);
      const h = Math.max(10, ...coppia.map((c) => c.h));
      if (y + h > PAGE.height - M - 14) {
        doc.addPage();
        y = M;
      }
      coppia.forEach((c, j) => {
        const x = M + j * (larga + gap);
        doc.font('Sans').fillColor(INK).text(c.etichetta, x, y, { width: c.label });
        doc
          .font('Sans-Bold')
          .text(c.valore, x + larga - c.value, y, { width: c.value, align: 'right' });
      });
      y += h + 2;
    }
  };

  for (const sezione of datiPerSezione(o.dati, t)) {
    titolo(sezione.titolo);
    inColonne(sezione.righe);
    y += 2;
  }
  const schema = schemaAvvolgimento(t);
  const hSchema = altezzaSchemaPdf(schema, LARGHEZZA_SCHEMA_PDF);
  for (const sezione of o.sezioni) {
    y += 4;
    // Ъгълът от котите: схемата вдясно, цялата на страницата на раздела си.
    const conSchema = sezione.key === 'avvolgimento';
    if (conSchema && y + 20 + hSchema > PAGE.height - M - 14) {
      doc.addPage();
      y = M;
    }
    titolo(sezione.titolo);
    const inizio = y;
    const larga = conSchema ? W - LARGHEZZA_SCHEMA_PDF - 16 : W;
    if (conSchema)
      disegnaSchemaAvvolgimento(
        doc,
        schema,
        M + W - LARGHEZZA_SCHEMA_PDF,
        inizio + 2,
        LARGHEZZA_SCHEMA_PDF,
      );
    for (const r of sezione.righe) {
      if (r.pdf === false) continue;
      const valore = r.pdf ?? r.valore;
      riga(r.etichetta, r.unita ? `${valore} ${r.unita}` : valore, r.ok, larga);
    }
    doc
      .font('Sans-Bold')
      .fontSize(8)
      .fillColor(INK)
      .text(sezione.esito.testo, M, y + 1.5, { width: larga });
    y = Math.max(doc.y + 3, conSchema ? inizio + 2 + hSchema + 3 : 0);
  }
  y += 6;
  doc.font('Sans').fontSize(7.5).fillColor(MUTED).text(t('argano.nota'), M, y, { width: W });
  // Предупреждението и полето за подпис на техника; долу на всяка страница — кой, кога, с какво.
  disegnaAvvertenza(doc, t, doc.y + 8, {
    titolo: t('argano.foglio.firma'),
    qualifica: t('argano.foglio.qualifica'),
  });
  disegnaPiede(doc, t, { generato: o.generato, salvato: o.salvato }, t('argano.foglio.piede'));
  return inBuffer(doc);
}
