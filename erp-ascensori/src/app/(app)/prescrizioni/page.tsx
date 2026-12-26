"use client";

// Предписанията на органа като работа (docs/spec/prescrizioni.md): отворените
// първи, просрочените най-отгоре, с ордина, който ги изпълнява. Нов ордин и
// ръчно приключване — RESPONSABILE+ (сървърът проверява; тук само се крие).

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Badge, Vuoto } from "@/components/ui";
import { useRuolo } from "@/components/useRuolo";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";
import { haPermesso } from "@/lib/roles";
import {
  ETICHETTA_STATO_PRESCRIZIONI,
  type StatoPrescrizioni,
} from "@/lib/prescrizioni";

interface Riga {
  id: string;
  data: string;
  esito: string;
  numeroVerbale: string | null;
  organismo: string | null;
  prescrizioni: string;
  scadenza: string | null;
  stato: StatoPrescrizioni;
  giorni: number | null;
  risolteAt: string | null;
  esitoChiusura: string | null;
  impianto: {
    id: string;
    matricola: string;
    indirizzo: string | null;
    comune: string | null;
  };
  ordine: { id: string; numero: string; stato: string } | null;
  puoNuovoOrdine: boolean;
}

const STILE_STATO: Record<StatoPrescrizioni, string> = {
  SCADUTE: "bg-danger-subtle text-danger-text",
  IN_SCADENZA: "bg-warning-subtle text-warning-text",
  APERTE: "bg-surface-3 text-text-2",
  RISOLTE: "bg-success-subtle text-success-text",
};

function quando(r: Riga): string {
  if (r.giorni === null) return r.scadenza ? "" : "senza termine";
  if (r.giorni < 0)
    return `scadute da ${-r.giorni} ${r.giorni === -1 ? "giorno" : "giorni"}`;
  if (r.giorni === 0) return "il termine è oggi";
  return `fra ${r.giorni} ${r.giorni === 1 ? "giorno" : "giorni"}`;
}

/** Адресът често вече съдържа общината: „…, Monza, Monza" е грешка. */
function luogo(i: Riga["impianto"]): string {
  const ind = i.indirizzo?.trim() ?? "";
  const com = i.comune?.trim() ?? "";
  if (!com || ind.toLowerCase().includes(com.toLowerCase())) return ind;
  return ind ? `${ind}, ${com}` : com;
}

