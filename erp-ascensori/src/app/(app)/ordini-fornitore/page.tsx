"use client";

// Поръчки към доставчици (docs/spec/ordini-fornitore.md): предложението за
// поръчка от минимума на склада и списъкът на поръчките.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Paginazione, Vuoto } from "@/components/ui";
import { IcoNuovo } from "@/components/icone";
import { useRuolo } from "@/components/useRuolo";
import { haPermesso } from "@/lib/roles";
import { apiFetch } from "@/lib/fetch-client";
import { euro, dataIt } from "@/lib/format";
import {
  ETICHETTA_STATO_ORDINE_FORNITORE,
  STATI_ORDINE_FORNITORE,
  type StatoOrdineFornitore,
} from "@/lib/ordini-fornitore";
import BadgeOrdineFornitore from "@/components/BadgeOrdineFornitore";

interface Ordine {
  id: string;
  numero: string;
  stato: StatoOrdineFornitore;
  dataOrdine: string;
  dataPrevista: string | null;
  totale: string;
  fornitore: { id: string; ragioneSociale: string };
  _count: { righe: number };
}

interface GruppoProposta {
  fornitore: { id: string; ragioneSociale: string; attivo: boolean } | null;
  righe: {
    articoloId: string;
    codice: string;
    nome: string;
    giacenza: number;
    sogliaMinima: number;
    inOrdine: number;
    quantita: number;
  }[];
}

