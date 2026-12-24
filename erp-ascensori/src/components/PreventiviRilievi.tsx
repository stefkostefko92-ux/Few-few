"use client";

// Офертите в Rilievi Impianti (docs/spec/rilievi.md, етап 2): търсене или
// офертите на една карта; внасят се само изпратените и приетите, а сървърът
// тегли офертата наново от Rilievi (не ползва показаното).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { fromCents } from "@/lib/totals";

interface Riga {
  id: string;
  numero: number;
  data: string;
  cliente: string;
  oggetto: string;
  totale: number;
  stato: "BOZZA" | "INVIATO" | "ACCETTATO" | "RIFIUTATO";
  importabile: boolean;
  importato: { id: string; numero: string } | null;
  link: string;
}

const STATO_RILIEVI: Record<Riga["stato"], string> = {
  BOZZA: "Bozza",
  INVIATO: "Inviato",
  ACCETTATO: "Accettato",
  RIFIUTATO: "Rifiutato",
};

export default function PreventiviRilievi({
  scheda,
  cerca = false,
}: {
  scheda?: string;
  cerca?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [righe, setRighe] = useState<Riga[] | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState<string | null>(null);

  const carica = useCallback(
    async (testo: string) => {
      setErrore(null);
      const p = new URLSearchParams();
      if (scheda) p.set("scheda", scheda);
      if (testo.trim()) p.set("q", testo.trim());
      const r = await apiFetch<{ preventivi: Riga[]; error?: string }>(
        `/api/integrazioni/rilievi/preventivi?${p}`,
      );
      if (!r.ok) {
        setRighe(null);
        setErrore(r.dati.error ?? "Rilievi non risponde");
        return;
      }
      setRighe(r.dati.preventivi);
    },
    [scheda],
  );

  useEffect(() => {
    void carica("");
  }, [carica]);

  async function importa(r: Riga) {
    if (invio) return;
    setInvio(r.id);
    setErrore(null);
    try {
      const res = await apiFetch<{ id: string; error?: string }>(
        "/api/preventivi/da-rilievi",
        { method: "POST", body: JSON.stringify({ rilieviId: r.id }) },
      );
      if (!res.ok) {
        setErrore(res.dati.error ?? "Importazione non riuscita");
        void carica(q);
        return;
      }
      router.push(`/preventivi/${res.dati.id}`);
    } finally {
      setInvio(null);
    }
  }

  return (
    <div>
      {cerca && (
        <form
          className="mb-3 flex flex-wrap gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void carica(q);
          }}
        >
          <label htmlFor="cerca-rilievi" className="sr-only">
            Cerca nei preventivi di Rilievi
          </label>
          <input
            id="cerca-rilievi"
            className="input w-72"
            placeholder="Numero, cliente, oggetto…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="submit" className="btn-secondary h-9 px-3 text-sm">
            Cerca
          </button>
        </form>
      )}
      {errore && (
        <p
          role="alert"
          className="mb-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      {righe && righe.length === 0 && (
        <p className="text-sm text-text-2" role="status">
          Nessun preventivo inviato o accettato in Rilievi
          {scheda ? " per questa scheda" : ""}.
        </p>
      )}
      {righe && righe.length > 0 && (
        <table className="w-full text-sm">
          <caption className="sr-only">Preventivi in Rilievi</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-text-3">
              <th scope="col" className="py-2 font-medium">
                N.
              </th>
              <th scope="col" className="py-2 font-medium">
                Data
              </th>
              <th scope="col" className="py-2 font-medium">
                Cliente e oggetto
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Totale
              </th>
              <th scope="col" className="py-2 font-medium">
                In Rilievi
              </th>
              <th scope="col" className="py-2 font-medium">
                <span className="sr-only">Azione</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {righe.map((r) => (
              <tr key={r.id} className="border-b border-border align-top">
                <td className="py-2 font-mono">
                  <a
                    className="text-accent-text underline"
                    href={r.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {r.numero}
                  </a>
                </td>
                <td className="py-2">{dataIt(r.data)}</td>
                <td className="py-2">
                  <span className="font-medium">{r.cliente}</span>
                  <br />
                  <span className="text-text-2">{r.oggetto}</span>
                </td>
                <td className="py-2 text-right font-mono">
                  {euro(fromCents(r.totale))}
                </td>
                <td className="py-2">{STATO_RILIEVI[r.stato]}</td>
                <td className="py-2 text-right">
                  {r.importato ? (
                    <Link
                      className="text-accent-text underline"
                      href={`/preventivi/${r.importato.id}`}
                    >
                      Importato: {r.importato.numero}
                    </Link>
                  ) : r.importabile ? (
                    <button
                      type="button"
                      className="btn-primary h-8 px-3 text-sm"
                      disabled={invio !== null}
                      onClick={() => void importa(r)}
                    >
                      Importa
                      <span className="sr-only"> il preventivo {r.numero}</span>
                    </button>
                  ) : (
                    <span className="text-text-3">Non importabile</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
