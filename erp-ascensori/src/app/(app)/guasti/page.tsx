"use client";

// Чести повреди (docs/spec/guasti-ricorrenti.md): импиантите, които спират
// твърде често, с числата, от които идва нивото, и последните събития.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";
import { TIPO_CHIAMATA_LABEL, etichetta } from "@/lib/enum-labels";
import { TIPO_INTERVENTO_LABEL } from "@/lib/normativa/interventi";
import {
  ETICHETTA_LIVELLO,
  GIORNI_FINESTRA,
  SOGLIA_ATTENZIONE,
  SOGLIA_CRITICO,
  SOGLIA_PERSONE_CRITICO,
  type LivelloGuasti,
} from "@/lib/guasti";

interface Riga {
  impianto: {
    id: string;
    matricola: string;
    indirizzo: string | null;
    comune: string | null;
  };
  livello: LivelloGuasti;
  guasti: number;
  persone: number;
  spiegazione: string;
  eventi: {
    quando: string;
    tipo: string;
    personaBloccata: boolean;
    riferimento: string;
  }[];
}

const STILE: Record<LivelloGuasti, string> = {
  CRITICO: "bg-danger-subtle text-danger-text",
  ATTENZIONE: "bg-warning-subtle text-warning-text",
};

const ETICHETTE_EVENTO: Record<string, string> = {
  ...TIPO_CHIAMATA_LABEL,
  ...TIPO_INTERVENTO_LABEL,
};

function luogo(i: Riga["impianto"]): string {
  const ind = i.indirizzo?.trim() ?? "";
  const com = i.comune?.trim() ?? "";
  if (!com || ind.toLowerCase().includes(com.toLowerCase())) return ind;
  return ind ? `${ind}, ${com}` : com;
}

export default function Pagina() {
  const [righe, setRighe] = useState<Riga[]>([]);
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await apiFetch<{ righe: Riga[]; error?: string }>(
        "/api/guasti",
      );
      setCaricato(true);
      if (!r.ok) {
        setErrore(r.dati.error ?? "Impossibile leggere i guasti.");
        return;
      }
      setRighe(r.dati.righe);
    })();
  }, []);

  const critici = righe.filter((r) => r.livello === "CRITICO").length;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Guasti ricorrenti
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Gli impianti che si fermano troppo spesso negli ultimi{" "}
          {GIORNI_FINESTRA} giorni: chiamate per guasto e interventi di
          riparazione, emergenza o soccorso, contati una volta sola.
        </p>
      </div>

      {caricato && !errore && righe.length > 0 && (
        <p className="mb-4 text-sm text-text-2">
          {critici > 0 && (
            <span className="font-medium text-danger-text">
              {critici} {critici === 1 ? "critico" : "critici"} ·{" "}
            </span>
          )}
          {righe.length - critici} da tenere d&apos;occhio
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
          <Vuoto messaggio="Nessun impianto con guasti ricorrenti" />
        </div>
      ) : (
        <ul className="card divide-y divide-border overflow-hidden">
          {righe.map((r) => (
            <li
              key={r.impianto.id}
              className="flex flex-wrap gap-x-6 gap-y-3 p-4"
            >
              <div className="min-w-0 flex-1 basis-80">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STILE[r.livello]}`}
                  >
                    {ETICHETTA_LIVELLO[r.livello]}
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
                <p className="mt-2 text-sm text-text-1">{r.spiegazione}</p>
                <Link
                  href={`/impianti/${r.impianto.id}#analisi-rischi`}
                  className="mt-1 inline-block text-xs text-accent-text hover:underline"
                >
                  Valuta l&apos;ammodernamento: analisi dei rischi
                </Link>
              </div>
              <ol
                className="w-full space-y-1 text-xs sm:w-80"
                aria-label={`Ultimi guasti di ${r.impianto.matricola}`}
              >
                {r.eventi.map((e) => (
                  <li
                    key={`${e.riferimento}-${e.quando}`}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="font-mono text-text-3">
                      {dataIt(e.quando)}
                    </span>
                    <span
                      className={`flex-1 ${e.personaBloccata ? "font-medium text-danger-text" : "text-text-2"}`}
                    >
                      {etichetta(ETICHETTE_EVENTO, e.tipo)}
                    </span>
                    <span className="font-mono text-text-3">
                      {e.riferimento}
                    </span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-xs text-text-3">
        Attenzione da {SOGLIA_ATTENZIONE} guasti; critico da {SOGLIA_CRITICO}{" "}
        guasti o da {SOGLIA_PERSONE_CRITICO} persone bloccate. Un ordine nato da
        una chiamata conta una volta sola; le chiamate annullate e quelle di
        tipo «altro» non contano.
      </p>
    </div>
  );
}
