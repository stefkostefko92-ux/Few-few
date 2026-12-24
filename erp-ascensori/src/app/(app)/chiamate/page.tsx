"use client";

// Повиквания — централата на фирмата (docs/spec/chiamate.md). Операторът
// записва повикването за секунди, вижда кой е дежурен и с едно натискане го
// прави ордин към предложения техник. Отворените стоят най-горе, най-старото
// първо: то чака най-дълго.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Badge, Modale, Paginazione, Vuoto } from "@/components/ui";
import { IcoNuovo } from "@/components/icone";
import { apiFetch, tutteLeRighe } from "@/lib/fetch-client";
import { haPermesso, isRuolo } from "@/lib/roles";
import { dataOraIt, perInputDataOra } from "@/lib/format";
import { durataIt, SOGLIE_PREDEFINITE } from "@/lib/sla";
import {
  TIPO_CHIAMATA_LABEL,
  CANALE_CHIAMATA_LABEL,
  etichetta,
} from "@/lib/enum-labels";

type Stato = "NUOVA" | "IN_GESTIONE" | "CHIUSA" | "ANNULLATA";

interface Chiamata {
  id: string;
  numero: string;
  canale: string;
  tipo: string;
  stato: Stato;
  ricevutaAt: string;
  descrizione: string | null;
  nomeChiamante: string | null;
  telefonoChiamante: string | null;
  esito: string | null;
  impianto: { id: string; matricola: string; indirizzo: string | null } | null;
  ordineLavoro: {
    id: string;
    numero: string;
    stato: string;
    arrivoAt?: string | null;
    tecnico?: { nome: string; cognome: string } | null;
  } | null;
}

interface Dettaglio extends Chiamata {
  suggerimento: {
    dipendenteId: string;
    motivo: "reperibile" | "assegnato";
    nome: string;
  } | null;
}

interface Impianto {
  id: string;
  matricola: string;
  indirizzo: string | null;
}

interface Dipendente {
  id: string;
  nome: string;
  cognome: string;
  tipo: string;
  attivo: boolean;
}

interface Reperibile {
  dipendenteId: string;
  nome: string;
  fine: string;
}

const FILTRI: { valore: Stato | ""; label: string }[] = [
  { valore: "NUOVA", label: "Da gestire" },
  { valore: "IN_GESTIONE", label: "In gestione" },
  { valore: "CHIUSA", label: "Chiuse" },
  { valore: "ANNULLATA", label: "Annullate" },
  { valore: "", label: "Tutte" },
];

const TIPI = Object.keys(TIPO_CHIAMATA_LABEL);
const CANALI_MANUALI = ["TELEFONO", "EMAIL", "PORTALE", "TELEALLARME"];
/** Видовете, за които часовникът за отзив има смисъл (spec, т. 1). */
const URGENTI = new Set(["PERSONA_BLOCCATA", "GUASTO_FERMO"]);

function vuotoForm() {
  return {
    canale: "TELEFONO",
    tipo: "GUASTO_FERMO",
    ricevutaAt: perInputDataOra(new Date()),
    impiantoId: "",
    nomeChiamante: "",
    telefonoChiamante: "",
    descrizione: "",
  };
}

/**
 * Номерът на ордина — връзка само за нивата, които могат да го отворят. За
 * OPERATORE връзка би водила до „Permessi insufficienti".
 */
function NumeroOrdine({
  ordine,
  collegato,
}: {
  ordine: { id: string; numero: string };
  collegato: boolean;
}) {
  return collegato ? (
    <Link
      href={`/ordini/${ordine.id}`}
      className="font-mono text-accent-text hover:underline"
    >
      {ordine.numero}
    </Link>
  ) : (
    <span className="font-mono text-text-1">{ordine.numero}</span>
  );
}

/** Колко чака отвореното повикване — с думи, не само с цвят (WCAG 1.4.1). */
function Attesa({ c, ora }: { c: Chiamata; ora: number }) {
  if (c.stato !== "NUOVA") return null;
  const min = Math.max(
    0,
    Math.floor((ora - new Date(c.ricevutaAt).getTime()) / 60_000),
  );
  const soglia = SOGLIE_PREDEFINITE.interventoMin ?? 60;
  const urgente = URGENTI.has(c.tipo);
  const fuori = urgente && min >= soglia;
  const rischio = urgente && !fuori && min >= soglia * 0.8;
  return (
    <span
      className={`ml-1 text-xs font-medium ${
        fuori
          ? "text-danger-text"
          : rischio
            ? "text-warning-text"
            : "text-text-3"
      }`}
    >
      · in attesa da {durataIt(min)}
      {fuori ? " (oltre l'ora)" : rischio ? " (a rischio)" : ""}
    </span>
  );
}

