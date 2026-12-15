"use client";

// Дистинта Ri.Ba.: файлът за банката и изходите на ефектите
// (docs/spec/riba.md). „Pagato“ записва плащането по фактурата.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ScheletroDettaglio } from "@/components/ui";
import { IcoIndietro, IcoEsporta } from "@/components/icone";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { fromCents, toCents } from "@/lib/totals";

interface Effetto {
  id: string;
  progressivo: number;
  scadenza: string;
  importo: string;
  debitore: string;
  abi: string;
  cab: string;
  stato: "PRESENTATO" | "PAGATO" | "INSOLUTO";
  esitoAt: string | null;
  nota: string | null;
  fattura: { id: string; numero: string; statoPagamento: string };
}

interface Distinta {
  id: string;
  numero: string;
  nomeSupporto: string;
  dataCreazione: string;
  numeroEffetti: number;
  totale: string;
  effetti: Effetto[];
}

const ETICHETTA = {
  PRESENTATO: "Presentato",
  PAGATO: "Pagato",
  INSOLUTO: "Insoluto",
} as const;

const STILE = {
  PRESENTATO: "bg-accent-subtle text-accent-text",
  PAGATO: "bg-success-subtle text-success-text",
  INSOLUTO: "bg-danger-subtle text-danger-text",
} as const;

