// Рисуването на „Libretto d'impianto“ — чисто, без база (`libretto.ts` събира
// данните). Обликът е този на рапорта на Rilievi (docs/spec/pdf-stile-rilievi.md,
// т. 14): главата с фирмата, вдясно заглавието и матрикулата, разделите с главни
// букви и тънка линия, данните — двойки „етикет — стойност“ в две колони.
//
// Не е задължителен по закон в този вид (D.P.R. 162/1999 не предписва образец),
// но съдържа точно това, което законът иска да е доказуемо: самоличността на
// уредбата, съобщението до Общината, периодичните проверки и извършената
// поддръжка. Затова документът го КАЗВА за себе си, горе — да минава за
// официален образец би било по-лошо от липсата му.

import { compila, type ModelloDocumenti } from "@/lib/pdf/modello";
import {
  INK,
  MUTED,
  apriFoglio,
  dataIt,
  piedi,
  righeAzienda,
  type Azienda,
  type Foglio,
} from "@/lib/pdf/parti";
import { riconosciLogo } from "@/lib/pdf/logo";
import {
  TIPO_IMPIANTO_LABEL,
  REGIME_IMPIANTO_LABEL,
} from "@/lib/normativa/impianti";
import { TIPO_INTERVENTO_LABEL } from "@/lib/normativa/interventi";
import { CONTROLLI_ART15 } from "@/lib/normativa/verifiche";

const ESITO_LABEL: Record<string, string> = {
  POSITIVO: "Positivo",
  CON_PRESCRIZIONI: "Positivo con prescrizioni",
  NEGATIVO: "Negativo",
};

const data = (d: Date | null | undefined) => (d ? dataIt(d) : "—");

export interface DatiLibretto {
  azienda: Azienda;
  /** Шаблонът на фирмата: цвят, шрифт, лого, заглавие, текстове (`modello.ts`). */
  modello?: ModelloDocumenti | null;
  impianto: {
    matricola: string;
    matricolaComune: string | null;
    comune: string | null;
    dataComunicazione: Date | null;
    tipo: string;
    regime: string;
    marca: string;
    modello: string;
    anno: number | null;
    portata: number | null;
    persone: number | null;
    velocita: string | null;
    fermate: number | null;
    stato: string;
    indirizzo: string | null;
    piano: string | null;
    dataInstallazione: Date | null;
    organismoNotificato: string | null;
    manutentoreDal: Date | null;
    prossimaRevisione: Date | null;
    condominio: {
      nome: string;
      codiceFiscale: string | null;
      indirizzo: string;
    } | null;
    amministratore: { denominazione: string; telefono: string | null } | null;
  };
  verifiche: {
    data: Date;
    tipo: string;
    esito: string;
    organismo: string | null;
    numeroVerbale: string | null;
    prescrizioni: string | null;
  }[];
  interventi: {
    numero: string;
    dataOra: Date;
    tipoIntervento: string;
    descrizione: string;
    esito: string;
    tecnico: string | null;
    firmatoAt: Date | null;
    controlli: Record<string, boolean | null>;
  }[];
  problemi: string[];
  generatoIl: Date;
}

/**
 * Главата като рапорта на Rilievi: вляво логото или наименованието и под него
 * данните на фирмата; вдясно заглавието с получер, матрикулата и датата; под
 * тях дебела линия. Връща долния край.
 */
function testata(
  foglio: Foglio,
  d: DatiLibretto,
  titolo: string,
  matricola: string,
): number {
  const { pdf, m, w, f, modello } = foglio;
  const larghezzaDestra = 230;
  const xDestra = m + w - larghezzaDestra;
  const larghezzaSinistra = w - larghezzaDestra - 16;
  let y = m;
  const info =
    modello.logo.posizione !== "nessuna" && d.azienda.logo
      ? riconosciLogo(d.azienda.logo)
      : null;
  if (d.azienda.logo && info) {
    const k = Math.min(
      Math.min(modello.logo.larghezza, larghezzaSinistra) / info.larghezza,
      46 / info.altezza,
    );
    try {
      pdf.image(Buffer.from(d.azienda.logo), m, m, {
        width: info.larghezza * k,
        height: info.altezza * k,
      });
      y = m + info.altezza * k + 4;
    } catch {
      // повреден файл не проваля досието — логото просто липсва
    }
  }
  pdf.font(f.grassetto).fontSize(12).fillColor(INK);
  pdf.text(d.azienda.ragioneSociale, m, y, { width: larghezzaSinistra });
  pdf.font(f.normale).fontSize(7).fillColor(MUTED);
  for (const r of righeAzienda(foglio, d.azienda))
    pdf.text(r, m, pdf.y, { width: larghezzaSinistra });
  const ySinistra = pdf.y;

  pdf.font(f.grassetto).fontSize(16).fillColor(modello.colore);
  pdf.text(titolo, xDestra, m, { width: larghezzaDestra, align: "right" });
  pdf.font(f.grassetto).fontSize(10).fillColor(INK);
  pdf.text(`Matricola ${matricola}`, xDestra, pdf.y + 1, {
    width: larghezzaDestra,
    align: "right",
  });
  pdf.font(f.normale).fontSize(8).fillColor(MUTED);
  const tipo =
    TIPO_IMPIANTO_LABEL[d.impianto.tipo as keyof typeof TIPO_IMPIANTO_LABEL] ??
    d.impianto.tipo;
  pdf.text(
    `${tipo} · aggiornato al ${dataIt(d.generatoIl)}`,
    xDestra,
    pdf.y + 1,
    {
      width: larghezzaDestra,
      align: "right",
    },
  );
  const linea = Math.max(ySinistra, pdf.y) + 8;
  foglio.linea(m, m + w, linea, 1.2);
  return linea + 10;
}