export default function Pagina() {
  const [righe, setRighe] = useState<Chiamata[]>([]);
  const [totale, setTotale] = useState(0);
  const [page, setPage] = useState(1);
  const [stato, setStato] = useState<Stato | "">("NUOVA");
  const [errore, setErrore] = useState<string | null>(null);
  const [caricato, setCaricato] = useState(false);
  const [ora, setOra] = useState(() => Date.now());
  const [reperibile, setReperibile] = useState<Reperibile | null>(null);
  /** Детайлът на ордина е TECNICO+; операторът създава, но не го отваря. */
  const [vedeOrdini, setVedeOrdini] = useState(false);

  const [nuovaAperta, setNuovaAperta] = useState(false);
  const [form, setForm] = useState(vuotoForm);
  const [erroreForm, setErroreForm] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const [impianti, setImpianti] = useState<Impianto[]>([]);
  const [tecnici, setTecnici] = useState<Dipendente[]>([]);

  const [dettaglio, setDettaglio] = useState<Dettaglio | null>(null);
  const [tecnicoScelto, setTecnicoScelto] = useState("");
  const [esito, setEsito] = useState("");
  const [erroreDett, setErroreDett] = useState<string | null>(null);
  const size = 50;

  const carica = useCallback(async () => {
    const q = new URLSearchParams({ page: String(page), size: String(size) });
    if (stato) q.set("stato", stato);
    const [r, rep] = await Promise.all([
      apiFetch<{ righe: Chiamata[]; totale: number; error?: string }>(
        `/api/chiamate?${q}`,
      ),
      apiFetch<{ ora: Reperibile | null }>("/api/reperibilita"),
    ]);
    setCaricato(true);
    setOra(Date.now());
    if (rep.ok) setReperibile(rep.dati.ora);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere le chiamate.");
      return;
    }
    setErrore(null);
    setRighe(r.dati.righe);
    setTotale(r.dati.totale);
  }, [page, stato]);

  useEffect(() => {
    void carica();
    // Централата е отворена цял ден: нов сигнал от QR трябва да се появи сам.
    // Само докато разделът се вижда — скрит таб не тегли нищо.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void carica();
    }, 30_000);
    return () => clearInterval(t);
  }, [carica]);

  useEffect(() => {
    void (async () => {
      const [i, d, me] = await Promise.all([
        tutteLeRighe<Impianto>("/api/impianti"),
        tutteLeRighe<Dipendente>("/api/dipendenti"),
        apiFetch<{ ruolo?: string }>("/api/me"),
      ]);
      if (i.ok) setImpianti(i.righe);
      if (d.ok)
        setTecnici(d.righe.filter((x) => x.tipo === "TECNICO" && x.attivo));
      const ruolo = me.dati.ruolo;
      if (me.ok && ruolo && isRuolo(ruolo))
        setVedeOrdini(haPermesso(ruolo, "TECNICO"));
    })();
  }, []);

  async function salvaNuova(e: React.FormEvent) {
    e.preventDefault();
    if (invio) return;
    setInvio(true);
    setErroreForm(null);
    try {
      const r = await apiFetch<{ id: string; error?: string }>(
        "/api/chiamate",
        {
          method: "POST",
          body: JSON.stringify({
            canale: form.canale,
            tipo: form.tipo,
            ricevutaAt: form.ricevutaAt
              ? new Date(form.ricevutaAt).toISOString()
              : null,
            impiantoId: form.impiantoId || null,
            nomeChiamante: form.nomeChiamante || null,
            telefonoChiamante: form.telefonoChiamante || null,
            descrizione: form.descrizione || null,
          }),
        },
      );
      if (!r.ok) {
        setErroreForm(r.dati.error ?? "Errore");
        return;
      }
      setNuovaAperta(false);
      setForm(vuotoForm());
      setStato("NUOVA");
      await carica();
      // Направо към решението: записаното повикване чака техник.
      await apri(r.dati.id);
    } finally {
      setInvio(false);
    }
  }

  async function apri(id: string) {
    setErroreDett(null);
    setEsito("");
    const r = await apiFetch<Dettaglio & { error?: string }>(
      `/api/chiamate/${id}`,
    );
    if (!r.ok) {
      setErrore(r.dati.error ?? "Chiamata non trovata");
      return;
    }
    setDettaglio(r.dati);
    setTecnicoScelto(r.dati.suggerimento?.dipendenteId ?? "");
  }

  async function creaOrdine() {
    if (!dettaglio || invio) return;
    setInvio(true);
    setErroreDett(null);
    try {
      const r = await apiFetch<{ id: string; numero: string; error?: string }>(
        `/api/chiamate/${dettaglio.id}/ordine`,
        {
          method: "POST",
          body: JSON.stringify({ tecnicoId: tecnicoScelto || null }),
        },
      );
      if (!r.ok) {
        setErroreDett(r.dati.error ?? "Errore");
        return;
      }
      await apri(dettaglio.id);
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function chiudi(nuovo: "CHIUSA" | "ANNULLATA") {
    if (!dettaglio || invio) return;
    setInvio(true);
    setErroreDett(null);
    try {
      const r = await apiFetch<{ error?: string }>(
        `/api/chiamate/${dettaglio.id}/stato`,
        { method: "PATCH", body: JSON.stringify({ stato: nuovo, esito }) },
      );
      if (!r.ok) {
        setErroreDett(r.dati.error ?? "Errore");
        return;
      }
      setDettaglio(null);
      void carica();
    } finally {
      setInvio(false);
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Chiamate
          </h1>
          <p className="mt-1 text-sm text-text-3">
            Guasti, persone bloccate e segnalazioni dal QR in cabina: dal
            telefono all&apos;ordine di lavoro in un passaggio
          </p>
        </div>
        <button
          className="btn-primary inline-flex items-center gap-1.5"
          onClick={() => {
            setForm(vuotoForm());
            setErroreForm(null);
            setNuovaAperta(true);
          }}
        >
          <IcoNuovo />
          Nuova chiamata
        </button>
      </div>

      <div className="card mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="text-sm text-text-2">
          {reperibile ? (
            <>
              Reperibile ora:{" "}
              <span className="font-medium text-text-1">{reperibile.nome}</span>{" "}
              <span className="text-text-3">
                fino al {dataOraIt(reperibile.fine)}
              </span>
            </>
          ) : (
            <span className="text-warning-text">
              Nessun tecnico reperibile in questo momento
            </span>
          )}
        </p>
        <Link href="/reperibilita" className="btn-ghost h-8 text-xs">
          Turni di reperibilità
        </Link>
      </div>

      <div className="card overflow-hidden">
        <div
          className="flex flex-wrap gap-1.5 border-b border-border p-3"
          role="group"
          aria-label="Filtra per stato"
        >
          {FILTRI.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={stato === f.valore}
              className={
                stato === f.valore
                  ? "btn-primary h-8 px-3 text-xs"
                  : "btn-secondary h-8 px-3 text-xs"
              }
              onClick={() => {
                setStato(f.valore);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
          {caricato && !errore && (
            <span className="ml-auto self-center text-xs text-text-3">
              {totale} {totale === 1 ? "chiamata" : "chiamate"}
            </span>
          )}
        </div>

        {errore ? (
          <p role="alert" className="px-4 py-6 text-sm text-danger-text">
            {errore}
          </p>
        ) : !caricato ? (
          <p className="px-4 py-6 text-sm text-text-3">Caricamento…</p>
        ) : righe.length === 0 ? (
          <Vuoto
            messaggio={
              stato === "NUOVA"
                ? "Nessuna chiamata da gestire"
                : "Nessuna chiamata"
            }
          />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-strong bg-surface-2 text-left text-xs font-medium uppercase tracking-wide text-text-3">
                  <th className="px-3 py-2.5">Chiamata</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5">Impianto</th>
                  <th className="px-3 py-2.5">Stato</th>
                  <th className="hidden px-3 py-2.5 md:table-cell">Ordine</th>
                  <th className="px-3 py-2.5 text-right">Azioni</th>
                </tr>
              </thead>
              <tbody>
                {righe.map((c) => (
                  <tr
                    key={c.id}
                    className="border-b border-border last:border-0 hover:bg-surface-2"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-text-1">{c.numero}</div>
                      <div className="text-xs text-text-3">
                        {dataOraIt(c.ricevutaAt)} ·{" "}
                        {etichetta(CANALE_CHIAMATA_LABEL, c.canale)}
                        <Attesa c={c} ora={ora} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-text-1">
                      {etichetta(TIPO_CHIAMATA_LABEL, c.tipo)}
                    </td>
                    <td className="px-3 py-2.5">
                      {c.impianto ? (
                        <>
                          <Link
                            href={`/impianti/${c.impianto.id}`}
                            className="font-mono text-accent-text hover:underline"
                          >
                            {c.impianto.matricola}
                          </Link>
                          {c.impianto.indirizzo && (
                            <div className="text-xs text-text-3">
                              {c.impianto.indirizzo}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-text-3">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge valore={c.stato} />
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      {c.ordineLavoro ? (
                        <NumeroOrdine
                          ordine={c.ordineLavoro}
                          collegato={vedeOrdini}
                        />
                      ) : (
                        <span className="text-text-3">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        className="btn-secondary h-8 px-3 text-xs"
                        onClick={() => void apri(c.id)}
                        aria-label={`Gestisci la chiamata ${c.numero}`}
                      >
                        {c.stato === "NUOVA" ? "Gestisci" : "Apri"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Paginazione
          page={page}
          size={size}
          totale={totale}
          onPagina={setPage}
        />
      </div>

      <Modale
        titolo="Nuova chiamata"
        aperto={nuovaAperta}
        onChiudi={() => setNuovaAperta(false)}
        largo
      >
        <form onSubmit={salvaNuova}>
          <fieldset className="mb-4">
            <legend className="label">Cosa succede</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {TIPI.map((t) => (
                <label
                  key={t}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${
                    form.tipo === t
                      ? "border-accent bg-accent-subtle text-accent-text"
                      : "border-border bg-surface text-text-1"
                  }`}
                >
                  <input
                    type="radio"
                    name="tipo"
                    value={t}
                    checked={form.tipo === t}
                    onChange={() => setForm({ ...form, tipo: t })}
                  />
                  {etichetta(TIPO_CHIAMATA_LABEL, t)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="ch-impianto">
                Impianto
              </label>
              <select
                id="ch-impianto"
                className="input"
                value={form.impiantoId}
                onChange={(e) =>
                  setForm({ ...form, impiantoId: e.target.value })
                }
              >
                <option value="">— Non identificato —</option>
                {impianti.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.matricola}
                    {i.indirizzo ? ` · ${i.indirizzo}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ch-ricevuta">
                Ricevuta alle
              </label>
              <input
                id="ch-ricevuta"
                type="datetime-local"
                className="input"
                value={form.ricevutaAt}
                onChange={(e) =>
                  setForm({ ...form, ricevutaAt: e.target.value })
                }
              />
              <p className="mt-1 text-xs text-text-3">
                L&apos;ora della telefonata: da qui parte il tempo di intervento
              </p>
            </div>
            <div>
              <label className="label" htmlFor="ch-canale">
                Canale
              </label>
              <select
                id="ch-canale"
                className="input"
                value={form.canale}
                onChange={(e) => setForm({ ...form, canale: e.target.value })}
              >
                {CANALI_MANUALI.map((c) => (
                  <option key={c} value={c}>
                    {etichetta(CANALE_CHIAMATA_LABEL, c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="ch-nome">
                Chi chiama
              </label>
              <input
                id="ch-nome"
                className="input"
                autoComplete="off"
                value={form.nomeChiamante}
                onChange={(e) =>
                  setForm({ ...form, nomeChiamante: e.target.value })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="ch-tel">
                Telefono per richiamare
              </label>
              <input
                id="ch-tel"
                type="tel"
                className="input"
                autoComplete="off"
                value={form.telefonoChiamante}
                onChange={(e) =>
                  setForm({ ...form, telefonoChiamante: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="ch-descr">
                Descrizione
              </label>
              <textarea
                id="ch-descr"
                className="input h-24 py-2"
                value={form.descrizione}
                onChange={(e) =>
                  setForm({ ...form, descrizione: e.target.value })
                }
              />
            </div>
          </div>
          <p className="mt-3 text-xs text-text-3">
            Nome e telefono di chi chiama si cancellano dodici mesi dopo la
            chiusura della chiamata.
          </p>
          {erroreForm && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              {erroreForm}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setNuovaAperta(false)}
            >
              Annulla
            </button>
            <button type="submit" className="btn-primary" disabled={invio}>
              Registra chiamata
            </button>
          </div>
        </form>
      </Modale>

      <Modale
        titolo={dettaglio ? `Chiamata ${dettaglio.numero}` : "Chiamata"}
        aperto={dettaglio !== null}
        onChiudi={() => setDettaglio(null)}
        largo
      >
        {dettaglio && (
          <div>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-text-3">Tipo</dt>
                <dd className="font-medium text-text-1">
                  {etichetta(TIPO_CHIAMATA_LABEL, dettaglio.tipo)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-3">Stato</dt>
                <dd>
                  <Badge valore={dettaglio.stato} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-3">Ricevuta</dt>
                <dd className="text-text-1">
                  {dataOraIt(dettaglio.ricevutaAt)} ·{" "}
                  {etichetta(CANALE_CHIAMATA_LABEL, dettaglio.canale)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-3">Impianto</dt>
                <dd className="font-mono text-text-1">
                  {dettaglio.impianto?.matricola ?? "—"}
                </dd>
              </div>
              {(dettaglio.nomeChiamante || dettaglio.telefonoChiamante) && (
                <div>
                  <dt className="text-xs text-text-3">Chi ha chiamato</dt>
                  <dd className="text-text-1">
                    {dettaglio.nomeChiamante ?? ""}{" "}
                    {dettaglio.telefonoChiamante && (
                      <a
                        className="text-accent-text hover:underline"
                        href={`tel:${dettaglio.telefonoChiamante.replace(/[^+0-9]/g, "")}`}
                      >
                        {dettaglio.telefonoChiamante}
                      </a>
                    )}
                  </dd>
                </div>
              )}
              {dettaglio.descrizione && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-text-3">Descrizione</dt>
                  <dd className="whitespace-pre-line text-text-1">
                    {dettaglio.descrizione}
                  </dd>
                </div>
              )}
              {dettaglio.esito && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-text-3">Esito</dt>
                  <dd className="text-text-1">{dettaglio.esito}</dd>
                </div>
              )}
            </dl>

            {dettaglio.ordineLavoro && (
              <p className="mt-5 text-sm text-text-2">
                Ordine di lavoro:{" "}
                <NumeroOrdine
                  ordine={dettaglio.ordineLavoro}
                  collegato={vedeOrdini}
                />
              </p>
            )}

            {dettaglio.stato === "NUOVA" && (
              <div className="mt-6 space-y-5">
                <div className="rounded-lg border border-border bg-surface p-4">
                  <h3 className="text-sm font-semibold text-text-1">
                    Ordine di lavoro
                  </h3>
                  <p className="mt-1 text-xs text-text-3">
                    {dettaglio.suggerimento
                      ? dettaglio.suggerimento.motivo === "reperibile"
                        ? `Suggerito: ${dettaglio.suggerimento.nome}, reperibile in questo momento.`
                        : `Suggerito: ${dettaglio.suggerimento.nome}, tecnico assegnato all'impianto.`
                      : "Nessun suggerimento: nessun reperibile e nessun tecnico assegnato all'impianto."}{" "}
                    Le festività non sono considerate: verificare chi è in
                    servizio.
                  </p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div className="min-w-56 flex-1">
                      <label className="label" htmlFor="ch-tecnico">
                        Tecnico
                      </label>
                      <select
                        id="ch-tecnico"
                        className="input"
                        value={tecnicoScelto}
                        onChange={(e) => setTecnicoScelto(e.target.value)}
                      >
                        <option value="">— Da assegnare —</option>
                        {tecnici.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nome} {t.cognome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      className="btn-primary"
                      disabled={invio}
                      onClick={() => void creaOrdine()}
                    >
                      Crea ordine e assegna
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface p-4">
                  <h3 className="text-sm font-semibold text-text-1">
                    Chiudere senza intervento
                  </h3>
                  <label className="label mt-3" htmlFor="ch-esito">
                    Motivo
                  </label>
                  <input
                    id="ch-esito"
                    className="input"
                    placeholder="Es. informazione data al telefono, segnalazione doppia"
                    value={esito}
                    onChange={(e) => setEsito(e.target.value)}
                  />
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      className="btn-secondary"
                      disabled={invio || esito.trim().length < 3}
                      onClick={() => void chiudi("ANNULLATA")}
                    >
                      Annulla la chiamata
                    </button>
                    <button
                      className="btn-secondary"
                      disabled={invio || esito.trim().length < 3}
                      onClick={() => void chiudi("CHIUSA")}
                    >
                      Chiudi
                    </button>
                  </div>
                </div>
              </div>
            )}

            {erroreDett && (
              <p
                role="alert"
                className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
              >
                {erroreDett}
              </p>
            )}
          </div>
        )}
      </Modale>
    </div>
  );
}
