"use client";

// Редакторът на анализа на рисковете (docs/spec/analisi-rischi.md): по групи,
// изход и бележка за всяка точка, обобщение отгоре. С офертата — само четене.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ScheletroDettaglio } from "@/components/ui";
import { useRuolo } from "@/components/useRuolo";
import { IcoIndietro } from "@/components/icone";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";
import { haPermesso } from "@/lib/roles";
import {
  CATALOGO_RISCHI,
  ESITI_RISCHIO,
  ETICHETTA_ESITO_RISCHIO,
  ETICHETTA_PRIORITA,
  GRUPPI_RISCHI,
  riepilogoAnalisi,
  type EsitoRischio,
  type VociAnalisi,
} from "@/lib/analisi-rischi";

interface Analisi {
  id: string;
  data: string;
  note: string | null;
  voci: VociAnalisi;
  impianto: { id: string; matricola: string; indirizzo: string | null };
  preventivo: { id: string; numero: string; stato: string } | null;
}

const STILE_PRIORITA = {
  A: "bg-danger-subtle text-danger-text",
  B: "bg-warning-subtle text-warning-text",
  C: "bg-surface-3 text-text-2",
} as const;

export default function Pagina() {
  const { id } = useParams<{ id: string }>();
  const ruolo = useRuolo();
  const generaPreventivo = ruolo !== null && haPermesso(ruolo, "RESPONSABILE");
  const [a, setA] = useState<Analisi | null>(null);
  const [voci, setVoci] = useState<VociAnalisi>({});
  const [note, setNote] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const [modificato, setModificato] = useState(false);

  async function carica() {
    const r = await apiFetch<Analisi & { error?: string }>(
      `/api/analisi-rischi/${id}`,
    );
    if (!r.ok) {
      setErrore(r.dati.error ?? "Analisi non trovata");
      return;
    }
    setA(r.dati);
    setVoci(r.dati.voci);
    setNote(r.dati.note ?? "");
    setModificato(false);
  }

  useEffect(() => {
    void carica();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const riepilogo = useMemo(() => riepilogoAnalisi(voci), [voci]);
  const bloccata = Boolean(a?.preventivo);

  function imposta(codice: string, esito: EsitoRischio) {
    setVoci((v) => ({ ...v, [codice]: { ...v[codice], esito } }));
    setModificato(true);
  }
  function annota(codice: string, nota: string) {
    setVoci((v) => ({
      ...v,
      [codice]: { esito: v[codice]?.esito ?? "DA_VERIFICARE", nota },
    }));
    setModificato(true);
  }

  async function salva() {
    if (invio) return;
    setInvio(true);
    setEsito(null);
    try {
      const r = await apiFetch<{ error?: string }>(
        `/api/analisi-rischi/${id}`,
        {
          method: "PUT",
          body: JSON.stringify({ voci, note: note || null }),
        },
      );
      setEsito(r.ok ? "Analisi salvata" : (r.dati.error ?? "Errore"));
      if (r.ok) setModificato(false);
    } finally {
      setInvio(false);
    }
  }

  async function preventivo() {
    if (invio) return;
    setInvio(true);
    setEsito(null);
    try {
      if (modificato) {
        const s = await apiFetch<{ error?: string }>(
          `/api/analisi-rischi/${id}`,
          {
            method: "PUT",
            body: JSON.stringify({ voci, note: note || null }),
          },
        );
        if (!s.ok) {
          setEsito(s.dati.error ?? "Errore");
          return;
        }
      }
      const r = await apiFetch<{ numero?: string; error?: string }>(
        `/api/analisi-rischi/${id}/preventivo`,
        { method: "POST", body: "{}" },
      );
      setEsito(
        r.ok
          ? `Preventivo ${r.dati.numero} creato in bozza: inserire i prezzi prima dell'invio`
          : (r.dati.error ?? "Errore"),
      );
      await carica();
    } finally {
      setInvio(false);
    }
  }

  if (errore) return <p className="text-text-3">{errore}</p>;
  if (!a) return <ScheletroDettaglio />;
  const nc = riepilogo.nonConformi;

  return (
    <div>
      <Link
        href={`/impianti/${a.impianto.id}`}
        className="btn-ghost mb-4 inline-flex h-8 items-center gap-1 px-2 text-xs"
      >
        <IcoIndietro />
        {a.impianto.matricola}
      </Link>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Analisi dei rischi
        </h1>
        <p className="mt-1 text-sm text-text-2">
          Impianto <span className="font-mono">{a.impianto.matricola}</span>
          {a.impianto.indirizzo ? ` · ${a.impianto.indirizzo}` : ""} ·
          sopralluogo del {dataIt(a.data)}
        </p>
      </div>

      <div className="card sticky top-2 z-10 mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-text-1" aria-live="polite">
          Non conformi:{" "}
          <span className="font-medium text-danger-text">A {nc.A}</span> ·{" "}
          <span className="font-medium text-warning-text">B {nc.B}</span> ·{" "}
          <span className="font-medium">C {nc.C}</span>
          <span className="text-text-3">
            {" "}
            — esaminati {riepilogo.esaminati} su {riepilogo.totale} (
            {riepilogo.percentuale}%)
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {a.preventivo ? (
            <Link
              href={`/preventivi/${a.preventivo.id}`}
              className="btn-secondary h-8 px-3 text-xs"
            >
              Preventivo {a.preventivo.numero}
            </Link>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary h-8 px-3 text-xs"
                disabled={invio || !modificato}
                onClick={() => void salva()}
              >
                Salva
              </button>
              {generaPreventivo && (
                <button
                  type="button"
                  className="btn-primary h-8 px-3 text-xs"
                  disabled={invio || nc.A + nc.B + nc.C === 0}
                  onClick={() => void preventivo()}
                >
                  Genera preventivo
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {esito && (
        <p
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {esito}
        </p>
      )}
      {bloccata && (
        <p className="mb-4 text-sm text-text-2">
          Dall&apos;analisi è stato generato il preventivo: per una nuova
          valutazione creare una nuova analisi dall&apos;impianto.
        </p>
      )}

      <div className="space-y-6">
        {GRUPPI_RISCHI.map((g) => (
          <section key={g} className="card overflow-hidden" aria-label={g}>
            <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-text-1">
              {g}
            </h2>
            <ul className="divide-y divide-border">
              {CATALOGO_RISCHI.filter((r) => r.gruppo === g).map((r) => {
                const v = voci[r.codice];
                const esito = v?.esito ?? "DA_VERIFICARE";
                return (
                  <li key={r.codice} className="px-4 py-3">
                    <fieldset disabled={bloccata}>
                      <legend className="flex flex-wrap items-baseline gap-2 text-sm">
                        <span className="w-9 font-mono text-xs text-text-3">
                          {r.codice}
                        </span>
                        <span className="font-medium text-text-1">
                          {r.titolo}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STILE_PRIORITA[r.priorita]}`}
                        >
                          Priorità{" "}
                          {ETICHETTA_PRIORITA[r.priorita].toLowerCase()}
                        </span>
                      </legend>
                      <p className="mt-0.5 pl-11 text-xs text-text-3">
                        Misura tipica: {r.misura}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-11">
                        {ESITI_RISCHIO.map((e) => (
                          <label
                            key={e}
                            className="inline-flex items-center gap-1.5 text-xs text-text-2"
                          >
                            <input
                              type="radio"
                              name={`r-${r.codice}`}
                              value={e}
                              checked={esito === e}
                              onChange={() => imposta(r.codice, e)}
                            />
                            {ETICHETTA_ESITO_RISCHIO[e]}
                          </label>
                        ))}
                      </div>
                      {esito === "NON_CONFORME" && (
                        <div className="mt-2 pl-11">
                          <label
                            className="sr-only"
                            htmlFor={`nota-${r.codice}`}
                          >
                            Nota sul rischio {r.codice}
                          </label>
                          <input
                            id={`nota-${r.codice}`}
                            className="input h-8 text-xs"
                            maxLength={500}
                            placeholder="Cosa è stato rilevato (finisce nel preventivo)"
                            value={v?.nota ?? ""}
                            onChange={(ev) => annota(r.codice, ev.target.value)}
                          />
                        </div>
                      )}
                    </fieldset>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <div className="card p-4">
          <label className="label" htmlFor="note-analisi">
            Note del sopralluogo
          </label>
          <textarea
            id="note-analisi"
            className="input min-h-20 py-2"
            disabled={bloccata}
            maxLength={2000}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setModificato(true);
            }}
          />
        </div>
      </div>
      <p className="mt-6 text-xs leading-5 text-text-3">
        Analisi volontaria secondo il metodo della norma UNI EN 81-80: i numeri
        dei rischi seguono l&apos;elenco della norma, i titoli e le misure sono
        sintesi del gestionale. Le priorità A/B/C sono indicative e non
        stabiliscono obblighi o termini di legge; la valutazione resta del
        tecnico abilitato.
      </p>
    </div>
  );
}