/** Заглавието на раздел: главни букви, получер, тънка линия под него. */
function sezione(foglio: Foglio, titolo: string): void {
  const { pdf, m, w, f } = foglio;
  foglio.spazio(48);
  foglio.y += 6;
  pdf.font(f.grassetto).fontSize(7.5).fillColor(INK);
  pdf.text(titolo.toUpperCase(), m, foglio.y, {
    width: w,
    characterSpacing: 0.6,
  });
  foglio.y = pdf.y + 2;
  foglio.linea(m, m + w, foglio.y);
  foglio.y += 5;
}

/** Двойките „етикет — стойност“ в две колони (сив етикет, получерна стойност). */
function coppie(foglio: Foglio, voci: [string, string][]): void {
  const { pdf, m, w, f } = foglio;
  const colonna = (w - 16) / 2;
  const etichetta = 116;
  // Редът е висок колкото най-високата клетка — и етикетът се пренася.
  const altezza = (e: string, v: string) => {
    pdf.font(f.normale).fontSize(8);
    const he = pdf.heightOfString(e, { width: etichetta - 6 });
    pdf.font(f.grassetto).fontSize(8);
    return Math.max(he, pdf.heightOfString(v, { width: colonna - etichetta }));
  };
  for (let i = 0; i < voci.length; i += 2) {
    const riga = voci.slice(i, i + 2);
    const h = Math.max(...riga.map(([e, v]) => altezza(e, v))) + 3;
    foglio.spazio(h);
    riga.forEach(([e, v], j) => {
      const x = m + j * (colonna + 16);
      pdf.font(f.normale).fontSize(8).fillColor(MUTED);
      pdf.text(e, x, foglio.y, { width: etichetta - 6 });
      pdf.font(f.grassetto).fontSize(8).fillColor(INK);
      pdf.text(v, x + etichetta, foglio.y, { width: colonna - etichetta });
    });
    foglio.y += h;
  }
}

