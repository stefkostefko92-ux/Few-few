import PDFDocument from 'pdfkit';
import {
  disegnaAvvertenza,
  disegnaPiede,
  disegnaTestata,
  FONDO,
  fontsOf,
  inBuffer,
  INK,
  M,
  MUTED,
  W,
} from '../argano/pdf-testata.js';
import type { AziendaCartello } from '../cartelli/pdf.js';
import type { Translator } from '../i18n.js';
import type { RigaSintesi, SintesiLimitatore } from './righe.js';

/**
 * PDF-ът на изчислението за ограничителя (A4, като листа „Limitatore“ на RT-E): горе логото и данните на фирмата,
 * заглавието и уредбата; данните (година, норма, Vn, парашут); голямото число — между кои стойности се настройва
 * V1 (или защо парашутът не е допустим); скоростта на сработване с нормата и точката; предупрежденията;
 * ограничителят и въжето с OK/NO; новият ограничител; накрая предупреждението и подписът на техника. Същите
 * редове като на страницата. DejaVu Sans, вграден; долу на всяка страница — кой, кога, с какво.
 */

export interface LimitatorePdfOptions {
  sintesi: SintesiLimitatore;
  t: Translator;
  impianto: { indirizzo: string; matricola: string; numeroImpianto: string };
  salvato: { quando: string; autore: string };
  /** Кой тегли PDF-а и кога — „Generato con Rilievi Impianti da …“ на всяка страница. */
  generato: { quando: string; autore: string; build: string; impronta: string };
  testata: AziendaCartello;
  fontDir: string;
}

/**
 * Числото и мярката не се делят на два реда: твърд интервал пред „m/s“, „mm“ и „N“, а около наклонената черта —
 * „word joiner“ (U+2060, нулева ширина; DejaVu го има). Означението на нормата също остава цяло: твърд интервал
 * след „UNI“/„EN“, „punto“ и „n.“, U+2060 след тирето между цифри.
 */
export const inRiga = (testo: string) =>
  testo
    .replace(/ m\/s/g, ' m⁠/⁠s')
    .replace(/(\d) (mm|N)\b/g, '$1 $2')
    .replace(/\b(UNI|EN) (?=EN |\d)/g, '$1 ')
    .replace(/(\d)-(\d)/g, '$1-⁠$2')
    .replace(/\b(punto|n\.) (?=\d)/g, '$1 ');

export function renderCalcoloLimitatore(o: LimitatorePdfOptions): Promise<Buffer> {
  const fonts = fontsOf(o.fontDir);
  const { t, sintesi: s } = o;
  const doc = new PDFDocument({
    size: 'A4',
    margin: M,
    bufferPages: true,
    info: {
      Title: t('limitatore.titolo'),
      Author: o.testata.intestazione.nome,
      Creator: 'Rilievi Impianti — Carbon Stealth VCC',
    },
  });
  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('Sans-Bold', fonts.bold);

  let y = disegnaTestata(doc, o.testata) + 12;
  doc
    .font('Sans-Bold')
    .fontSize(16)
    .fillColor(INK)
    .text(t('limitatore.titolo'), M, y, { width: W });
  doc
    .font('Sans')
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(inRiga(t('limitatore.normativa')), M, doc.y + 2, { width: W });
  const impianto = [
    o.impianto.indirizzo,
    o.impianto.matricola && `${t('argano.matricola')} ${o.impianto.matricola}`,
    o.impianto.numeroImpianto && `${t('argano.nImpianto')} ${o.impianto.numeroImpianto}`,
  ].filter(Boolean);
  if (impianto.length)
    doc
      .font('Sans-Bold')
      .fontSize(10)
      .fillColor(INK)
      .text(impianto.join('   '), M, doc.y + 6, { width: W });
  y = doc.y + 8;

  /** Нова страница, ако следващото не се побира над долния ред. */
  const spazio = (altezza: number) => {
    if (y + altezza <= FONDO - 40) return;
    doc.addPage();
    y = M;
  };
  const etichettaW = W * 0.33;
  const valoreX = M + W * 0.35;
  const valoreW = W * 0.65;
  /** Ред „надпис — стойност“; „NO“ — удебелено и подчертано, без да разчита на цвят. */
  const riga = (r: RigaSintesi) => {
    const valore = inRiga(r.valore);
    doc.font('Sans-Bold').fontSize(9);
    const alto = Math.max(
      doc.heightOfString(valore, { width: valoreW }),
      doc.font('Sans').heightOfString(r.etichetta, { width: etichettaW }),
    );
    spazio(alto + 4);
    doc.font('Sans').fontSize(9).fillColor(MUTED).text(r.etichetta, M, y, { width: etichettaW });
    doc
      .font('Sans-Bold')
      .fillColor(INK)
      .text(valore, valoreX, y, { width: valoreW, underline: r.esito === 'no' });
    y += alto + 4;
  };
  const linea = () => {
    spazio(10);
    doc
      .lineWidth(0.8)
      .strokeColor(INK)
      .moveTo(M, y)
      .lineTo(M + W, y)
      .stroke();
    y += 6;
  };
  const titolo = (testo: string) => {
    spazio(22);
    doc.font('Sans-Bold').fontSize(10.5).fillColor(INK).text(testo, M, y, { width: W });
    y = doc.y + 3;
  };
  const paragrafo = (testo: string, bold = false, size = 9) => {
    doc.font(bold ? 'Sans-Bold' : 'Sans').fontSize(size);
    const alto = doc.heightOfString(inRiga(testo), { width: W });
    spazio(alto + 3);
    doc.fillColor(INK).text(inRiga(testo), M, y, { width: W });
    y += alto + 3;
  };

  linea();
  s.dati.forEach(riga);
  linea();
  if ('taratura' in s.esito) {
    spazio(32);
    doc.font('Sans').fontSize(9).fillColor(MUTED).text(t('limitatore.r.v1'), M, y, { width: W });
    doc
      .font('Sans-Bold')
      .fontSize(15)
      .fillColor(INK)
      .text(inRiga(s.esito.taratura), M, doc.y + 1, { width: W });
    y = doc.y + 6;
  } else paragrafo(s.esito.no, true, 11);
  s.velocita.forEach(riga);
  for (const avviso of s.avvisi) paragrafo(`${t('limitatore.r.attenzione')}: ${avviso}`, true);
  if (s.fune) {
    linea();
    titolo(t('limitatore.f.titolo'));
    s.fune.righe.forEach(riga);
    paragrafo(s.fune.nota, false, 8);
  }
  linea();
  titolo(s.requisiti.titolo);
  for (const voce of s.requisiti.voci) paragrafo(`– ${voce}`, false, 8.5);

  // Предупреждението и полето за подпис на техника; долу на всяка страница — кой, кога, с какво.
  disegnaAvvertenza(doc, t, y + 4);
  disegnaPiede(doc, t, { generato: o.generato, salvato: o.salvato });
  return inBuffer(doc);
}
