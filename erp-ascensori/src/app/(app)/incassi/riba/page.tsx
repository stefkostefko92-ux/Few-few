"use client";

// Ri.Ba. (docs/spec/riba.md): фактурите за инкасо през банката, дистинтата и
// файлът за портала на банката. Продуктът прави файла — подава го офисът.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { fromCents, toCents } from "@/lib/totals";

interface Candidato {
  id: string;
  numero: string;
  data: string;
  scadenza: string | null;
  debitore: string;
  importo: string;
  problemi: string[];
}

interface Distinta {
  id: string;
  numero: string;
  dataCreazione: string;
  numeroEffetti: number;
  totale: string;
  pagati: number;
  insoluti: number;
}

const fraGiorni = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export default function Pagina() {
  const [fino, setFino] = useState(fraGiorni(60));
  const [candidati, setCandidati] = useState<Candidato[]>([]);
  const [erroriCreditore, setErroriCreditore] = useState<string[]>([]);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [distinte, setDistinte] = useState<Distinta[]>([]);
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const [c, d] = await Promise.all([
      apiFetch<{ creditore: string[]; righe: Candidato[]; error?: string }>(
        `/api/riba/candidati?scadenzaFino=${fino}`,
      ),
      apiFetch<{ righe: Distinta[] }>("/api/riba/distinte?size=50"),
    ]);
    if (!c.ok) {
      setErrore(c.dati.error ?? "Impossibile leggere le fatture");
      return;
    }
    setErroriCreditore(c.dati.creditore);
    setCandidati(c.dati.righe);
    // Предложение: всички годни.
    setScelte(
      new Set(c.dati.righe.filter((r) => !r.problemi.length).map((r) => r.id)),
    );
    if (d.ok) setDistinte(d.dati.righe);
  }, [fino]);

  useEffect(() => {
    void carica();
  }, [carica]);

  const totaleScelto = fromCents(
    candidati
      .filter((r) => scelte.has(r.id))
      .reduce((n, r) => n + toCents(r.importo), 0),
  );

  async function crea() {
    if (invio || scelte.size === 0) return;
    setInvio(true);
    setErrore(null);
    setMessaggio(null);
    try {
      const r = await apiFetch<{
        id: string;
        numero: string;
        numeroEffetti: number;
        scartate: { numero: string; motivi: string[] }[];
        error?: string;
      }>("/api/riba/distinte", {
        method: "POST",
        body: JSON.stringify({ ids: [...scelte] }),
      });
      if (!r.ok) {
        setErrore(r.dati.error ?? "Errore");
        return;
      }
      setMessaggio(
        `Distinta ${r.dati.numero} creata con ${r.dati.numeroEffetti} ${r.dati.numeroEffetti === 1 ? "effetto" : "effetti"}` +
          (r.dati.scartate.length
            ? ` · escluse ${r.dati.scartate.map((x) => x.numero).join(", ")}`
            : ""),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  function inverti(id: string) {
    setScelte((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Ricevute bancarie (Ri.Ba.)
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Le fatture emesse con pagamento Ri.Ba. diventano una distinta: il
          gestionale prepara il file CBI, da caricare nel portale della banca.
          Verificare con la banca la prima distinta presentata.
        </p>
      </div>

      {errore && (
        <p
          role="alert"
          className="mb-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      {messaggio && (
        <p
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {messaggio}
        </p>
      )}
      {erroriCreditore.length > 0 && (
        <div className="mb-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-text">
          <p>Dati dell&apos;azienda da completare in Impostazioni:</p>
          <ul className="ml-5 list-disc">
            {erroriCreditore.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="card mb-6 p-5" aria-labelledby="t-candidati">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="t-candidati" className="text-lg font-semibold text-text-1">
            Fatture da presentare
          </h2>
          <div>
            <label className="label" htmlFor="fino">
              Scadenza fino al
            </label>
            <input
              id="fino"
              type="date"
              className="input h-9"
              value={fino}
              onChange={(e) => setFino(e.target.value)}
            />
          </div>
        </div>
        {candidati.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessuna fattura Ri.Ba. da presentare" />
          </div>
        ) : (
          <>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">Fatture da presentare</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-text-3">
                  <th scope="col" className="py-2 pr-2 font-medium">
                    <span className="sr-only">Selezione</span>
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Fattura
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Debitore
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Scadenza
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Importo
                  </th>
                </tr>
              </thead>
              <tbody>
                {candidati.map((r) => (
                  <tr key={r.id} className="border-b border-border align-top">
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Seleziona ${r.numero}`}
                        checked={scelte.has(r.id)}
                        disabled={r.problemi.length > 0}
                        onChange={() => inverti(r.id)}
                      />
                    </td>
                    <td className="py-2">
                      <Link
                        href={`/fatture/${r.id}`}
                        className="font-mono text-accent-text hover:underline"
                      >
                        {r.numero}
                      </Link>
                      {r.problemi.length > 0 && (
                        <span className="block text-xs text-warning-text">
                          {r.problemi.join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="py-2">{r.debitore}</td>
                    <td className="py-2">
                      {r.scadenza ? dataIt(r.scadenza) : "—"}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {euro(r.importo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              type="button"
              className="btn-primary mt-4 h-9 px-4 text-sm"
              disabled={
                invio || scelte.size === 0 || erroriCreditore.length > 0
              }
              onClick={() => void crea()}
            >
              Crea distinta ({scelte.size}{" "}
              {scelte.size === 1 ? "effetto" : "effetti"} · {euro(totaleScelto)}
              )
            </button>
          </>
        )}
      </section>

      <section className="card p-5" aria-labelledby="t-distinte">
        <h2 id="t-distinte" className="text-lg font-semibold text-text-1">
          Distinte
        </h2>
        {distinte.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessuna distinta" />
          </div>
        ) : (
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Distinte Ri.Ba.</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  Numero
                </th>
                <th scope="col" className="py-2 font-medium">
                  Creata il
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Effetti
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Pagati
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Insoluti
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Totale
                </th>
              </tr>
            </thead>
            <tbody>
              {distinte.map((d) => (
                <tr key={d.id} className="border-b border-border">
                  <td className="py-2">
                    <Link
                      href={`/incassi/riba/${d.id}`}
                      className="font-mono text-accent-text hover:underline"
                    >
                      {d.numero}
                    </Link>
                  </td>
                  <td className="py-2">{dataIt(d.dataCreazione)}</td>
                  <td className="py-2 text-right font-mono">
                    {d.numeroEffetti}
                  </td>
                  <td className="py-2 text-right font-mono">{d.pagati}</td>
                  <td className="py-2 text-right font-mono">{d.insoluti}</td>
                  <td className="py-2 text-right font-mono">
                    {euro(d.totale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
