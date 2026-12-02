// Сглобява данните за PDF от базата — общо за четирите типа документ.
//
// Отделено от самия генератор, за да може оформлението да се тества без база,
// а заявките да се преизползват от бъдещия експорт за SDI.

import { prisma } from "@/lib/prisma";
import { riepilogoIva, toCents, fromCents } from "@/lib/totals";
import { calcolaRitenuta } from "@/lib/fiscale/ritenuta";
import { plurale, dataOraIt } from "@/lib/format";
import { includeRapporto } from "@/lib/rapporto/conferma-db";
import {
  ETICHETTA,
  istantaneaDa,
  type Istantanea,
} from "@/lib/rapporto/impronta";
import type { StatoSigillo } from "@/lib/rapporto/sigillo";
import {
  ETICHETTA_AZIONE,
  ETICHETTA_PARTE,
  ETICHETTA_STATO_ARRIVO,
  ETICHETTA_STATO_PARTENZA,
  lavoriSalvati,
} from "@/lib/rapporto/lavori";
import { CONTROLLI_ART15 } from "@/lib/normativa/verifiche";
import {
  TIPO_INTERVENTO_LABEL,
  type TipoIntervento,
} from "@/lib/normativa/interventi";
import type {
  Azienda,
  Controparte,
  DocumentoPdf,
  RigaDocumento,
} from "@/lib/pdf/documento";
import { leggiModello, type ModelloDocumenti } from "@/lib/pdf/modello";
import {
  AVVERTENZA_ORDINE_FORNITORE,
  totaleRigaCents,
} from "@/lib/ordini-fornitore";

/**
 * Данните на издаващата фирма и нейният шаблон за документите.
 *
 * Ако още не са попълнени, документът НЕ се отказва — връща се минимален
 * запис с явно указание. Празен документ е по-лош от документ с липсващо
 * поле: първият блокира работата, вторият показва какво трябва да се допълни.
 */
export async function datiStampa(
  tenantId: string | null,
): Promise<{ azienda: Azienda; modello: ModelloDocumenti }> {
  const d = await prisma.datiAzienda.findFirst({ where: { tenantId } });
  if (d) return { azienda: d, modello: leggiModello(d.modelloDocumenti) };
  return {
    azienda: {
      ragioneSociale: "— Dati azienda non configurati —",
      notePiePagina:
        "Completare i dati aziendali in Impostazioni: sono obbligatori sui documenti di trasporto (art. 1 D.P.R. 472/1996).",
    },
    modello: leggiModello(null),
  };
}

function controparte(
  a: {
    ragioneSociale: string | null;
    nome: string;
    cognome: string | null;
    indirizzo: string | null;
    cap: string | null;
    citta: string | null;
    provincia: string | null;
    partitaIva: string | null;
    codiceFiscale: string | null;
  } | null,
): Controparte | null {
  if (!a) return null;
  return {
    denominazione: a.ragioneSociale ?? `${a.nome} ${a.cognome ?? ""}`.trim(),
    indirizzo: a.indirizzo,
    cap: a.cap,
    citta: a.citta,
    provincia: a.provincia,
    partitaIva: a.partitaIva,
    codiceFiscale: a.codiceFiscale,
  };
}

const righeConPrezzi = (
  voci: {
    descrizione: string;
    quantita: unknown;
    prezzoUnitario: unknown;
    aliquotaIva: unknown;
    totale: unknown;
  }[],
): RigaDocumento[] =>
  voci.map((v) => ({
    descrizione: v.descrizione,
    quantita: String(v.quantita),
    prezzoUnitario: String(v.prezzoUnitario),
    aliquotaIva: String(v.aliquotaIva),
    totale: String(v.totale),
  }));

/** Оферта. */
export async function pdfPreventivo(
  id: string,
  tenantId: string | null,
): Promise<DocumentoPdf | null> {
  const p = await prisma.preventivo.findFirst({
    where: { id, tenantId },
    include: {
      amministratore: true,
      voci: { orderBy: { ordine: "asc" } },
      impianto: true,
    },
  });
  if (!p) return null;
  const voci = p.voci.map((v) => ({
    quantita: v.quantita.toString(),
    prezzoUnitario: v.prezzoUnitario.toString(),
    aliquotaIva: v.aliquotaIva.toString(),
  }));
  return {
    chiave: "preventivo",
    tipo: "Preventivo",
    numero: p.numero,
    data: p.createdAt,
    oggetto: p.oggetto,
    ...(await datiStampa(tenantId)),
    destinatario: controparte(p.amministratore),
    righe: righeConPrezzi(p.voci),
    conPrezzi: true,
    riepilogo: riepilogoIva(voci),
    totaleNetto: p.totaleNetto.toString(),
    totaleIva: p.totaleIva.toString(),
    totaleLordo: p.totaleLordo.toString(),
    dettagli: [
      {
        label: "Validità",
        valore: plurale(p.validitaGiorni, "giorno", "giorni"),
      },
      ...(p.impianto
        ? [{ label: "Impianto", valore: p.impianto.matricola }]
        : []),
    ],
    note: p.note,
  };
}

