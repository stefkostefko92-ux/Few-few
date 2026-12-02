"use client";

// Отчетите за намесата по един ордин: списък, създаване и подписване на място.
//
// Живее вътре в детайла на ордина, защото това е контекстът, в който техникът
// работи — да отвори друга страница на телефон, застанал пред машинното
// помещение, не е реалистично.

import { useCallback, useEffect, useState } from "react";
import { CONTROLLI_ART15 } from "@/lib/normativa/verifiche";
import {
  TIPI_INTERVENTO,
  TIPO_INTERVENTO_LABEL,
} from "@/lib/normativa/interventi";
import { Modale, Vuoto } from "@/components/ui";
import ScriviConAi from "@/components/ScriviConAi";
import {
  IcoNuovoPiccolo,
  IcoStampa,
  IcoIntegro,
  IcoAttenzione,
} from "@/components/icone";
import ConfermaRapporto, {
  type AnteprimaRapporto,
} from "@/components/ConfermaRapporto";
import MaterialiRapportino from "@/components/MaterialiRapportino";
import Allegati from "@/components/Allegati";
import { apiFetch } from "@/lib/fetch-client";
import {
  aggiungiFirma,
  eliminaVoce,
  EVENTO_CODA,
  salvaVoce,
  vociInCoda,
} from "@/lib/coda-offline-idb";
import type { VoceCoda } from "@/lib/coda-offline";
import { dataOraIt } from "@/lib/format";
import { rapportinoSchema } from "@/lib/rapporto/schema";
import { istantaneaDa, type RigaRapporto } from "@/lib/rapporto/impronta";
import {
  AZIONI,
  ETICHETTA_AZIONE,
  ETICHETTA_PARTE,
  ETICHETTA_STATO_ARRIVO,
  ETICHETTA_STATO_PARTENZA,
  MAX_LAVORI,
  PARTI,
  STATI_ARRIVO,
  STATI_PARTENZA,
} from "@/lib/rapporto/lavori";

interface Rapportino {
  id: string;
  numero: string;
  dataOra: string;
  oreLavoro: string;
  descrizione: string;
  esito: string;
  materiali: string | null;
  firmatoAt: string | null;
  confermatoAt?: string | null;
  firmatarioNome: string | null;
  tecnico: { nome: string; cognome: string } | null;
}

/** Ордина, както страницата го има — за прегледа на рапорт, записан офлайн. */
export interface OrdineDelRapporto {
  numero: string;
  oggetto: string;
  impianto: {
    matricola: string;
    indirizzo: string | null;
    comune?: string | null;
  } | null;
}

interface RigaLavoro {
  parte: string;
  azione: string;
  descrizione: string;
  quantita: string;
}

const ESITI = [
  { value: "RISOLTO", label: "Risolto" },
  { value: "DA_COMPLETARE", label: "Da completare" },
  { value: "RINVIATO", label: "Rinviato" },
  { value: "NON_RISOLVIBILE", label: "Non risolvibile" },
];

/** Отметките са ТРИСТОЙНОСТНИ: празно значи „не е гледано“, не „наред“. */
type Controllo = "" | "si" | "no";

const vuoto = {
  descrizione: "",
  oreLavoro: "1",
  esito: "RISOLTO",
  tipoIntervento: "MANUTENZIONE_ORDINARIA",
  materiali: "",
  segnalato: "",
  statoArrivo: "",
  lavori: [] as RigaLavoro[],
  statoPartenza: "",
  proveFunzionamento: "" as Controllo,
  oraArrivo: "",
  oraFine: "",
  altriTecnici: "",
  noteCliente: "",
  controlli: Object.fromEntries(
    CONTROLLI_ART15.map((c) => [c.campo, "" as Controllo]),
  ) as Record<string, Controllo>,
};

