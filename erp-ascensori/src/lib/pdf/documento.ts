// Генератор на PDF за документите — сървърно, с pdfkit.
//
// Защо сървърно, а не „печат от браузъра": документът, който клиентът получава,
// трябва да изглежда еднакво независимо от браузър, шрифтове и настройки за
// печат, и трябва да носи данните на издателя по закон (чл. 1, ал. 3
// D.P.R. 472/1996 за DDT). Печатът от браузъра дава различен резултат при
// всеки и не може да се приложи към имейл.
//
// Обликът е този на Rilievi (docs/spec/pdf-stile-rilievi.md): главата с
// фирмата, заглавието с номера и получателят вдясно като в писмо, таблицата с
// рамки, обобщението в рамка вдясно, бележките в рамки, долният ред на всяка
// страница. Разликите между видовете (колони, обобщение, етикет на получателя)
// идват от данните, а ВИДЪТ — от шаблона на фирмата (`modello.ts`: лого, цвят,
// шрифт, полета, заглавия, текстове). Какво шаблонът НЕ може да махне, е описано
// там. Сумите НЕ се смятат тук — печата се каквото е дадено (`totals.ts`).

import {
  TITOLO_FISSO,
  compila,
  type ModelloDocumenti,
  type TipoDocumento,
} from "@/lib/pdf/modello";
import {
  INK,
  MUTED,
  apriFoglio,
  codiciFiscali,
  dataIt,
  indirizzoCompleto,
  inRighe,
  piedi,
  testataAzienda,
  unaRiga,
  type Azienda,
  type Foglio,
} from "@/lib/pdf/parti";

export type { Azienda } from "@/lib/pdf/parti";

export interface Controparte {
  denominazione: string;
  indirizzo?: string | null;
  cap?: string | null;
  citta?: string | null;
  provincia?: string | null;
  partitaIva?: string | null;
  codiceFiscale?: string | null;
}

export interface RigaDocumento {
  descrizione: string;
  quantita: string;
  /** Само за документи с цени. */
  prezzoUnitario?: string | null;
  aliquotaIva?: string | null;
  totale?: string | null;
  /** Само за DDT. */
  um?: string | null;
  peso?: string | null;
}

export interface Riepilogo {
  aliquota: string;
  imponibile: string;
  imposta: string;
}

export interface DocumentoPdf {
  /** Кой раздел от шаблона важи за документа. */
  chiave: TipoDocumento;
  /** Заглавието по подразбиране; шаблонът го сменя, освен ако е фиксирано. */
  tipo: string;
  numero: string;
  data: Date;
  oggetto?: string | null;
  azienda: Azienda;
  destinatario?: Controparte | null;
  righe: RigaDocumento[];
  /** С цени (оферта, фактура) или без (DDT). */
  conPrezzi: boolean;
  /** Обобщение по аликвота — задължително за фискален документ. */
  riepilogo?: Riepilogo[];
  totaleNetto?: string | null;
  totaleIva?: string | null;
  totaleLordo?: string | null;
  /**
   * Удържането по чл. 25-ter D.P.R. 600/1973.
   *
   * Печата се, защото получателят превежда НЕТНОТО: без реда фактурата казва
   * една сума, а по банка идва друга, и разликата се търси от две счетоводства.
   */
  ritenuta?: { aliquota: string; importo: string; netto: string } | null;
  /** Чл. 17-ter: ДДС-то се внася от публичния получател, не от нас. */
  splitPayment?: boolean;
  /** Допълнителни редове под заглавието (causale, vettore, scadenza…). */
  dettagli?: { label: string; valore: string }[];
  /** Бележките на документа — в рамка „Note“ под обобщението. */
  note?: string | null;
  /** Текст, който документът ЗАДЪЛЖИТЕЛНО носи (напр. че не е е-фактура). */
  avvertenza?: string | null;
  /** Блок за подпис: PNG (data URL) + кой е подписал. */
  firma?: {
    immagine: string;
    nome: string;
    ruolo?: string | null;
    data: Date;
    /** Подписът на техника — до този на клиента (рапортът, docs/spec/rapporto-intervento.md, т. 11). */
    tecnico?: { immagine: string; nome: string } | null;
    /** Редът на печата под подписите: кога, от кого, отпечатъкът. */
    sigillo?: string | null;
  } | null;
  /** Свободен текст преди таблицата (описание на намесата). */
  corpo?: string | null;
  /** Шаблонът на фирмата; без него — видът по подразбиране. */
  modello?: ModelloDocumenti | null;
  /** Кога е генериран — в долния ред; по подразбиране сега. */
  generatoIl?: Date;
}