/** Фактура. */
export async function pdfFattura(
  id: string,
  tenantId: string | null,
): Promise<DocumentoPdf | null> {
  const f = await prisma.fattura.findFirst({
    where: { id, tenantId },
    include: {
      condominio: true,
      amministratore: true,
      voci: { orderBy: { ordine: "asc" } },
      ordineLavoro: true,
    },
  });
  if (!f) return null;
  const voci = f.voci.map((v) => ({
    quantita: v.quantita.toString(),
    prezzoUnitario: v.prezzoUnitario.toString(),
    aliquotaIva: v.aliquotaIva.toString(),
  }));

  const imponibile = toCents(f.totaleNetto);
  const imposta = toCents(f.totaleIva);
  const r = f.ritenuta
    ? calcolaRitenuta(imponibile, imposta, toCents(f.ritenutaAliquota))
    : null;

  return {
    chiave: "fattura",
    tipo: f.tipo === "EMESSA" ? "Documento contabile" : "Fattura ricevuta",
    numero: f.numero,
    data: f.data,
    oggetto: f.oggetto,
    ...(await datiStampa(tenantId)),
    // Получателят е кондоминиумът, когато го има: администраторът само го
    // представлява и НЕ е страна по документа.
    destinatario: f.condominio
      ? {
          denominazione: f.condominio.nome,
          indirizzo: f.condominio.indirizzo,
          cap: f.condominio.cap,
          citta: f.condominio.citta,
          provincia: f.condominio.provincia,
          partitaIva: null,
          codiceFiscale: f.condominio.codiceFiscale,
        }
      : controparte(f.amministratore),
    righe: righeConPrezzi(f.voci),
    conPrezzi: true,
    riepilogo: riepilogoIva(voci),
    totaleNetto: f.totaleNetto.toString(),
    totaleIva: f.totaleIva.toString(),
    totaleLordo: f.totaleLordo.toString(),
    ritenuta: r
      ? {
          aliquota: f.ritenutaAliquota.toString(),
          importo: fromCents(r.importo),
          netto: fromCents(f.splitPayment ? imponibile - r.importo : r.netto),
        }
      : null,
    splitPayment: f.splitPayment,
    dettagli: [
      ...(f.dataScadenza
        ? [
            {
              label: "Scadenza",
              valore: f.dataScadenza.toISOString().slice(0, 10),
            },
          ]
        : []),
      ...(f.ordineLavoro
        ? [{ label: "Ordine", valore: f.ordineLavoro.numero }]
        : []),
      ...(f.condominio && f.amministratore
        ? [
            {
              label: "Amministratore",
              valore:
                f.amministratore.ragioneSociale ??
                `${f.amministratore.nome} ${f.amministratore.cognome ?? ""}`.trim(),
            },
          ]
        : []),
      { label: "Stato", valore: f.stato },
    ],
    note: f.note,
    // Продуктът не изпраща през SDI. Документ, който изглежда като издадена
    // електронна фактура, но не е минал през SDI, се третира като НЕИЗДАДЕН
    // (чл. 6 D.Lgs. 471/1997) — затова го пише на самия лист.
    avvertenza:
      f.tipo === "EMESSA"
        ? "Documento generato dal gestionale a uso interno e per il cliente. NON costituisce fattura elettronica: la trasmissione al Sistema di Interscambio va effettuata tramite il proprio intermediario."
        : null,
  };
}