/** Каквото „Firma e conferma“ показва за рапорт, който още е само на телефона (docs/spec/rapporto-intervento.md, т. 10). */
function anteprimaLocale(
  v: VoceCoda,
  ordine: OrdineDelRapporto,
  tenantId: string | null,
): AnteprimaRapporto {
  // Същата схема като на сървъра — нормализира еднакво (F8).
  const p = rapportinoSchema.parse(v.rapportino);
  const riga: RigaRapporto = {
    ...Object.fromEntries(
      CONTROLLI_ART15.map((c) => [
        c.campo,
        (p as Record<string, unknown>)[c.campo] ?? null,
      ]),
    ),
    id: v.chiave,
    tenantId,
    chiaveClient: v.chiave,
    dataOra: p.dataOra ?? v.creataAt,
    oraArrivo: p.oraArrivo ?? null,
    oraFine: p.oraFine ?? null,
    ordineLavoroId: v.ordineId,
    tipoIntervento: p.tipoIntervento ?? "MANUTENZIONE_ORDINARIA",
    segnalato: p.segnalato ?? null,
    statoArrivo: p.statoArrivo ?? null,
    lavori: p.lavori ?? null,
    proveFunzionamento: p.proveFunzionamento ?? null,
    statoPartenza: p.statoPartenza ?? null,
    esito: p.esito ?? "RISOLTO",
    oreLavoro: p.oreLavoro ?? "0",
    altriTecnici: p.altriTecnici ?? null,
    descrizione: p.descrizione,
    noteCliente: p.noteCliente ?? null,
    materiali: p.materiali ?? null,
  };
  return {
    riga,
    istantanea: istantaneaDa(
      {
        impianto: ordine.impianto
          ? {
              matricola: ordine.impianto.matricola,
              indirizzo: ordine.impianto.indirizzo,
              comune: ordine.impianto.comune ?? null,
            }
          : null,
        // Рапортите от формата нямат избран техник; материалите от склада са само онлайн.
        tecnico: null,
        ordineLavoro: { numero: ordine.numero, oggetto: ordine.oggetto },
        materialiUsati: [],
      },
      null,
    ),
  };
}