/** Етикетът над получателя, по вида (т. 5 на спецификацията). */
const ETICHETTA_DESTINATARIO: Record<
  Exclude<TipoDocumento, "libretto">,
  string
> = {
  preventivo: "Spett.le",
  fattura: "Spett.le",
  ordineFornitore: "Spett.le",
  ddt: "Destinatario",
  rapportino: "Cliente",
};

const numeroIt = (v?: string | null) =>
  v === null || v === undefined
    ? "—"
    : Number(v).toLocaleString("it-IT", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const euro = (v?: string | null) =>
  v === null || v === undefined
    ? "—"
    : // До 4 десетични: цена от доставчик (0,0045 €) не бива да се печата
      // като 0,00 €. Сумите в базата са с 2 — за тях нищо не се мени.
      `${Number(v).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;

/** Количество/тегло/ставка по италиански; празното (свободен ред) остава празно. */
const quantitaIt = (v?: string | null) => {
  if (v === null || v === undefined || v === "") return v ?? "—";
  const n = Number(v);
  return Number.isNaN(n)
    ? v
    : n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
};

interface Contesto {
  foglio: Foglio;
  doc: DocumentoPdf;
  cfg: ModelloDocumenti["documenti"][TipoDocumento];
  titolo: string;
  valori: Parameters<typeof compila>[1];
}

/** Връща готовия PDF като буфер. */
export function generaPdf(doc: DocumentoPdf): Promise<Buffer> {
  const { foglio, fine } = apriFoglio(doc.modello, {
    Title: "",
    Author: doc.azienda.ragioneSociale,
  });
  const cfg = foglio.modello.documenti[doc.chiave];
  const titolo = TITOLO_FISSO.has(doc.chiave)
    ? doc.tipo
    : cfg.titolo || doc.tipo;
  foglio.pdf.info.Title = `${titolo} ${doc.numero}`;
  const c: Contesto = {
    foglio,
    doc,
    cfg,
    titolo,
    valori: {
      azienda: doc.azienda.ragioneSociale,
      numero: doc.numero,
      data: dataIt(doc.data),
      destinatario: doc.destinatario?.denominazione,
      iban: doc.azienda.iban,
      totale: doc.conPrezzi ? euro(doc.totaleLordo) : null,
    },
  };

  foglio.y = testataAzienda(foglio, doc.azienda) + 14;
  intestazione(c);
  foglio.paragrafo(compila(cfg.testoIniziale, c.valori));
  if (doc.corpo) foglio.blocco("Descrizione", doc.corpo);
  tabella(c);
  totali(c);
  if (doc.note) foglio.blocco("Note", doc.note);
  foglio.paragrafo(compila(cfg.testoFinale, c.valori));
  if (doc.firma) firma(c, doc.firma);
  else if (cfg.firmaAccettazione) accettazione(c);
  obbligatori(c);
  piedi(foglio, `${titolo} n. ${doc.numero}`, doc.generatoIl ?? new Date());

  foglio.pdf.end();
  return fine;
}

/**
 * Заглавието с номера и датата вляво, детайлите под тях; получателят вдясно
 * като в писмо; предметът на цялата ширина.
 */
function intestazione(c: Contesto): void {
  const { foglio, doc } = c;
  const { pdf, m, w, f } = foglio;
  const larghezzaDestra = 250;
  const xDestra = m + w - larghezzaDestra;
  const dest = doc.destinatario;
  // Без получател вдясно заглавието има цялата ширина.
  const larghezzaSinistra = dest ? w - larghezzaDestra - 16 : w;
  const y0 = foglio.y;

  // Заглавието на един ред: шрифтът пада от 16 до 12 pt, после се пренася.
  const testoTitolo = `${c.titolo} n. ${doc.numero}`;
  pdf.font(f.grassetto).fillColor(foglio.modello.colore);
  let dimensione = 16;
  while (
    dimensione > 12 &&
    pdf.fontSize(dimensione).widthOfString(testoTitolo) > larghezzaSinistra
  )
    dimensione -= 0.5;
  pdf.fontSize(dimensione);
  const titolo = inRighe(pdf, testoTitolo, larghezzaSinistra, 2);
  pdf.text(titolo, m, y0, { width: larghezzaSinistra });
  pdf.font(f.normale).fontSize(8.5).fillColor(INK);
  pdf.text(`del ${dataIt(doc.data)}`, m, pdf.y + 3, {
    width: larghezzaSinistra,
  });
  for (const d of doc.dettagli ?? [])
    pdf.text(`${d.label}: ${d.valore}`, m, pdf.y + 1, {
      width: larghezzaSinistra,
    });
  const ySinistra = pdf.y;

  let yDestra = y0;
  if (dest) {
    pdf.font(f.normale).fontSize(7).fillColor(MUTED);
    pdf.text(
      ETICHETTA_DESTINATARIO[doc.chiave as keyof typeof ETICHETTA_DESTINATARIO],
      xDestra,
      yDestra,
      { width: larghezzaDestra },
    );
    pdf.font(f.grassetto).fontSize(9.5).fillColor(INK);
    pdf.text(
      inRighe(pdf, dest.denominazione, larghezzaDestra, 2),
      xDestra,
      pdf.y + 1,
      { width: larghezzaDestra },
    );
    pdf.font(f.normale).fontSize(8);
    for (const r of [indirizzoCompleto(dest), codiciFiscali(dest)])
      if (r) pdf.text(r, xDestra, pdf.y, { width: larghezzaDestra });
    yDestra = pdf.y;
  }
  foglio.y = Math.max(ySinistra, yDestra) + 12;

  if (doc.oggetto) {
    pdf.font(f.grassetto).fontSize(9).fillColor(INK);
    pdf.text(inRighe(pdf, `Oggetto: ${doc.oggetto}`, w, 3), m, foglio.y, {
      width: w,
    });
    foglio.y = pdf.y + 10;
  }
}

interface Colonna {
  titolo: string;
  w: number;
  a: "left" | "right" | "center";
  valore: (r: RigaDocumento) => string;
}

function colonne(c: Contesto): Colonna[] {
  const { doc } = c;
  const conUm = !doc.conPrezzi || doc.righe.some((r) => r.um);
  const um: Colonna = {
    titolo: "U.M.",
    w: 34,
    a: "center",
    valore: (r) => r.um ?? "",
  };
  const quantita: Colonna = {
    titolo: "Quantità",
    w: 50,
    a: "right",
    valore: (r) => quantitaIt(r.quantita),
  };
  const fisse = doc.conPrezzi
    ? [
        ...(conUm ? [um] : []),
        quantita,
        {
          titolo: "Prezzo unit.",
          w: 70,
          a: "right" as const,
          valore: (r: RigaDocumento) => euro(r.prezzoUnitario),
        },
        {
          titolo: "Importo",
          w: 74,
          a: "right" as const,
          valore: (r: RigaDocumento) => euro(r.totale),
        },
        {
          titolo: "IVA %",
          w: 36,
          a: "right" as const,
          valore: (r: RigaDocumento) =>
            r.aliquotaIva ? quantitaIt(r.aliquotaIva) : "—",
        },
      ]
    : [
        um,
        quantita,
        ...(doc.chiave === "ddt"
          ? [
              {
                titolo: "Peso (kg)",
                w: 60,
                a: "right" as const,
                valore: (r: RigaDocumento) =>
                  r.peso ? quantitaIt(r.peso) : "—",
              },
            ]
          : []),
      ];
  const occupato = fisse.reduce((s, x) => s + x.w, 0);
  return [
    {
      titolo: "Descrizione",
      w: c.foglio.w - occupato,
      a: "left",
      valore: (r) => r.descrizione,
    },
    ...fisse,
  ];
}

/** Таблицата на редовете — клетки с рамка, главата наново на всяка страница. */
function tabella(c: Contesto): void {
  const { foglio, doc } = c;
  const { pdf, m, f } = foglio;
  const col = colonne(c);
  const testa = () => {
    foglio.rect(m, foglio.y, foglio.w, 15, true);
    let x = m;
    pdf.font(f.grassetto).fontSize(6.8).fillColor(INK);
    for (const k of col) {
      pdf.text(unaRiga(pdf, k.titolo, k.w - 6), x + 3, foglio.y + 4.5, {
        width: k.w - 6,
        align: k.a,
        lineBreak: false,
      });
      x += k.w;
    }
    foglio.y += 15;
  };
  foglio.spazio(15 + 18);
  testa();

  const righe = doc.righe.length
    ? doc.righe
    : [{ descrizione: "Nessuna riga", quantita: "" }];
  for (const r of righe) {
    pdf.font(f.normale).fontSize(8);
    // Описание до половин страница — по-дългото не би се събрало и на цяла.
    const descrizione = inRighe(pdf, r.descrizione, col[0].w - 6, 30);
    const h = Math.max(
      16,
      pdf.heightOfString(descrizione, { width: col[0].w - 6 }) + 7,
    );
    foglio.spazio(h, testa);
    let x = m;
    for (const [i, k] of col.entries()) {
      foglio.rect(x, foglio.y, k.w, h);
      pdf.font(f.normale).fontSize(8).fillColor(INK);
      if (i === 0)
        pdf.text(descrizione, x + 3, foglio.y + 4, { width: k.w - 6 });
      else if (doc.righe.length)
        pdf.text(unaRiga(pdf, k.valore(r), k.w - 6), x + 3, foglio.y + 4, {
          width: k.w - 6,
          align: k.a,
          lineBreak: false,
        });
      x += k.w;
    }
    foglio.y += h;
  }
  foglio.y += 10;
}

/** Обобщението в рамка вдясно: по ставка, общите, „Totale“; удръжката и нетното. */
function totali(c: Contesto): void {
  const { foglio, doc } = c;
  if (!doc.conPrezzi) return;
  const { pdf, m, w, f } = foglio;
  const pct = (v: string) =>
    Number(v).toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const righe: [string, string, boolean][] = [];
  // Riepilogo IVA по аликвота — това е формата, която фискът очаква, и
  // основата на XML за SDI. Сумиране по редове дава ±1 цент разлика.
  for (const r of doc.riepilogo ?? []) {
    righe.push([
      `Imponibile IVA ${pct(r.aliquota)}%`,
      euro(r.imponibile),
      false,
    ]);
    righe.push([`IVA ${pct(r.aliquota)}%`, euro(r.imposta), false]);
  }
  righe.push(["Totale imponibile", euro(doc.totaleNetto), false]);
  righe.push([
    doc.splitPayment ? "IVA (scissione dei pagamenti)" : "Totale IVA",
    euro(doc.totaleIva),
    false,
  ]);
  righe.push(["Totale", `€ ${numeroIt(doc.totaleLordo)}`, true]);
  // Удържането и нетното за плащане. Без тях получателят вижда една сума, а
  // превежда друга — и двете счетоводства търсят разликата.
  if (doc.ritenuta) {
    righe.push([
      `Ritenuta d'acconto ${pct(doc.ritenuta.aliquota)}%`,
      `− ${euro(doc.ritenuta.importo)}`,
      false,
    ]);
    righe.push(["Netto a pagare", `€ ${numeroIt(doc.ritenuta.netto)}`, true]);
  } else if (doc.splitPayment) {
    righe.push(["Netto a pagare", `€ ${numeroIt(doc.totaleNetto)}`, true]);
  }

  const larghezza = 240;
  const x = m + w - larghezza;
  const h = righe.length * 14 + 6;
  foglio.spazio(h);
  foglio.rect(x, foglio.y, larghezza, h);
  let y = foglio.y + 4;
  for (const [etichetta, valore, grassetto] of righe) {
    if (grassetto) foglio.linea(x, x + larghezza, y - 2);
    pdf
      .font(grassetto ? f.grassetto : f.normale)
      .fontSize(grassetto ? 9.5 : 8)
      .fillColor(grassetto ? INK : MUTED);
    pdf.text(unaRiga(pdf, etichetta, larghezza - 110), x + 6, y + 1, {
      lineBreak: false,
    });
    pdf.fillColor(INK).text(valore, x + larghezza - 104, y + 1, {
      width: 98,
      align: "right",
      lineBreak: false,
    });
    y += 14;
  }
  foglio.y += h + 10;
}

