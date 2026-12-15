import { inRighe, INK, MUTED, unaRiga } from '../interventi/pdf-parti.js';
import type { BuonoData } from './form.js';
import { Foglio, FS, giorno, M, W, type Colonna } from './pdf-foglio.js';
import { postoFinale, postoLavoro, postoVerifica } from './posti.js';
import { FIRME_FINALI, VERIFICHE } from './voci.js';

/** Разделите на листа в реда им — от главата до клаузата долу (pdf.ts ги вика един след друг). */

/** Най-малко толкова реда с работа и с материали на листа — празните са за писане на ръка. */
const MIN_LAVORI = 4;
const MIN_MATERIALI = 2;
/** Височината на ред с работа (и празен — за писане на ръка), на проверка с подпис и на полето на подписите долу. */
const RIGA_LAVORO = 20;
const RIGA_FIRMATA = 20;
const FIRMA_FINALE = 56;

export function testata(f: Foglio, d: BuonoData): void {
  const { doc, o } = f;
  const { t } = o;
  if (o.logo) doc.image(o.logo, M, M, { fit: [170, 44] });
  else
    doc
      .font('Sans-Bold')
      .fontSize(13)
      .fillColor(INK)
      .text(unaRiga(doc, o.azienda.name, 220), M, M + 4, { lineBreak: false });
  const destra = { width: 240, align: 'right' } as const;
  const xd = M + W - 240;
  doc.font('Sans-Bold').fontSize(15).fillColor(INK).text(t('buoni.titolo'), xd, M, destra);
  if (d.numero)
    doc
      .font('Sans-Bold')
      .fontSize(10.5)
      .text(unaRiga(doc, `n. ${d.numero}`, 240), xd, doc.y + 1, destra);
  if (o.azienda.buonoCodice)
    doc
      .font('Sans')
      .fontSize(7)
      .fillColor(MUTED)
      .text(inRighe(doc, o.azienda.buonoCodice, 240, 2), xd, doc.y + 2, destra);
  f.y = Math.max(M + 48, doc.y + 6);
  f.linea(f.y, INK, 1.4);
  f.y += 6;
}

export function cantiere(f: Foglio, d: BuonoData): void {
  const { o } = f;
  const c = (k: string) => o.t(`buoni.campo.${k}`);
  f.titolo(o.t('buoni.sezione.cantiere'), 80);
  const gap = 18;
  const colW = (W - gap) / 2;
  const xs = M + colW + gap;
  const eS = f.colonnaEtichette(['committente', 'indirizzo', 'matricola'].map(c), colW * 0.4);
  const eD = f.colonnaEtichette(['riferimento', 'responsabile', 'periodo'].map(c), colW * 0.45);
  let ys = f.voce(c('committente'), d.committente, M, f.y, colW, eS, 2);
  ys = f.voce(c('indirizzo'), d.indirizzo, M, ys, colW, eS, 2);
  ys = f.voce(c('matricola'), d.matricola, M, ys, colW, eS);
  let yd = f.voce(c('riferimento'), d.riferimento, xs, f.y, colW, eD);
  yd = f.voce(c('responsabile'), d.responsabile, xs, yd, colW, eD);
  const periodo = [giorno(o, d.inizioPrevisto), giorno(o, d.finePrevista)];
  yd = f.voce(
    c('periodo'),
    periodo.some(Boolean) ? periodo.map((g) => g ?? '…').join(' – ') : null,
    xs,
    yd,
    colW,
    eD,
  );
  f.y = Math.max(ys, yd) + 4;
}

export function lavori(f: Foglio, d: BuonoData): void {
  const { o } = f;
  const t = (k: string) => o.t(`buoni.lavoro.${k}`);
  const colonne: Colonna[] = [
    { k: 'n', w: 20, label: t('numero') },
    { k: 'parte', w: W * 0.2, label: t('parte') },
    { k: 'descrizione', w: 0, label: t('descrizione') },
    { k: 'stato', w: 64, label: t('stato') },
    { k: 'data', w: 60, label: t('data') },
    { k: 'firma', w: 86, label: t('firma') },
  ];
  colonne[2]!.w = W - colonne.reduce((s, c) => s + c.w, 0);
  f.titolo(o.t('buoni.sezione.lavori'), 70);
  f.intestazione(colonne);
  const righe = Math.max(MIN_LAVORI, d.lavori.length);
  for (let i = 0; i < righe; i += 1) {
    const l = d.lavori[i];
    f.riga(
      colonne,
      {
        n: String(i + 1),
        parte: l?.parte ? o.t(`interventi.parte.${l.parte}`) : null,
        descrizione: l?.descrizione ?? null,
        stato: l?.stato ? o.t(`buoni.stato.${l.stato}`) : null,
        data: l ? giorno(o, l.data) : null,
      },
      { min: RIGA_LAVORO, grassetto: ['parte', 'stato'] },
      l ? (x, y, h) => f.firma(postoLavoro(l.id), x('firma'), y + 2, 80, h - 4) : undefined,
    );
  }
}