export default function Pagina() {
  const ruolo = useRuolo();
  const gestisce = ruolo !== null && haPermesso(ruolo, "RESPONSABILE");
  const apreOrdini = ruolo !== null && haPermesso(ruolo, "TECNICO");
  const [filtro, setFiltro] = useState<"aperte" | "tutte">("aperte");
  const [righe, setRighe] = useState<Riga[]>([]);
  const [troncato, setTroncato] = useState(false);
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const [chiusura, setChiusura] = useState<string | null>(null);
  const [testo, setTesto] = useState("");

  const carica = useCallback(async () => {
    const r = await apiFetch<{
      righe: Riga[];
      troncato: boolean;
      error?: string;
    }>(`/api/prescrizioni?stato=${filtro}`);
    setCaricato(true);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere le prescrizioni.");
      return;
    }
    setErrore(null);
    setRighe(r.dati.righe);
    setTroncato(r.dati.troncato);
  }, [filtro]);

  useEffect(() => {
    void carica();
  }, [carica]);

  async function creaOrdine(r: Riga) {
    if (invio) return;
    setInvio(true);
    setEsito(null);
    try {
      const res = await apiFetch<{ numero?: string; error?: string }>(
        `/api/prescrizioni/${r.id}/ordine`,
        { method: "POST", body: "{}" },
      );
      setEsito(
        res.ok
          ? `Ordine ${res.dati.numero} creato per l'impianto ${r.impianto.matricola}`
          : (res.dati.error ?? "Errore"),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function segnaEseguite(r: Riga) {
    if (invio) return;
    setInvio(true);
    setEsito(null);
    try {
      const res = await apiFetch<{ error?: string }>(
        `/api/prescrizioni/${r.id}`,
        { method: "PATCH", body: JSON.stringify({ esito: testo }) },
      );
      if (!res.ok) {
        setEsito(res.dati.error ?? "Errore");
        return;
      }
      setEsito(`Prescrizioni dell'impianto ${r.impianto.matricola} eseguite`);
      setChiusura(null);
      setTesto("");
      void carica();
    } finally {
      setInvio(false);
    }
  }

  const conta = (s: StatoPrescrizioni) =>
    righe.filter((r) => r.stato === s).length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Prescrizioni degli organismi
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-3">
            Le prescrizioni delle verifiche diventano ordini di lavoro con il
            termine dell&apos;organismo come scadenza. Le scadute sono in cima.
          </p>
        </div>
        <div
          className="inline-flex rounded-md border border-border p-0.5"
          role="group"
          aria-label="Filtro"
        >
          {(["aperte", "tutte"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filtro === f}
              onClick={() => setFiltro(f)}
              className={`h-8 rounded px-3 text-sm ${
                filtro === f
                  ? "bg-accent-subtle font-medium text-accent-text"
                  : "text-text-2 hover:bg-surface-2"
              }`}
            >
              {f === "aperte" ? "Da eseguire" : "Tutte"}
            </button>
          ))}
        </div>
      </div>

      {caricato && !errore && righe.length > 0 && (
        <p className="mb-4 text-sm text-text-2">
          {conta("SCADUTE") > 0 && (
            <span className="font-medium text-danger-text">
              {conta("SCADUTE")}{" "}
              {conta("SCADUTE") === 1 ? "scaduta" : "scadute"} ·{" "}
            </span>
          )}
          {conta("IN_SCADENZA")} in scadenza entro 15 giorni · {conta("APERTE")}{" "}
          {conta("APERTE") === 1 ? "aperta" : "aperte"}
          {filtro === "tutte"
            ? ` · ${conta("RISOLTE")} ${conta("RISOLTE") === 1 ? "eseguita" : "eseguite"}`
            : ""}
        </p>
      )}
      {esito && (
        <p
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {esito}
        </p>
      )}

      {errore ? (
        <p role="alert" className="card px-4 py-6 text-sm text-danger-text">
          {errore}
        </p>
      ) : !caricato ? (
        <p className="text-sm text-text-3">Caricamento…</p>
      ) : righe.length === 0 ? (
        <div className="card">
          <Vuoto
            messaggio={
              filtro === "aperte"
                ? "Nessuna prescrizione da eseguire"
                : "Nessuna verifica con prescrizioni"
            }
          />
        </div>
      ) : (
        <ul className="card divide-y divide-border overflow-hidden">
          {righe.map((r) => (
            <li key={r.id} className="p-4">
              <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 basis-80">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STILE_STATO[r.stato]}`}
                    >
                      {ETICHETTA_STATO_PRESCRIZIONI[r.stato]}
                    </span>
                    <Link
                      href={`/impianti/${r.impianto.id}`}
                      className="font-mono text-sm font-medium text-accent-text hover:underline"
                    >
                      {r.impianto.matricola}
                    </Link>
                    {luogo(r.impianto) && (
                      <span className="text-sm text-text-2">
                        {luogo(r.impianto)}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-line text-sm text-text-1">
                    {r.prescrizioni}
                  </p>
                  <p className="mt-1 text-xs text-text-3">
                    Verifica del {dataIt(r.data)}
                    {r.numeroVerbale ? ` · verbale ${r.numeroVerbale}` : ""}
                    {r.organismo ? ` · ${r.organismo}` : ""}
                  </p>
                  {r.risolteAt && (
                    <p className="mt-1 text-xs text-success-text">
                      Eseguite il {dataIt(r.risolteAt)}
                      {r.esitoChiusura ? ` — ${r.esitoChiusura}` : ""}
                    </p>
                  )}
                </div>

                <div className="w-56 shrink-0 text-sm">
                  <p className="text-xs text-text-3">Termine</p>
                  <p className="font-mono text-text-1">
                    {r.scadenza ? dataIt(r.scadenza) : "—"}
                  </p>
                  {!r.risolteAt && (
                    <p
                      className={`text-xs ${
                        r.stato === "SCADUTE"
                          ? "font-medium text-danger-text"
                          : r.stato === "IN_SCADENZA"
                            ? "text-warning-text"
                            : "text-text-3"
                      }`}
                    >
                      {quando(r)}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-text-3">Ordine di lavoro</p>
                  {r.ordine ? (
                    <p className="flex flex-wrap items-center gap-2">
                      {apreOrdini ? (
                        <Link
                          href={`/ordini/${r.ordine.id}`}
                          className="font-mono text-accent-text hover:underline"
                        >
                          {r.ordine.numero}
                        </Link>
                      ) : (
                        <span className="font-mono">{r.ordine.numero}</span>
                      )}
                      <Badge valore={r.ordine.stato} />
                    </p>
                  ) : (
                    <p className="text-text-2">Nessuno</p>
                  )}
                </div>
              </div>

              {gestisce && !r.risolteAt && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {r.puoNuovoOrdine && (
                    <button
                      type="button"
                      className="btn-primary h-8 px-3 text-xs"
                      disabled={invio}
                      onClick={() => void creaOrdine(r)}
                    >
                      Crea ordine di lavoro
                    </button>
                  )}
                  {chiusura === r.id ? (
                    <form
                      className="flex w-full flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void segnaEseguite(r);
                      }}
                    >
                      <div className="min-w-0 flex-1 basis-72">
                        <label className="label" htmlFor={`esito-${r.id}`}>
                          Come sono state eseguite
                        </label>
                        <input
                          id={`esito-${r.id}`}
                          className="input h-9"
                          value={testo}
                          minLength={5}
                          maxLength={500}
                          required
                          placeholder="Es. eseguite dal condominio, fattura n. …"
                          onChange={(e) => setTesto(e.target.value)}
                        />
                      </div>
                      <button
                        type="submit"
                        className="btn-primary h-9 px-3 text-xs"
                        disabled={invio || testo.trim().length < 5}
                      >
                        Conferma
                      </button>
                      <button
                        type="button"
                        className="btn-secondary h-9 px-3 text-xs"
                        onClick={() => {
                          setChiusura(null);
                          setTesto("");
                        }}
                      >
                        Annulla
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary h-8 px-3 text-xs"
                      onClick={() => {
                        setChiusura(r.id);
                        setTesto("");
                      }}
                    >
                      Segna come eseguite
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {troncato && (
        <p className="mt-4 text-xs text-warning-text">
          Sono mostrate le prime 500: restringere con il filtro.
        </p>
      )}
      <p className="mt-6 text-xs text-text-3">
        Un ordine completato o chiuso segna le prescrizioni come eseguite; uno
        annullato le lascia aperte. Una nuova verifica dell&apos;organismo
        sull&apos;impianto supera le prescrizioni delle precedenti.
      </p>
    </div>
  );
}