export default function Pagina() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Distinta | null>(null);
  const [mancante, setMancante] = useState(false);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<Distinta>(`/api/riba/distinte/${id}`);
    if (!r.ok) {
      setMancante(true);
      return;
    }
    setD(r.dati);
    setScelte(new Set());
  }, [id]);

  useEffect(() => {
    void carica();
  }, [carica]);

  async function esito(
    ids: string[],
    e: "PAGATO" | "INSOLUTO",
    conferma?: string,
  ) {
    if (invio || !ids.length) return;
    if (conferma && !window.confirm(conferma)) return;
    let nota: string | null = null;
    if (e === "INSOLUTO") {
      const n = window.prompt(
        "Motivo dell'insoluto comunicato dalla banca (facoltativo):",
      );
      if (n === null) return;
      nota = n.trim() || null;
    }
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<{
        registrati: number;
        saltati: { id: string; motivo: string }[];
        error?: string;
      }>("/api/riba/esiti", {
        method: "POST",
        body: JSON.stringify({ ids, esito: e, nota }),
      });
      if (!r.ok) setErrore(r.dati.error ?? "Errore");
      else
        setMessaggio(
          `${e === "PAGATO" ? "Pagati" : "Insoluti"}: ${r.dati.registrati}` +
            (r.dati.saltati.length
              ? ` · non registrati: ${r.dati.saltati
                  .map((x) => {
                    const n = d?.effetti.find((y) => y.id === x.id);
                    return `${n ? `n. ${n.progressivo}` : x.id} (${x.motivo})`;
                  })
                  .join("; ")}`
              : ""),
        );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  if (mancante)
    return (
      <p className="text-sm text-text-2">
        Distinta non trovata.{" "}
        <Link href="/incassi/riba" className="text-accent-text underline">
          Torna alle Ri.Ba.
        </Link>
      </p>
    );
  if (!d) return <ScheletroDettaglio />;

  const presentati = d.effetti.filter((e) => e.stato === "PRESENTATO");
  const scaduti = presentati.filter(
    (e) => new Date(e.scadenza).getTime() < Date.now(),
  );

  return (
    <div>
      <Link
        href="/incassi/riba"
        className="mb-3 inline-flex items-center gap-1 text-sm text-text-3 hover:text-text-1"
      >
        <IcoIndietro />
        Ricevute bancarie
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-semibold tracking-tight text-text-1">
            {d.numero}
          </h1>
          <p className="mt-1 text-xs text-text-3">
            Creata il {dataIt(d.dataCreazione)} · {d.numeroEffetti}{" "}
            {d.numeroEffetti === 1 ? "effetto" : "effetti"} · totale{" "}
            {euro(d.totale)}
          </p>
        </div>
        <a
          className="btn-secondary inline-flex items-center gap-1.5"
          href={`/api/riba/distinte/${id}/file`}
        >
          <IcoEsporta />
          Scarica il file per la banca
        </a>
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

      <section className="card p-5" aria-labelledby="t-effetti">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="t-effetti" className="text-lg font-semibold text-text-1">
            Effetti
          </h2>
          {scaduti.length > 0 && (
            <button
              type="button"
              className="btn-secondary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() =>
                void esito(
                  scaduti.map((e) => e.id),
                  "PAGATO",
                  `Segnare come pagati ${scaduti.length} effetti scaduti per ${euro(
                    fromCents(
                      scaduti.reduce((n, e) => n + toCents(e.importo), 0),
                    ),
                  )}? Il pagamento viene registrato alla data di scadenza di ciascun effetto. Gli effetti di fatture già pagate o stornate vengono saltati.`,
                )
              }
            >
              Segna pagati gli scaduti senza insoluto ({scaduti.length})
            </button>
          )}
        </div>
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">
            Effetti della distinta {d.numero}
          </caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-text-3">
              <th scope="col" className="py-2 pr-2 font-medium">
                <span className="sr-only">Selezione</span>
              </th>
              <th scope="col" className="py-2 font-medium">
                N.
              </th>
              <th scope="col" className="py-2 font-medium">
                Fattura e debitore
              </th>
              <th scope="col" className="py-2 font-medium">
                Scadenza
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Importo
              </th>
              <th scope="col" className="py-2 pl-3 font-medium">
                Esito
              </th>
            </tr>
          </thead>
          <tbody>
            {d.effetti.map((e) => (
              <tr key={e.id} className="border-b border-border align-top">
                <td className="py-2 pr-2">
                  {e.stato === "PRESENTATO" && (
                    <input
                      type="checkbox"
                      aria-label={`Seleziona l'effetto ${e.progressivo}`}
                      checked={scelte.has(e.id)}
                      onChange={() =>
                        setScelte((s) => {
                          const n = new Set(s);
                          if (n.has(e.id)) n.delete(e.id);
                          else n.add(e.id);
                          return n;
                        })
                      }
                    />
                  )}
                </td>
                <td className="py-2 font-mono">{e.progressivo}</td>
                <td className="py-2">
                  <Link
                    href={`/fatture/${e.fattura.id}`}
                    className="font-mono text-accent-text hover:underline"
                  >
                    {e.fattura.numero}
                  </Link>
                  <span className="block text-xs text-text-3">
                    {e.debitore} · ABI {e.abi} CAB {e.cab}
                  </span>
                </td>
                <td className="py-2">{dataIt(e.scadenza)}</td>
                <td className="py-2 text-right font-mono">{euro(e.importo)}</td>
                <td className="py-2 pl-3">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STILE[e.stato]}`}
                  >
                    {ETICHETTA[e.stato]}
                  </span>
                  {e.esitoAt && (
                    <span className="block text-xs text-text-3">
                      il {dataIt(e.esitoAt)}
                      {e.nota ? ` · ${e.nota}` : ""}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {presentati.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary h-9 px-4 text-sm"
              disabled={invio || scelte.size === 0}
              onClick={() => void esito([...scelte], "PAGATO")}
            >
              Segna pagati ({scelte.size})
            </button>
            <button
              type="button"
              className="btn-secondary h-9 px-4 text-sm"
              disabled={invio || scelte.size === 0}
              onClick={() => void esito([...scelte], "INSOLUTO")}
            >
              Segna insoluti ({scelte.size})
            </button>
          </div>
        )}
        <p className="mt-3 text-xs text-text-3">
          Un esito «Pagato» registra l&apos;incasso sulla fattura (modalità
          Ri.Ba.). Per annullarlo si elimina l&apos;incasso dalla fattura:
          l&apos;effetto torna «Presentato».
        </p>
      </section>
    </div>
  );
}
