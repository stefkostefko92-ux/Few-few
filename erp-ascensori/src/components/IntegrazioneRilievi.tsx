"use client";

// Rilievi Impianti in «Integrazioni» (docs/spec/rilievi.md): la chiave API di
// Rilievi, salvata cifrata — si vede solo il prefisso. ADMIN+.

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";

interface Stato {
  disponibile: boolean;
  url: string | null;
  configurata: boolean;
  prefisso: string | null;
  verificataAt: string | null;
}

export default function IntegrazioneRilievi() {
  const [stato, setStato] = useState<Stato | null>(null);
  const [chiave, setChiave] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<Stato>("/api/integrazioni/rilievi");
    if (r.ok) setStato(r.dati);
  }, []);

  useEffect(() => {
    void carica();
  }, [carica]);

  async function esegui(
    metodo: "PUT" | "POST" | "DELETE",
    percorso: string,
    corpo: unknown,
    testo: (d: Record<string, unknown>) => string,
  ) {
    if (invio) return;
    setInvio(true);
    setErrore(null);
    setMessaggio(null);
    try {
      const r = await apiFetch<Record<string, unknown> & { error?: string }>(
        percorso,
        { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined },
      );
      if (!r.ok) setErrore(r.dati.error ?? "Operazione non riuscita");
      else setMessaggio(testo(r.dati));
      await carica();
    } finally {
      setInvio(false);
    }
  }

  return (
    <section className="card mt-6 p-5" aria-labelledby="t-rilievi">
      <h2 id="t-rilievi" className="text-lg font-semibold text-text-1">
        Rilievi Impianti
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-text-3">
        Con la chiave API di Rilievi, la scheda dell&apos;impianto confronta i
        dati tecnici con il rilievo fatto sul posto (stessa matricola) e applica
        solo i campi scelti. La chiave si crea in Rilievi (Impostazioni → Chiavi
        API), è di sola lettura e qui viene salvata cifrata.
      </p>
      {stato && !stato.disponibile && (
        <p className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm text-text-2">
          Funzione non attiva su questo server: manca la chiave di cifratura
          (CHIAVE_CIFRATURA). Chiederla a chi gestisce l&apos;installazione.
        </p>
      )}
      {errore && (
        <p
          role="alert"
          className="mt-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      {messaggio && (
        <p
          role="status"
          className="mt-3 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {messaggio}
        </p>
      )}
      {stato?.configurata && (
        <p className="mt-3 text-sm text-text-2">
          Chiave salvata: <span className="font-mono">{stato.prefisso}</span>
          {stato.verificataAt
            ? ` · collegamento verificato il ${dataIt(stato.verificataAt)}`
            : " · collegamento non ancora verificato"}
        </p>
      )}
      {stato?.disponibile && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void esegui(
              "PUT",
              "/api/integrazioni/rilievi",
              { chiave },
              () => "Chiave salvata",
            ).then(() => setChiave(""));
          }}
        >
          <div className="min-w-0 flex-1">
            <label className="label" htmlFor="rilievi-chiave">
              {stato.configurata
                ? "Sostituisci la chiave"
                : "Chiave API di Rilievi"}
            </label>
            <input
              id="rilievi-chiave"
              className="input font-mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="rk_…"
              value={chiave}
              onChange={(e) => setChiave(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className="btn-primary h-9 px-3 text-sm"
            disabled={invio || !chiave.trim()}
          >
            Salva chiave
          </button>
          {stato.configurata && (
            <>
              <button
                type="button"
                className="btn-secondary h-9 px-3 text-sm"
                disabled={invio}
                onClick={() =>
                  void esegui(
                    "POST",
                    "/api/integrazioni/rilievi/verifica",
                    {},
                    (d) =>
                      `Collegamento riuscito: ${String(d.schede)} schede visibili`,
                  )
                }
              >
                Verifica collegamento
              </button>
              <button
                type="button"
                className="btn-ghost h-9 px-3 text-sm"
                disabled={invio}
                onClick={() => {
                  if (confirm("Rimuovere la chiave di Rilievi?"))
                    void esegui(
                      "DELETE",
                      "/api/integrazioni/rilievi",
                      null,
                      () => "Chiave rimossa",
                    );
                }}
              >
                Rimuovi
              </button>
            </>
          )}
        </form>
      )}
    </section>
  );
}