export function materiali(f: Foglio, d: BuonoData): void {
  const { o } = f;
  const t = (k: string) => o.t(`buoni.materiale.${k}`);
  const colonne: Colonna[] = [
    { k: 'n', w: 20, label: o.t('buoni.lavoro.numero') },
    { k: 'descrizione', w: 0, label: t('descrizione') },
    { k: 'quantita', w: 70, label: t('quantita') },
    { k: 'fornitore', w: W * 0.28, label: t('fornitore') },
  ];
  colonne[1]!.w = W - colonne.reduce((s, c) => s + c.w, 0);
  f.titolo(o.t('buoni.sezione.materiali'), 60);
  f.intestazione(colonne);
  const righe = Math.max(MIN_MATERIALI, d.materiali.length);
  for (let i = 0; i < righe; i += 1) {
    const m = d.materiali[i];
    f.riga(colonne, {
      n: String(i + 1),
      descrizione: m?.descrizione ?? null,
      quantita: m?.quantita ?? null,
      fornitore: m?.fornitore ?? null,
    });
  }
}

export function verifiche(f: Foglio, d: BuonoData): void {
  const { o } = f;
  const t = (k: string) => o.t(`buoni.verifica.${k}`);
  const colonne: Colonna[] = [
    { k: 'nome', w: 0, label: t('colonna') },
    { k: 'esito', w: 88, label: t('esito') },
    { k: 'data', w: 60, label: t('data') },
    { k: 'firma', w: 92, label: t('firma') },
  ];
  colonne[0]!.w = W - colonne.reduce((s, c) => s + c.w, 0);
  f.titolo(o.t('buoni.sezione.verifiche'), 80);
  f.intestazione(colonne);
  for (const key of VERIFICHE) {
    const v = d.verifiche[key];
    f.riga(
      colonne,
      {
        nome: t(key),
        esito: v.esito ? o.t(`buoni.esito.${v.esito}`) : null,
        data: giorno(o, v.data),
      },
      { min: o.firme.has(postoVerifica(key)) ? RIGA_FIRMATA : 0, righe: 2, grassetto: ['esito'] },
      (x, y, h) => f.firma(postoVerifica(key), x('firma'), y + 2, 86, h - 4),
    );
  }
}

/** „Sicurezza e interruzioni“, „Tempi e squadra“ и бележките: двойки „надпис — стойност“ на целия ред. */
export function resoconto(f: Foglio, d: BuonoData): void {
  const { o } = f;
  const c = (k: string) => o.t(`buoni.campo.${k}`);
  const siNo = d.pos === true ? o.t('buoni.si') : d.pos === false ? o.t('buoni.no') : null;
  const blocco = (titolo: string, voci: Array<[string, string | null, number]>) => {
    const eW = f.colonnaEtichette(
      voci.map(([k]) => c(k)),
      W * 0.4,
    );
    // Колко високо е всяко поле с текста си — заглавието не остава само в края на страницата.
    const alto = ([, valore, righe]: [string, string | null, number]) => {
      f.doc.font('Sans-Bold').fontSize(FS);
      const testo = inRighe(f.doc, valore || '—', W - eW, righe);
      return f.doc.heightOfString(testo, { width: W - eW }) + 4;
    };
    f.titolo(titolo, 26 + alto(voci[0]!));
    for (const voce of voci) {
      f.spazio(alto(voce));
      f.y = f.voce(c(voce[0]), voce[1], M, f.y, W, eW, voce[2]);
    }
  };
  blocco(o.t('buoni.sezione.sicurezza'), [
    ['pos', siNo, 1],
    ['sicurezza', d.sicurezza, 8],
    ['interruzioni', d.interruzioni, 8],
  ]);
  const quando = (g: string | null, ora: string | null) =>
    [giorno(o, g), ora].filter(Boolean).join(' · ') || null;
  blocco(o.t('buoni.sezione.tempi'), [
    ['inizioLavori', quando(d.inizioLavori, d.inizioOra), 1],
    ['fineLavori', quando(d.fineLavori, d.fineOra), 1],
    ['tecnici', d.tecnici, 2],
  ]);
  if (d.note) blocco(o.t('buoni.sezione.note'), [['note', d.note, 10]]);
}

export function firmeFinali(f: Foglio): void {
  const { doc, o } = f;
  f.titolo(o.t('buoni.sezione.firme'), FIRMA_FINALE + 40);
  const gap = 30;
  const w = (W - gap) / 2;
  FIRME_FINALI.forEach((k, i) => {
    const x = M + i * (w + gap);
    doc
      .font('Sans')
      .fontSize(FS)
      .fillColor(MUTED)
      .text(o.t(`buoni.finale.${k}`), x, f.y, { width: w, lineBreak: false });
    f.firma(postoFinale(k), x, f.y + FS + 4, w, FIRMA_FINALE - FS - 8);
    f.linea(f.y + FIRMA_FINALE, INK, 0.6, x, w);
  });
  f.y += FIRMA_FINALE + 6;
}

export function chiusura(f: Foglio): void {
  const { doc, o } = f;
  if (!o.azienda.buonoClausola) return;
  doc.font('Sans').fontSize(6.5);
  const testo = inRighe(doc, o.azienda.buonoClausola, W, 12);
  const h = doc.heightOfString(testo, { width: W }) + 8;
  f.spazio(h);
  doc.fillColor(INK).text(testo, M, f.y + 4, { width: W });
  f.y += h;
}