/**
 * Празните места за подпис: „Per accettazione“ (офертата се връща подписана и
 * подпечатана) или „Per ricevuta della merce“ (DDT) — денят и подписът на ръка.
 */
function accettazione(c: Contesto): void {
  const { foglio } = c;
  const { pdf, m, w, f } = foglio;
  const ddt = c.doc.chiave === "ddt";
  const h = 62;
  foglio.spazio(h + 16);
  pdf
    .font(f.grassetto)
    .fontSize(8.5)
    .fillColor(INK)
    .text(ddt ? "Per ricevuta della merce" : "Per accettazione", m, foglio.y, {
      lineBreak: false,
    });
  foglio.y += 13;
  const larghezzaData = 150;
  foglio.rect(m, foglio.y, larghezzaData, h);
  foglio.rect(m + larghezzaData, foglio.y, w - larghezzaData, h);
  pdf.font(f.normale).fontSize(6.5).fillColor(MUTED);
  pdf.text("Data", m + 4, foglio.y + 3, { lineBreak: false });
  pdf.text(
    ddt ? "Firma del destinatario" : "Timbro e firma del cliente",
    m + larghezzaData + 4,
    foglio.y + 3,
    { lineBreak: false },
  );
  foglio.y += h + 8;
}

/** Един подпис в рамка с името отгоре. */
function riquadroFirma(
  c: Contesto,
  x: number,
  y: number,
  larghezza: number,
  h: number,
  prefisso: string,
  nome: string,
  immagine: string,
): void {
  const { foglio } = c;
  const { pdf, f } = foglio;
  pdf.font(f.normale).fontSize(8).fillColor(MUTED);
  const largoPrefisso = pdf.widthOfString(prefisso);
  pdf.text(prefisso, x, y, { lineBreak: false });
  pdf.font(f.grassetto).fillColor(INK);
  pdf.text(
    unaRiga(pdf, nome, larghezza - largoPrefisso),
    x + largoPrefisso,
    y,
    {
      lineBreak: false,
    },
  );
  const alto = y + 12;
  foglio.rect(x, alto, larghezza, h);
  try {
    pdf.image(immagine, x + 4, alto + 4, {
      fit: [larghezza - 8, h - 8],
      align: "center",
      valign: "center",
    });
  } catch {
    // Повреден подпис не бива да проваля целия документ.
    pdf
      .font(f.corsivo)
      .fontSize(8)
      .fillColor(MUTED)
      .text("(firma non disponibile)", x + 6, alto + h / 2 - 4, {
        lineBreak: false,
      });
  }
}