export default function Pagina() {
  const ruolo = useRuolo();
  const responsabile = ruolo !== null && haPermesso(ruolo, "RESPONSABILE");
  const [ordini, setOrdini] = useState<Ordine[]>([]);
  const [totale, setTotale] = useState(0);
  const [page, setPage] = useState(1);
  const [stato, setStato] = useState("");
  const [proposta, setProposta] = useState<GruppoProposta[] | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const q = new URLSearchParams({ page: String(page), size: "50" });
    if (stato) q.set("stato", stato);
    const r = await apiFetch<{ righe: Ordine[]; totale: number }>(
      `/api/ordini-fornitore?${q}`,
    );
    if (r.ok) {
      setOrdini(r.dati.righe);
      setTotale(r.dati.totale);
    }
  }, [page, stato]);

  const caricaProposta = useCallback(async () => {
    const r = await apiFetch<GruppoProposta[]>(
      "/api/ordini-fornitore/proposta",
    );
    if (r.ok) setProposta(r.dati);
  }, []);

  useEffect(() => {
    void carica();
  }, [carica]);
  useEffect(() => {
    if (responsabile) void caricaProposta();
  }, [responsabile, caricaProposta]);

  const conFornitore = proposta?.filter((g) => g.fornitore?.attivo) ?? [];

  async function creaBozze() {
    if (invio) return;
    setInvio(true);
    setErrore(null);
    try {
      // Само видяното на екрана: двойките доставчик–артикул от предложението.
      const righe = conFornitore.flatMap((g) =>
        g.righe.map((r) => ({
          fornitoreId: g.fornitore!.id,
          articoloId: r.articoloId,
        })),
      );
      const r = await apiFetch<{
        creati: { id: string; numero: string }[];
        error?: string;
      }>("/api/ordini-fornitore/proposta", {
        method: "POST",
        body: JSON.stringify({ righe }),
      });
      if (!r.ok) {
        setErrore(r.dati.error ?? "Errore");
        return;
      }
      setMessaggio(
        r.dati.creati.length
          ? `Bozze create: ${r.dati.creati.map((c) => c.numero).join(", ")}`
          : "Nessuna bozza da creare: tutto è già in ordine",
      );
      void caricaProposta();
      void carica();
    } finally {
      setInvio(false);
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Ordini a fornitore
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-3">
            Dalla scorta minima all&apos;ordine, e dalla merce ricevuta al
            magazzino: il ricevimento carica le giacenze da solo.
          </p>
        </div>
        {responsabile && (
          <Link
            href="/ordini-fornitore/nuovo"
            className="btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-sm"
          >
            <IcoNuovo />
            Nuovo ordine
          </Link>
        )}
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

      {responsabile && proposta && (
        <section className="card mb-6 p-5" aria-labelledby="t-proposta">
          <h2 id="t-proposta" className="text-lg font-semibold text-text-1">
            Proposta di riordino
          </h2>
          <p className="mt-1 text-sm text-text-3">
            Articoli sotto la scorta minima, fino al doppio del minimo, meno
            quanto è già in ordine e non ancora arrivato.
          </p>
          {proposta.length === 0 ? (
            <div className="mt-3">
              <Vuoto messaggio="Nessun articolo sotto la scorta minima" />
            </div>
          ) : (
            <>
              {proposta.map((g) => (
                <div key={g.fornitore?.id ?? "senza"} className="mt-4">
                  <h3 className="text-sm font-medium text-text-1">
                    {g.fornitore
                      ? g.fornitore.ragioneSociale +
                        (g.fornitore.attivo ? "" : " (disattivato)")
                      : "Senza fornitore abituale"}
                  </h3>
                  {!g.fornitore && (
                    <p className="text-xs text-warning-text">
                      Assegnare un fornitore all&apos;articolo in Magazzino per
                      includerlo nelle bozze.
                    </p>
                  )}
                  <table className="mt-1 w-full text-sm">
                    <caption className="sr-only">
                      Proposta per{" "}
                      {g.fornitore?.ragioneSociale ??
                        "articoli senza fornitore"}
                    </caption>
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-text-3">
                        <th scope="col" className="py-1.5 font-medium">
                          Articolo
                        </th>
                        <th
                          scope="col"
                          className="py-1.5 text-right font-medium"
                        >
                          Giacenza
                        </th>
                        <th
                          scope="col"
                          className="py-1.5 text-right font-medium"
                        >
                          Minimo
                        </th>
                        <th
                          scope="col"
                          className="py-1.5 text-right font-medium"
                        >
                          In ordine
                        </th>
                        <th
                          scope="col"
                          className="py-1.5 text-right font-medium"
                        >
                          Da ordinare
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.righe.map((r) => (
                        <tr
                          key={r.articoloId}
                          className="border-b border-border"
                        >
                          <td className="py-1.5">
                            <span className="font-mono">{r.codice}</span>{" "}
                            <span className="text-text-2">{r.nome}</span>
                          </td>
                          <td className="py-1.5 text-right font-mono">
                            {r.giacenza}
                          </td>
                          <td className="py-1.5 text-right font-mono">
                            {r.sogliaMinima}
                          </td>
                          <td className="py-1.5 text-right font-mono">
                            {r.inOrdine}
                          </td>
                          <td className="py-1.5 text-right font-mono font-medium">
                            {r.quantita}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <button
                type="button"
                className="btn-primary mt-4 h-9 px-4 text-sm"
                disabled={invio || conFornitore.length === 0}
                onClick={() => void creaBozze()}
              >
                Crea le bozze ({conFornitore.length}{" "}
                {conFornitore.length === 1 ? "fornitore" : "fornitori"})
              </button>
            </>
          )}
        </section>
      )}

      <section className="card p-5" aria-labelledby="t-elenco">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="t-elenco" className="text-lg font-semibold text-text-1">
            Ordini
          </h2>
          <div>
            <label className="label" htmlFor="filtro-stato">
              Stato
            </label>
            <select
              id="filtro-stato"
              className="input h-9 w-48 text-sm"
              value={stato}
              onChange={(e) => {
                setPage(1);
                setStato(e.target.value);
              }}
            >
              <option value="">Tutti</option>
              {STATI_ORDINE_FORNITORE.map((s) => (
                <option key={s} value={s}>
                  {ETICHETTA_STATO_ORDINE_FORNITORE[s]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {ordini.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessun ordine a fornitore" />
          </div>
        ) : (
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">Ordini a fornitore</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  Numero
                </th>
                <th scope="col" className="py-2 font-medium">
                  Fornitore
                </th>
                <th scope="col" className="py-2 font-medium">
                  Stato
                </th>
                <th scope="col" className="py-2 font-medium">
                  Data
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Righe
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Totale
                </th>
              </tr>
            </thead>
            <tbody>
              {ordini.map((o) => (
                <tr key={o.id} className="border-b border-border">
                  <td className="py-2">
                    <Link
                      href={`/ordini-fornitore/${o.id}`}
                      className="font-mono text-accent-text hover:underline"
                    >
                      {o.numero}
                    </Link>
                  </td>
                  <td className="py-2">{o.fornitore.ragioneSociale}</td>
                  <td className="py-2">
                    <BadgeOrdineFornitore stato={o.stato} />
                  </td>
                  <td className="py-2">{dataIt(o.dataOrdine)}</td>
                  <td className="py-2 text-right font-mono">
                    {o._count.righe}
                  </td>
                  <td className="py-2 text-right font-mono">
                    {euro(o.totale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Paginazione page={page} size={50} totale={totale} onPagina={setPage} />
      </section>
    </div>
  );
}
