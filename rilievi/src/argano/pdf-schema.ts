import { INK, MUTED } from './pdf-testata.js';
import type { Punto, SchemaAvvolgimento } from './schema-avvolgimento.js';

/**
 * Схемата на ъгъла на обхват в PDF-а на изчислението (раздел „Angolo di avvolgimento“, вдясно от редовете):
 * същите примитиви като платното във формата (`schema-avvolgimento.ts`), векторно — линии, окръжности, дъги
 * като кубични криви на Безие, стрелките на котите като запълнени триъгълници, надписите с DejaVu Sans.
 * Мерките на линиите и шрифта са в точки — не следват мащаба на схемата.
 */

export const LARGHEZZA_SCHEMA_PDF = 150;
const FONT = 6.2;
const FRECCIA = { lungo: 3.2, mezzo: 1.25 };
const SPESSORE: Record<string, number> = {
  fune: 1.3,
  puleggia: 0.9,
  raggio: 0.5,
  asse: 0.5,
  quota: 0.5,
  angolo: 0.6,
};

export function altezzaSchemaPdf(s: SchemaAvvolgimento, larghezza: number): number {
  return (s.altezza * larghezza) / s.larghezza;
}

/** Дъгата от `da` до `a` (по часовника на екрана) като криви на Безие — до четвърт окръжност всяка. */
function arco(doc: PDFKit.PDFDocument, c: Punto, r: number, da: number, a: number): void {
  const pezzi = Math.max(1, Math.ceil((a - da) / (Math.PI / 2)));
  const passo = (a - da) / pezzi;
  const k = (4 / 3) * Math.tan(passo / 4) * r;
  doc.moveTo(c[0] + r * Math.cos(da), c[1] + r * Math.sin(da));
  for (let i = 0; i < pezzi; i++) {
    const t0 = da + passo * i;
    const t1 = t0 + passo;
    const [c0, s0, c1, s1] = [Math.cos(t0), Math.sin(t0), Math.cos(t1), Math.sin(t1)];
    doc.bezierCurveTo(
      c[0] + r * c0 - k * s0,
      c[1] + r * s0 + k * c0,
      c[0] + r * c1 + k * s1,
      c[1] + r * s1 - k * c1,
      c[0] + r * c1,
      c[1] + r * s1,
    );
  }
}

/** Стрелката на котата: върхът в `punta`, тялото назад към `da`. */
function freccia(doc: PDFKit.PDFDocument, da: Punto, punta: Punto): void {
  const l = Math.hypot(punta[0] - da[0], punta[1] - da[1]);
  if (l === 0) return;
  const ux = (punta[0] - da[0]) / l;
  const uy = (punta[1] - da[1]) / l;
  const bx = punta[0] - ux * FRECCIA.lungo;
  const by = punta[1] - uy * FRECCIA.lungo;
  doc
    .polygon(
      [punta[0], punta[1]],
      [bx - uy * FRECCIA.mezzo, by + ux * FRECCIA.mezzo],
      [bx + uy * FRECCIA.mezzo, by - ux * FRECCIA.mezzo],
    )
    .fill(INK);
}

/** Схемата с горен ляв ъгъл (x0, y0) и ширина `larghezza`; връща y под нея. */
export function disegnaSchemaAvvolgimento(
  doc: PDFKit.PDFDocument,
  s: SchemaAvvolgimento,
  x0: number,
  y0: number,
  larghezza: number,
): number {
  const k = larghezza / s.larghezza;
  const p = (q: Punto): Punto => [x0 + q[0] * k, y0 + q[1] * k];
  doc.save();
  doc.lineCap('round').lineJoin('round');
  for (const e of s.elementi) {
    if (e.tipo === 'punto') {
      const [x, y] = p(e.p);
      doc.circle(x, y, 0.9).fill(INK);
      continue;
    }
    if (e.tipo === 'testo') {
      doc
        .font('Sans')
        .fontSize(FONT)
        .fillColor(e.chiave === 'nota' ? MUTED : INK);
      const riga = doc.currentLineHeight();
      const [x, y] = p(e.p);
      const alto =
        e.base === 'alto'
          ? y
          : e.base === 'centro'
            ? y - (riga * e.righe.length) / 2
            : y - riga * e.righe.length;
      e.righe.forEach((testo, i) => {
        const w = doc.widthOfString(testo);
        const sx = e.allinea === 'sinistra' ? x : e.allinea === 'centro' ? x - w / 2 : x - w;
        doc.text(testo, sx, alto + riga * i, { lineBreak: false });
      });
      continue;
    }
    doc
      .lineWidth(SPESSORE[e.ruolo] ?? 0.5)
      .strokeColor(e.ruolo === 'asse' || e.ruolo === 'raggio' ? MUTED : INK);
    if (e.ruolo === 'asse') doc.dash(2, { space: 1.6 });
    if (e.tipo === 'linea') {
      const [da, a] = [p(e.da), p(e.a)];
      doc
        .moveTo(...da)
        .lineTo(...a)
        .stroke();
      if (e.frecce) {
        freccia(doc, da, a);
        freccia(doc, a, da);
      }
    } else if (e.tipo === 'cerchio') {
      const [x, y] = p(e.c);
      doc.circle(x, y, e.r * k).stroke();
    } else {
      arco(doc, p(e.c), e.r * k, e.da, e.a);
      doc.stroke();
    }
    if (e.ruolo === 'asse') doc.undash();
  }
  doc.restore();
  return y0 + altezzaSchemaPdf(s, larghezza);
}