export function generaLibretto(d: DatiLibretto): Promise<Buffer> {
  const matricola = d.impianto.matricolaComune ?? d.impianto.matricola;
  const { foglio, fine } = apriFoglio(d.modello, {
    Title: `Libretto impianto ${matricola}`,
    Author: d.azienda.ragioneSociale,
  });
  const { pdf, m, w, f } = foglio;
  const cfg = foglio.modello.documenti.libretto;
  const valori = {
    azienda: d.azienda.ragioneSociale,
    numero: matricola,
    data: dataIt(d.generatoIl),
    destinatario: d.impianto.condominio?.nome,
    iban: d.azienda.iban,
  };

  foglio.y = testata(foglio, d, cfg.titolo, matricola);

  // Честността за какво Е този документ идва ГОРЕ, не в бележка под линия.
  pdf.font(f.corsivo).fontSize(7).fillColor(MUTED);
  pdf.text(
    "Raccolta dei dati dell'impianto tenuti dalla ditta di manutenzione. Non sostituisce i verbali " +
      "originali delle verifiche periodiche né la dichiarazione di conformità, che restano " +
      "l'unica documentazione probante e sono conservati dal proprietario.",
    m,
    foglio.y,
    { width: w },
  );
  foglio.y = pdf.y + 8;
  foglio.paragrafo(compila(cfg.testoIniziale, valori));
  if (d.problemi.length)
    foglio.blocco("Dati mancanti", d.problemi.map((p) => `•  ${p}`).join("\n"));

  // ── Самоличност ──
  const i = d.impianto;
  sezione(foglio, "Identificazione");
  coppie(foglio, [
    ["Matricola Comune", i.matricolaComune ?? "—"],
    ["Comune", i.comune ?? "—"],
    ["Comunicazione art. 12 D.P.R. 162/1999", data(i.dataComunicazione)],
    ["Matricola interna", i.matricola],
    [
      "Regime",
      REGIME_IMPIANTO_LABEL[i.regime as keyof typeof REGIME_IMPIANTO_LABEL] ??
        i.regime,
    ],
    ["Ubicazione", i.indirizzo ?? "—"],
    [
      "Condominio",
      i.condominio ? `${i.condominio.nome} — ${i.condominio.indirizzo}` : "—",
    ],
    ["Amministratore", i.amministratore?.denominazione ?? "—"],
  ]);

  // ── Технически данни ──
  sezione(foglio, "Dati tecnici");
  coppie(foglio, [
    ["Costruttore e modello", `${i.marca} ${i.modello}`],
    ["Anno", i.anno ? String(i.anno) : "—"],
    ["Portata", i.portata ? `${i.portata} kg` : "—"],
    ["Persone", i.persone ? String(i.persone) : "—"],
    ["Velocità", i.velocita ? `${Number(i.velocita)} m/s` : "—"],
    ["Fermate", i.fermate ? String(i.fermate) : "—"],
    ["Locale macchine", i.piano ?? "—"],
    ["Installazione", data(i.dataInstallazione)],
    ["Manutenzione affidata dal", data(i.manutentoreDal)],
    ["Verifiche periodiche a cura di", i.organismoNotificato ?? "—"],
    ["Prossima verifica", data(i.prossimaRevisione)],
  ]);

  // ── Проверките ──
  sezione(foglio, "Verifiche periodiche (art. 13 e 14 D.P.R. 162/1999)");
  if (!d.verifiche.length) foglio.paragrafo("Nessuna verifica registrata.", 8);
  for (const v of d.verifiche) {
    foglio.spazio(40);
    pdf.font(f.grassetto).fontSize(8.5).fillColor(INK);
    pdf.text(
      `${dataIt(v.data)}  ·  ${ESITO_LABEL[v.esito] ?? v.esito}` +
        (v.numeroVerbale ? `  ·  verbale ${v.numeroVerbale}` : ""),
      m,
      foglio.y,
      { width: w },
    );
    pdf.font(f.normale).fontSize(7.5).fillColor(MUTED);
    pdf.text(
      `${v.tipo === "PERIODICA" ? "Periodica" : "Straordinaria"} — ${v.organismo ?? "organismo non indicato"}`,
      { width: w },
    );
    if (v.prescrizioni)
      pdf.fillColor(INK).text(`Prescrizioni: ${v.prescrizioni}`, { width: w });
    foglio.y = pdf.y + 6;
  }

  // ── Поддръжката ──
  sezione(foglio, "Interventi di manutenzione (art. 15 D.P.R. 162/1999)");
  if (!d.interventi.length)
    foglio.paragrafo("Nessun intervento registrato.", 8);
  for (const r of d.interventi) {
    foglio.spazio(50);
    pdf.font(f.grassetto).fontSize(8.5).fillColor(INK);
    pdf.text(
      `${dataIt(r.dataOra)}  ·  ${r.numero}  ·  ${
        TIPO_INTERVENTO_LABEL[
          r.tipoIntervento as keyof typeof TIPO_INTERVENTO_LABEL
        ] ?? r.tipoIntervento
      }`,
      m,
      foglio.y,
      { width: w },
    );
    pdf.font(f.normale).fontSize(8).fillColor(INK);
    pdf.text(r.descrizione, { width: w });
    // Проверките по чл. 15, ал. 4 се изписват ПОИМЕННО. Точно това се пита
    // при злополука: кое е било проверено и кога.
    const fatti = CONTROLLI_ART15.filter((c) => r.controlli[c.campo] != null);
    pdf.fontSize(7).fillColor(MUTED);
    if (fatti.length)
      pdf.text(
        fatti
          .map(
            (c) =>
              `${c.etichetta}: ${r.controlli[c.campo] ? "conforme" : "NON CONFORME"}`,
          )
          .join(" · "),
        { width: w },
      );
    pdf.text(
      `Tecnico: ${r.tecnico ?? "—"}` +
        (r.firmatoAt
          ? ` · firmato dal cliente il ${dataIt(r.firmatoAt)}`
          : " · non firmato"),
      { width: w },
    );
    foglio.y = pdf.y + 7;
  }

  foglio.paragrafo(compila(cfg.testoFinale, valori));
  const nota = compila(cfg.notaPiede, valori).trim();
  if (nota) {
    foglio.spazio(20);
    pdf.font(f.normale).fontSize(7).fillColor(MUTED);
    pdf.text(nota, m, foglio.y, { width: w });
  }
  piedi(foglio, `${cfg.titolo} · matricola ${matricola}`, d.generatoIl);
  pdf.end();
  return fine;
}