/** DDT — реквизитите по чл. 1, ал. 3 D.P.R. 472/1996. */
export async function pdfDdt(
  id: string,
  tenantId: string | null,
): Promise<DocumentoPdf | null> {
  const d = await prisma.ddt.findFirst({
    where: { id, tenantId },
    include: { righe: { orderBy: { ordine: "asc" } }, ordineLavoro: true },
  });
  if (!d) return null;
  return {
    chiave: "ddt",
    tipo: "Documento di trasporto",
    numero: d.numero,
    data: d.data,
    oggetto: null,
    ...(await datiStampa(tenantId)),
    // Получателят на DDT е свободен текст в модела — показва се както е въведен.
    destinatario: d.destinatario
      ? { denominazione: d.destinatario, indirizzo: d.indirizzoConsegna }
      : null,
    righe: d.righe.map((r) => ({
      descrizione: r.descrizione,
      quantita: String(r.quantita),
      um: r.um,
      peso: r.peso?.toString() ?? null,
    })),
    conPrezzi: false,
    dettagli: [
      { label: "Causale del trasporto", valore: d.causale ?? "—" },
      { label: "Trasporto a cura di", valore: d.vettore ?? "mittente" },
      // Часът е върху ХАРТИЯТА, не само в базата: това е екземплярът, който
      // пътува с камиона и който проверяващият чете.
      {
        label: "Inizio del trasporto",
        valore: dataOraIt(d.inizioTrasporto),
      },
      ...(d.ordineLavoro
        ? [{ label: "Ordine", valore: d.ordineLavoro.numero }]
        : []),
    ],
    note: d.note,
    avvertenza:
      "Verificare che i dati del cedente e del cessionario siano completi: sono richiesti dall'art. 1, comma 3, D.P.R. 472/1996.",
  };
}