/** Подписите — доказателството, че работата е приета; при рапорта — двата една до друга и печатът под тях. */
function firma(c: Contesto, fi: NonNullable<DocumentoPdf["firma"]>): void {
  const { foglio } = c;
  const { pdf, m, w, f } = foglio;
  const h = 60;
  const larghezza = fi.tecnico ? (w - 16) / 2 : 240;
  // Блокът отива цял на нова страница: подпис, разделен от името си, не върши работа.
  foglio.spazio(h + (fi.sigillo ? 48 : 34));
  const y = foglio.y;
  if (fi.tecnico) {
    riquadroFirma(
      c,
      m,
      y,
      larghezza,
      h,
      "Il tecnico: ",
      fi.tecnico.nome,
      fi.tecnico.immagine,
    );
    riquadroFirma(
      c,
      m + larghezza + 16,
      y,
      larghezza,
      h,
      "Per il cliente: ",
      fi.nome,
      fi.immagine,
    );
  } else
    riquadroFirma(
      c,
      m,
      y,
      larghezza,
      h,
      "Firma del cliente: ",
      fi.nome,
      fi.immagine,
    );
  const x = fi.tecnico ? m + larghezza + 16 : m;
  pdf
    .font(f.normale)
    .fontSize(7)
    .fillColor(MUTED)
    .text(
      [fi.ruolo, `firmato il ${dataIt(fi.data)}`].filter(Boolean).join(" · "),
      x,
      y + 12 + h + 3,
      { width: larghezza },
    );
  foglio.y = y + 12 + h + 18;
  if (fi.sigillo) {
    pdf
      .font(f.normale)
      .fontSize(7)
      .fillColor(INK)
      .text(fi.sigillo, m, foglio.y, { width: w });
    foglio.y += 14;
  }
}