export default function Rapportini({
  ordineId,
  ordine,
}: {
  ordineId: string;
  /** Без него рапорт, записан офлайн, се подписва след връщането на мрежата. */
  ordine?: OrdineDelRapporto;
}) {
  const [righe, setRighe] = useState<Rapportino[]>([]);
  const [caricamento, setCaricamento] = useState(true);
  const [modale, setModale] = useState<"crea" | null>(null);
  const [daFirmare, setDaFirmare] = useState<Rapportino | null>(null);
  const [form, setForm] = useState(vuoto);
  const [errore, setErrore] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);
  // Опашката на телефона (docs/spec/rapportino-offline.md).
  /** Ключът на рапорта — роден при отваряне на формата, пътува и онлайн. */
  const [chiave, setChiave] = useState("");
  const [utenteId, setUtenteId] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [inCoda, setInCoda] = useState<VoceCoda[]>([]);
  const [daFirmareInCoda, setDaFirmareInCoda] = useState<VoceCoda | null>(null);

  function apriNuovo() {
    setChiave(crypto.randomUUID());
    setErrore(null);
    setModale("crea");
  }

  const caricaCoda = useCallback(async () => {
    const v = await vociInCoda().catch(() => []);
    setInCoda(v.filter((x) => x.ordineId === ordineId));
  }, [ordineId]);

  const carica = useCallback(async () => {
    setCaricamento(true);
    try {
      const { ok, dati } = await apiFetch<{ righe: Rapportino[] }>(
        `/api/ordini/${ordineId}/rapportini`,
      );
      if (ok) setRighe(dati.righe ?? []);
    } finally {
      setCaricamento(false);
    }
  }, [ordineId]);

  useEffect(() => {
    void carica();
  }, [carica]);

  useEffect(() => {
    void caricaCoda();
    void apiFetch<{ id?: string; tenantId?: string | null }>("/api/me").then(
      (r) => {
        if (!r.ok || !r.dati.id) return;
        setUtenteId(r.dati.id);
        setTenantId(r.dati.tenantId ?? null);
      },
    );
    // Опашката се е сменила (изпратен рапорт): и двата списъка наново.
    const su = () => {
      void caricaCoda();
      void carica();
    };
    window.addEventListener(EVENTO_CODA, su);
    return () => window.removeEventListener(EVENTO_CODA, su);
  }, [caricaCoda, carica]);

  async function crea(e: React.FormEvent) {
    e.preventDefault();
    if (inCorso) return;
    setInCorso(true);
    setErrore(null);
    try {
      const corpo = {
        // Часът на работата, не на синхронизацията (т. 5).
        dataOra: new Date().toISOString(),
        descrizione: form.descrizione,
        oreLavoro: form.oreLavoro,
        esito: form.esito,
        tipoIntervento: form.tipoIntervento,
        materiali: form.materiali || null,
        // Като в Rilievi; празното — `null`, не празен низ.
        segnalato: form.segnalato.trim() || null,
        statoArrivo: form.statoArrivo || null,
        lavori: form.lavori.length ? form.lavori : null,
        statoPartenza: form.statoPartenza || null,
        proveFunzionamento:
          form.proveFunzionamento === ""
            ? null
            : form.proveFunzionamento === "si",
        oraArrivo: form.oraArrivo || null,
        oraFine: form.oraFine || null,
        altriTecnici: form.altriTecnici.trim() || null,
        noteCliente: form.noteCliente.trim() || null,
        // Празното НЕ се праща като `false`: сървърът пази разликата между
        // „не е проверено“ и „проверено, не е наред“.
        ...Object.fromEntries(
          Object.entries(form.controlli)
            .filter(([, v]) => v !== "")
            .map(([k, v]) => [k, v === "si"]),
        ),
      };
      const { ok, stato, dati } = await apiFetch<{ error?: string }>(
        `/api/ordini/${ordineId}/rapportini`,
        {
          method: "POST",
          body: JSON.stringify({ ...corpo, chiaveClient: chiave }),
        },
      );
      // Няма мрежа: рапортът остава на телефона и тръгва сам (т. 1).
      if (!ok && stato === 0 && utenteId) {
        const voce: VoceCoda = {
          chiave,
          utenteId,
          ordineId,
          creataAt: new Date().toISOString(),
          tentativi: 0,
          prossimoTentativoAt: null,
          stato: "attesa",
          rapportino: corpo,
        };
        await salvaVoce(voce);
        setForm(vuoto);
        setModale(null);
        void caricaCoda();
        // Клиентът е тук сега — подписът не чака мрежата (т. 2).
        if (ordine) setDaFirmareInCoda(voce);
        return;
      }
      if (!ok) {
        setErrore(dati.error ?? "Errore di salvataggio.");
        return;
      }
      setForm(vuoto);
      setModale(null);
      void carica();
    } finally {
      setInCorso(false);
    }
  }

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text-1">
          Rapportini di intervento
        </h2>
        <button
          className="btn-secondary inline-flex h-8 items-center gap-1 px-3 text-xs"
          onClick={apriNuovo}
        >
          <IcoNuovoPiccolo />
          Nuovo rapportino
        </button>
      </div>

      {inCoda.length > 0 && (
        <ul
          className="mb-3 space-y-2"
          aria-label="Rapportini salvati sul telefono"
        >
          {inCoda.map((v) => (
            <li
              key={v.chiave}
              className={`rounded-md border p-3 text-sm ${
                v.stato === "rifiutato"
                  ? "border-danger/30 bg-danger-subtle text-danger-text"
                  : "border-accent/30 bg-accent-subtle text-accent-text"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {v.stato === "rifiutato"
                    ? `Non accettato dal server: ${v.errore ?? ""}`
                    : "Salvato sul telefono: verrà inviato appena torna la rete"}
                  {v.firma ? " · firmato" : ""}
                </span>
                <span className="flex gap-2">
                  {!v.firma && v.stato === "attesa" && ordine && (
                    <button
                      className="btn-secondary h-7 px-2 text-xs"
                      onClick={() => setDaFirmareInCoda(v)}
                    >
                      Firma e conferma
                    </button>
                  )}
                  {v.stato === "rifiutato" && (
                    <button
                      className="btn-secondary h-7 px-2 text-xs"
                      onClick={() => {
                        if (
                          window.confirm(
                            "Eliminare il rapportino dal telefono?",
                          )
                        )
                          void eliminaVoce(v.chiave);
                      }}
                    >
                      Elimina
                    </button>
                  )}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-xs opacity-90">
                {String(v.rapportino.descrizione ?? "")}
              </p>
            </li>
          ))}
        </ul>
      )}

      {caricamento ? (
        <p className="text-sm text-text-3">…</p>
      ) : righe.length === 0 ? (
        <Vuoto
          messaggio="Nessun rapportino: compilarne uno al termine dell'intervento."
          azione="Nuovo rapportino"
          onAzione={apriNuovo}
        />
      ) : (
        <ul className="space-y-3">
          {righe.map((r) => (
            <li key={r.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-sm font-medium">
                    {r.numero}
                  </span>
                  <span className="ml-2 text-xs text-text-3">
                    {dataOraIt(r.dataOra)} · {r.oreLavoro} h ·{" "}
                    {ESITI.find((e) => e.value === r.esito)?.label ?? r.esito}
                    {r.tecnico
                      ? ` · ${r.tecnico.nome} ${r.tecnico.cognome}`
                      : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {r.firmatoAt ? (
                    <span className="inline-flex items-center gap-1 text-xs text-success-text">
                      <IcoIntegro />
                      {r.confermatoAt
                        ? "Firmato e confermato"
                        : "Firmato"} da {r.firmatarioNome}
                    </span>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 text-xs text-danger-text">
                        <IcoAttenzione />
                        Non firmato
                      </span>
                      <button
                        className="btn-primary h-7 px-2 text-xs"
                        onClick={() => setDaFirmare(r)}
                      >
                        Firma e conferma
                      </button>
                    </>
                  )}
                  <a
                    className="btn-ghost inline-flex h-7 items-center gap-1 px-2 text-xs"
                    href={`/api/rapportini/${r.id}/pdf`}
                    target="_blank"
                    rel="noopener"
                  >
                    <IcoStampa />
                    Stampa
                  </a>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-text-2">
                {r.descrizione}
              </p>
              {r.materiali && (
                <p className="mt-1 whitespace-pre-wrap text-xs text-text-3">
                  Altri materiali: {r.materiali}
                </p>
              )}
              {/* Артикулите ОТ СКЛАДА са отделни редове: те движат наличността,
                  свободният текст отгоре — не. */}
              <MaterialiRapportino
                rapportinoId={r.id}
                bloccato={!!r.firmatoAt}
              />
              {/* СНИМКИТЕ СА ДОКАЗАТЕЛСТВО, НЕ УКРАСА. При спор кой е причинил
                  повредата или дали частта наистина е сменена, снимката от
                  обекта е единственото, което остава. Подписаният отчет е
                  заключен и тук: съдържанието под подписа не се мени. */}
              <div className="mt-3">
                <Allegati
                  entita="rapportini"
                  entitaId={r.id}
                  titolo="Foto dell'intervento"
                  soloLettura={!!r.firmatoAt}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modale
        titolo="Nuovo rapportino"
        aperto={modale === "crea"}
        onChiudi={() => setModale(null)}
        largo
      >
        <form onSubmit={crea}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="r-descrizione">
                Descrizione dell&apos;intervento{" "}
                <span className="text-danger-text">*</span>
              </label>
              <textarea
                id="r-descrizione"
                className="input min-h-24 py-2"
                required
                value={form.descrizione}
                onChange={(e) =>
                  setForm({ ...form, descrizione: e.target.value })
                }
              />
              {/* Техникът диктува две думи на телефона си пред машинното
                  помещение; клиентът получава изречение, което се чете.
                  Между двете стои човек, който натиска бутона. */}
              <ScriviConAi
                compito="riepilogo-intervento"
                valoreAttuale={form.descrizione}
                onTesto={(t) => setForm({ ...form, descrizione: t })}
              />
            </div>
            <div>
              <label className="label" htmlFor="r-ore">
                Ore di lavoro
              </label>
              <input
                id="r-ore"
                className="input font-mono"
                inputMode="decimal"
                value={form.oreLavoro}
                onChange={(e) =>
                  setForm({ ...form, oreLavoro: e.target.value })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="r-tipo">
                Tipo di intervento
              </label>
              <select
                id="r-tipo"
                className="input"
                value={form.tipoIntervento}
                onChange={(e) =>
                  setForm({ ...form, tipoIntervento: e.target.value })
                }
              >
                {TIPI_INTERVENTO.map((t) => (
                  <option key={t} value={t}>
                    {TIPO_INTERVENTO_LABEL[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="r-esito">
                Esito
              </label>
              <select
                id="r-esito"
                className="input"
                value={form.esito}
                onChange={(e) => setForm({ ...form, esito: e.target.value })}
              >
                {ESITI.map((e) => (
                  <option key={e.value} value={e.value}>
                    {e.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="r-segnalato">
                Cosa è stato segnalato
              </label>
              <textarea
                id="r-segnalato"
                className="input min-h-16 py-2"
                maxLength={500}
                value={form.segnalato}
                onChange={(e) =>
                  setForm({ ...form, segnalato: e.target.value })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="r-arrivo">
                All&apos;arrivo l&apos;impianto era
              </label>
              <select
                id="r-arrivo"
                className="input"
                value={form.statoArrivo}
                onChange={(e) =>
                  setForm({ ...form, statoArrivo: e.target.value })
                }
              >
                <option value="">—</option>
                {STATI_ARRIVO.map((x) => (
                  <option key={x} value={x}>
                    {ETICHETTA_STATO_ARRIVO[x]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="r-ora-arrivo">
                  Ora di arrivo
                </label>
                <input
                  id="r-ora-arrivo"
                  type="time"
                  className="input"
                  value={form.oraArrivo}
                  onChange={(e) =>
                    setForm({ ...form, oraArrivo: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="label" htmlFor="r-ora-fine">
                  Ora di fine
                </label>
                <input
                  id="r-ora-fine"
                  type="time"
                  className="input"
                  value={form.oraFine}
                  onChange={(e) =>
                    setForm({ ...form, oraFine: e.target.value })
                  }
                />
              </div>
            </div>
            <fieldset className="sm:col-span-2">
              <legend className="label mb-1">Lavori eseguiti</legend>
              {form.lavori.length > 0 && (
                <ul className="mb-2 space-y-2">
                  {form.lavori.map((l, i) => {
                    const cambia = (campo: keyof RigaLavoro, v: string) =>
                      setForm({
                        ...form,
                        lavori: form.lavori.map((x, j) =>
                          j === i ? { ...x, [campo]: v } : x,
                        ),
                      });
                    return (
                      <li
                        key={i}
                        className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[1fr_1fr_2fr_5rem_auto]"
                      >
                        <select
                          className="input"
                          aria-label={`Parte, riga ${i + 1}`}
                          value={l.parte}
                          onChange={(e) => cambia("parte", e.target.value)}
                        >
                          {PARTI.map((x) => (
                            <option key={x} value={x}>
                              {ETICHETTA_PARTE[x]}
                            </option>
                          ))}
                        </select>
                        <select
                          className="input"
                          aria-label={`Azione, riga ${i + 1}`}
                          value={l.azione}
                          onChange={(e) => cambia("azione", e.target.value)}
                        >
                          {AZIONI.map((x) => (
                            <option key={x} value={x}>
                              {ETICHETTA_AZIONE[x]}
                            </option>
                          ))}
                        </select>
                        <input
                          className="input"
                          aria-label={`Descrizione, riga ${i + 1}`}
                          maxLength={160}
                          value={l.descrizione}
                          onChange={(e) =>
                            cambia("descrizione", e.target.value)
                          }
                        />
                        <input
                          className="input"
                          aria-label={`Quantità, riga ${i + 1}`}
                          maxLength={20}
                          value={l.quantita}
                          onChange={(e) => cambia("quantita", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-ghost h-9 px-2 text-xs"
                          onClick={() =>
                            setForm({
                              ...form,
                              lavori: form.lavori.filter((_, j) => j !== i),
                            })
                          }
                        >
                          Togli
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {form.lavori.length < MAX_LAVORI && (
                <button
                  type="button"
                  className="btn-secondary h-8 px-3 text-xs"
                  onClick={() =>
                    setForm({
                      ...form,
                      lavori: [
                        ...form.lavori,
                        {
                          parte: PARTI[0],
                          azione: AZIONI[0],
                          descrizione: "",
                          quantita: "",
                        },
                      ],
                    })
                  }
                >
                  Aggiungi lavoro
                </button>
              )}
            </fieldset>
            <fieldset className="sm:col-span-2">
              <legend className="label mb-1">
                Controlli periodici (art. 15 c.3–4 D.P.R. 162/1999 e norme
                tecniche)
              </legend>
              <p className="mb-2 text-xs text-text-3">
                Lasciare in bianco ciò che non è stato controllato: «non
                verificato» e «non conforme» sono cose diverse. Un controllo
                critico non conforme mette l&apos;impianto fuori servizio.
              </p>
              <div className="space-y-1">
                {CONTROLLI_ART15.map((c) => (
                  <div
                    key={c.campo}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1 odd:bg-surface-2"
                  >
                    <span className="text-sm">
                      {c.etichetta}
                      {c.critico && (
                        <span className="ml-1 text-xs text-text-3">
                          (critico)
                        </span>
                      )}
                    </span>
                    <div
                      role="radiogroup"
                      aria-label={c.etichetta}
                      className="flex items-center gap-1"
                    >
                      {(
                        [
                          ["si", "Conforme"],
                          ["no", "Non conforme"],
                          ["", "Non verificato"],
                        ] as const
                      ).map(([v, etichetta]) => (
                        <label
                          key={v || "vuoto"}
                          className={`cursor-pointer rounded-sm px-2 py-0.5 text-xs ${
                            form.controlli[c.campo] === v
                              ? v === "si"
                                ? "bg-success-subtle text-success-text"
                                : v === "no"
                                  ? "bg-danger-subtle text-danger-text"
                                  : "bg-surface-3 text-text-2"
                              : "text-text-3"
                          }`}
                        >
                          <input
                            type="radio"
                            className="sr-only"
                            name={`c-${c.campo}`}
                            checked={form.controlli[c.campo] === v}
                            onChange={() =>
                              setForm({
                                ...form,
                                controlli: { ...form.controlli, [c.campo]: v },
                              })
                            }
                          />
                          {etichetta}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="label" htmlFor="r-prove">
                Prove di funzionamento eseguite
              </label>
              <select
                id="r-prove"
                className="input"
                value={form.proveFunzionamento}
                onChange={(e) =>
                  setForm({
                    ...form,
                    proveFunzionamento: e.target.value as Controllo,
                  })
                }
              >
                <option value="">—</option>
                <option value="si">Sì</option>
                <option value="no">No</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="r-partenza">
                Alla partenza l&apos;impianto è{" "}
                <span className="text-danger-text">*</span>
              </label>
              <select
                id="r-partenza"
                className="input"
                required
                value={form.statoPartenza}
                onChange={(e) =>
                  setForm({ ...form, statoPartenza: e.target.value })
                }
              >
                <option value="">— scegliere —</option>
                {STATI_PARTENZA.map((x) => (
                  <option key={x} value={x}>
                    {ETICHETTA_STATO_PARTENZA[x]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="r-altri">
                Altri tecnici presenti
              </label>
              <input
                id="r-altri"
                className="input"
                maxLength={200}
                value={form.altriTecnici}
                onChange={(e) =>
                  setForm({ ...form, altriTecnici: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="r-note-cliente">
                Note per il cliente
              </label>
              <textarea
                id="r-note-cliente"
                className="input min-h-16 py-2"
                maxLength={1000}
                value={form.noteCliente}
                onChange={(e) =>
                  setForm({ ...form, noteCliente: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="r-materiali">
                Materiali impiegati (uno per riga)
              </label>
              <textarea
                id="r-materiali"
                className="input min-h-20 py-2"
                value={form.materiali}
                onChange={(e) =>
                  setForm({ ...form, materiali: e.target.value })
                }
              />
              <p className="mt-1 text-xs text-text-3">
                La giacenza si muove solo con i movimenti di magazzino: qui si
                annota cosa è stato impiegato sul posto.
              </p>
            </div>
          </div>
          {errore && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              {errore}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setModale(null)}
            >
              Annulla
            </button>
            <button type="submit" className="btn-primary" disabled={inCorso}>
              {inCorso ? "Salvataggio…" : "Salva"}
            </button>
          </div>
        </form>
      </Modale>

      {daFirmareInCoda && ordine && (
        <ConfermaRapporto
          locale={{
            ...anteprimaLocale(daFirmareInCoda, ordine, tenantId),
            onFirmaLocale: (f) => aggiungiFirma(daFirmareInCoda.chiave, f),
          }}
          onChiudi={() => setDaFirmareInCoda(null)}
          onFirmato={() => {
            setDaFirmareInCoda(null);
            void caricaCoda();
          }}
        />
      )}
      {daFirmare && (
        <ConfermaRapporto
          rapportinoId={daFirmare.id}
          onChiudi={() => setDaFirmare(null)}
          onFirmato={() => {
            setDaFirmare(null);
            void carica();
          }}
        />
      )}
    </div>
  );
}