/** Отчет за намесата — документът, който клиентът подписва на място. */
export async function pdfRapportino(
  id: string,
  tenantId: string | null,
  statoSigillo?: StatoSigillo | null,
): Promise<DocumentoPdf | null> {
  const r = await prisma.rapportino.findFirst({
    where: { id, tenantId },
    include: includeRapporto,
  });
  if (!r) return null;

  const ESITO: Record<string, string> = {
    RISOLTO: "Risolto",
    DA_COMPLETARE: "Da completare",
    RINVIATO: "Rinviato",
    NON_RISOLVIBILE: "Non risolvibile",
  };
  // След потвърждението листът рисува САМО снимката (docs/spec/rapporto-intervento.md, т. 2): преименуван артикул
  // или анонимизиран техник не сменят подписания документ.
  const ist: Istantanea =
    r.confermatoAt && r.istantanea
      ? (r.istantanea as unknown as Istantanea)
      : istantaneaDa(r, r.firmatarioRuolo);
  const lavori = lavoriSalvati(r.lavori);
  const sn = (v: boolean | null) =>
    v === true ? "Sì" : v === false ? "No" : null;
  const controlli = CONTROLLI_ART15.filter(
    (c) => r[c.campo] === true || r[c.campo] === false,
  ).map((c) => `${c.etichetta}: ${r[c.campo] ? "conforme" : "NON conforme"}`);
  const note = [
    controlli.length && `Verifiche art. 15\n${controlli.join("\n")}`,
    r.noteCliente && `Note per il cliente\n${r.noteCliente}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const nuovo = r.etichettaSigillo === ETICHETTA && r.confermatoAt;
  const chi =
    nuovo && r.confermatoDa
      ? await prisma.user.findUnique({
          where: { id: r.confermatoDa },
          select: { nome: true, cognome: true },
        })
      : null;
  const verifica =
    statoSigillo === "impossibile"
      ? " · verifica del sigillo impossibile (chiave sconosciuta)"
      : "";
  const sigillo =
    r.confermatoAt && r.impronta
      ? nuovo
        ? `Firmato e confermato il ${dataOraIt(r.confermatoAt)}${chi ? ` da ${chi.nome} ${chi.cognome}` : ""} · impronta ${r.impronta}${verifica}`
        : `Firmato prima del sigillo · sigillato il ${dataOraIt(r.confermatoAt)} · impronta ${r.impronta}${verifica}`
      : null;

  return {
    chiave: "rapportino",
    tipo: "Rapportino di intervento",
    numero: r.numero,
    data: r.dataOra,
    oggetto: ist.ordine.oggetto,
    ...(await datiStampa(tenantId)),
    destinatario: null,
    corpo: r.descrizione,
    // „Lavori eseguiti“ по части, после вложеното — първо артикулите ОТ СКЛАДА (с количество; те са свалили
    // наличността), после свободният текст. Листът казва СЪЩОТО, което казва системата: клиентът подписва него.
    righe: [
      ...lavori.map((l) => ({
        descrizione: [
          ETICHETTA_PARTE[l.parte],
          ETICHETTA_AZIONE[l.azione],
          l.descrizione,
        ]
          .filter(Boolean)
          .join(" · "),
        quantita: l.quantita,
      })),
      ...ist.materiali.map((m) => ({
        descrizione: `${m.codice} — ${m.nome}`,
        quantita: m.quantita,
      })),
      ...(r.materiali
        ? r.materiali
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .map((descrizione) => ({ descrizione, quantita: "" }))
        : []),
    ],
    conPrezzi: false,
    dettagli: [
      { label: "Ordine di lavoro", valore: ist.ordine.numero },
      ...(ist.impianto
        ? [
            {
              label: "Impianto",
              valore: `${ist.impianto.matricola}${ist.impianto.indirizzo ? ` — ${ist.impianto.indirizzo}` : ""}`,
            },
          ]
        : []),
      {
        label: "Tecnici",
        valore: [ist.tecnico, r.altriTecnici].filter(Boolean).join(", ") || "—",
      },
      ...(r.oraArrivo || r.oraFine
        ? [
            {
              label: "Orario",
              valore: `${r.oraArrivo ?? "—"} – ${r.oraFine ?? "—"}`,
            },
          ]
        : []),
      {
        label: "Motivo",
        valore:
          TIPO_INTERVENTO_LABEL[r.tipoIntervento as TipoIntervento] ??
          r.tipoIntervento,
      },
      ...(r.segnalato ? [{ label: "Segnalato", valore: r.segnalato }] : []),
      ...(r.statoArrivo
        ? [
            {
              label: "All'arrivo",
              valore: ETICHETTA_STATO_ARRIVO[r.statoArrivo],
            },
          ]
        : []),
      ...(sn(r.proveFunzionamento)
        ? [
            {
              label: "Prove di funzionamento",
              valore: sn(r.proveFunzionamento) as string,
            },
          ]
        : []),
      ...(r.statoPartenza
        ? [
            {
              label: "Alla partenza",
              valore: ETICHETTA_STATO_PARTENZA[r.statoPartenza],
            },
          ]
        : []),
      { label: "Ore di lavoro", valore: r.oreLavoro.toString() },
      { label: "Esito", valore: ESITO[r.esito] ?? r.esito },
    ],
    note: note || null,
    firma:
      r.firmaCliente && r.firmatoAt
        ? {
            immagine: r.firmaCliente,
            nome: r.firmatarioNome ?? "—",
            // Под печата са ролята от снимката и истинският час на подписа (при старите — отпреди печата).
            ruolo: r.confermatoAt ? ist.ruoloFirmatario : r.firmatarioRuolo,
            data: r.firmatoAt,
            tecnico:
              nuovo && r.firmaTecnico
                ? { immagine: r.firmaTecnico, nome: r.firmaTecnicoNome ?? "—" }
                : null,
            sigillo,
          }
        : null,
    // Неподписаният отчет не доказва приемане — казва го на самия лист.
    avvertenza: r.firmatoAt
      ? null
      : "Rapportino non ancora firmato dal cliente: non costituisce accettazione dell'intervento.",
  };
}

/** Поръчка към доставчик — това, което се изпраща (без ДДС, не е фискален). */
export async function pdfOrdineFornitore(
  id: string,
  tenantId: string | null,
): Promise<DocumentoPdf | null> {
  const o = await prisma.ordineFornitore.findFirst({
    where: { id, tenantId },
    include: {
      fornitore: true,
      righe: { orderBy: [{ posizione: "asc" }, { id: "asc" }] },
    },
  });
  if (!o) return null;
  const f = o.fornitore;
  return {
    chiave: "ordineFornitore",
    tipo: "Ordine a fornitore",
    numero: o.numero,
    data: o.inviatoAt ?? o.dataOrdine,
    oggetto: null,
    ...(await datiStampa(tenantId)),
    destinatario: {
      denominazione: f.ragioneSociale,
      indirizzo: f.indirizzo,
      partitaIva: f.partitaIva,
    },
    righe: o.righe.map((r) => ({
      descrizione: r.descrizione,
      quantita: String(r.quantita),
      prezzoUnitario: r.prezzoUnitario.toString(),
      totale: fromCents(
        totaleRigaCents(r.quantita, r.prezzoUnitario.toString()),
      ),
    })),
    conPrezzi: true,
    totaleNetto: o.totale.toString(),
    totaleIva: null,
    totaleLordo: o.totale.toString(),
    dettagli: o.dataPrevista
      ? [
          {
            label: "Consegna prevista",
            valore: o.dataPrevista.toLocaleDateString("it-IT", {
              timeZone: "Europe/Rome",
            }),
          },
        ]
      : [],
    note: o.note,
    avvertenza: AVVERTENZA_ORDINE_FORNITORE,
  };
}