/**
 * Задължителното долу, на последната страница, цяло: IBAN (по шаблона), REA и
 * капиталът (чл. 2250 c.c. — винаги, когато са попълнени), бележката на шаблона
 * и на фирмата, предупреждението на документа в рамка. Предупреждението не е
 * козметика: документ, който НЕ е минал през SDI, не бива да изглежда като
 * издадена електронна фактура.
 */
function obbligatori(c: Contesto): void {
  const { foglio, doc, cfg } = c;
  const { pdf, m, w, f } = foglio;
  const parti = [
    cfg.mostraIban && doc.azienda.iban && `IBAN ${doc.azienda.iban}`,
    doc.azienda.rea && `REA ${doc.azienda.rea}`,
    doc.azienda.capitaleSociale && `Cap. soc. ${doc.azienda.capitaleSociale}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const testi = [
    parti,
    compila(cfg.notaPiede, c.valori).trim(),
    doc.azienda.notePiePagina?.trim() ?? "",
  ].filter(Boolean);
  const avvertenza = doc.avvertenza?.trim() ?? "";

  pdf.font(f.normale).fontSize(7);
  const hTesti = testi.reduce(
    (s, t) => s + pdf.heightOfString(t, { width: w }) + 2,
    0,
  );
  const hAvvertenza = avvertenza
    ? pdf.heightOfString(avvertenza, { width: w - 10 }) + 10
    : 0;
  if (!hTesti && !hAvvertenza) return;
  const h = hTesti + hAvvertenza + (hTesti && hAvvertenza ? 6 : 0) + 6;
  foglio.spazio(h + 8);
  // Притиснато до долния ред — както бележка под линия. Височината е мерена:
  // долното поле се нулира за момента, за да не отвори pdfkit страница заради
  // закръгляне на последния ред.
  const fondoPagina = pdf.page.margins.bottom;
  pdf.page.margins.bottom = 0;
  let y = foglio.fondo - h;
  foglio.linea(m, m + w, y);
  y += 6;
  pdf.font(f.normale).fontSize(7).fillColor(MUTED);
  for (const t of testi) {
    pdf.text(t, m, y, { width: w });
    y = pdf.y + 2;
  }
  if (avvertenza) {
    if (hTesti) y += 4;
    foglio.rect(m, y, w, hAvvertenza);
    pdf.fillColor(INK).text(avvertenza, m + 5, y + 5, { width: w - 10 });
  }
  pdf.page.margins.bottom = fondoPagina;
  foglio.y = foglio.fondo;
}
