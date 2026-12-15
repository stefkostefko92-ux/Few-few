"use client";

// Furgoni (docs/spec/magazzino-furgone.md): i furgoni con la merce a bordo,
// dove si trova un articolo, e — per RESPONSABILE e oltre — carico, scarico,
// conteggio e minimo di ciascun furgone.

import { useCallback, useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { GestioneFurgone } from "@/components/GestioneFurgone";
import { ScannerBarcode } from "@/components/ScannerBarcode";
import { apiFetch } from "@/lib/fetch-client";
import { LIVELLO, isRuolo } from "@/lib/roles";

interface Furgone {
  id: string;
  targa: string;
  marca: string;
  modello: string;
  conducente: { nome: string; cognome: string } | null;
  articoli: number;
  pezzi: number;
  sottoSoglia: number;
}

interface Distribuzione {
  articolo: { id: string; codice: string; nome: string };
  centrale: number;
  furgoni: { automezzoId: string; targa: string; quantita: number }[];
}

export default function Pagina() {
  const [furgoni, setFurgoni] = useState<Furgone[] | null>(null);
  const [scelto, setScelto] = useState<string | null>(null);
  const [ufficio, setUfficio] = useState(false);
  const [dove, setDove] = useState<Distribuzione | null>(null);
  const [errore, setErrore] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<{ righe: Furgone[] }>("/api/furgoni").then((r) =>
      setFurgoni(r.ok ? r.dati.righe : []),
    );
    void apiFetch<{ ruolo: string }>("/api/me").then((r) => {
      const ruolo = r.ok ? r.dati.ruolo : null;
      setUfficio(isRuolo(ruolo) && LIVELLO[ruolo] <= LIVELLO.RESPONSABILE);
    });
  }, []);

  const cercaDove = useCallback(async (codice: string) => {
    setErrore(null);
    const a = await apiFetch<{ id: string; error?: string }>(
      `/api/articoli/barcode/${encodeURIComponent(codice)}`,
    );
    if (!a.ok) {
      setDove(null);
      setErrore(a.dati.error ?? "Articolo non trovato");
      return;
    }
    const d = await apiFetch<Distribuzione>(
      `/api/furgoni/giacenze?articoloId=${a.dati.id}`,
    );
    if (d.ok) setDove(d.dati);
  }, []);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Furgoni
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          La merce a bordo di ogni furgone. Si muove solo con carico e scarico
          dal magazzino, con i materiali dei rapportini e con il conteggio: le
          quantità non si scrivono a mano.
        </p>
      </div>

      <section className="card mb-6 p-5" aria-labelledby="t-dove">
        <h2 id="t-dove" className="text-lg font-semibold text-text-1">
          Dove si trova un articolo
        </h2>
        <div className="mt-3">
          <ScannerBarcode
            id="barcode-dove"
            etichetta="Codice a barre o codice"
            onCodice={(c) => void cercaDove(c)}
          />
        </div>
        {errore && (
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {errore}
          </p>
        )}
        {dove && (
          <p className="mt-3 text-sm text-text-2" aria-live="polite">
            <span className="font-mono">{dove.articolo.codice}</span> —{" "}
            {dove.articolo.nome}: magazzino <strong>{dove.centrale}</strong>
            {dove.furgoni.map((f) => (
              <span key={f.automezzoId}>
                {" · "}
                <span className="font-mono">{f.targa}</span>{" "}
                <strong>{f.quantita}</strong>
              </span>
            ))}
            {dove.furgoni.length === 0 && " · in nessun furgone"}
          </p>
        )}
      </section>

      <section className="card mb-6 p-5" aria-labelledby="t-furgoni">
        <h2 id="t-furgoni" className="text-lg font-semibold text-text-1">
          Furgoni attivi
        </h2>
        {furgoni && furgoni.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessun furgone attivo: aggiungerli in Automezzi" />
          </div>
        ) : (
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Furgoni attivi</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  Targa
                </th>
                <th scope="col" className="py-2 font-medium">
                  Conducente
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Articoli
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Pezzi
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Sotto minimo
                </th>
              </tr>
            </thead>
            <tbody>
              {(furgoni ?? []).map((f) => (
                <tr key={f.id} className="border-b border-border">
                  <td className="py-2">
                    <button
                      type="button"
                      className="font-mono text-accent-text hover:underline"
                      aria-pressed={scelto === f.id}
                      onClick={() => setScelto(f.id)}
                    >
                      {f.targa}
                    </button>
                    <span className="block text-xs text-text-3">
                      {f.marca} {f.modello}
                    </span>
                  </td>
                  <td className="py-2">
                    {f.conducente
                      ? `${f.conducente.nome} ${f.conducente.cognome}`
                      : "—"}
                  </td>
                  <td className="py-2 text-right font-mono">{f.articoli}</td>
                  <td className="py-2 text-right font-mono">{f.pezzi}</td>
                  <td className="py-2 text-right font-mono">
                    {f.sottoSoglia || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {scelto && (
        <GestioneFurgone
          key={scelto}
          url={`/api/furgoni/${scelto}`}
          movimentabile={ufficio}
        />
      )}
    </div>
  );
}
