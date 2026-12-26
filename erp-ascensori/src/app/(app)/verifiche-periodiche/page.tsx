"use client";

// Подготовка за периодичната проверка (docs/spec/verifica-periodica.md):
// импиантите с проверка до 90 дни, най-близките първи, с шестте точки и с
// „Pianifica tecnico" за RESPONSABILE+ (сървърът проверява; тук само се крие).

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { useRuolo } from "@/components/useRuolo";
import {
  ChipProntezza,
  ElencoPreparazione,
} from "@/components/PreparazioneVerifica";
import { apiFetch } from "@/lib/fetch-client";
import { haPermesso } from "@/lib/roles";
import {
  GIORNI_ORIZZONTE,
  type VocePreparazione,
} from "@/lib/preparazione-verifica";

interface Riga {
  impianto: {
    id: string;
    matricola: string;
    indirizzo: string | null;
    comune: string | null;
    organismoNotificato: string | null;
  };
  prossimaVerifica: string | null;
  voci: VocePreparazione[];
  prontezza: { ok: number; totale: number; pronto: boolean };
}

function luogo(i: Riga["impianto"]): string {
  const ind = i.indirizzo?.trim() ?? "";
  const com = i.comune?.trim() ?? "";
  if (!com || ind.toLowerCase().includes(com.toLowerCase())) return ind;
  return ind ? `${ind}, ${com}` : com;
}

export default function Pagina() {
  const ruolo = useRuolo();
  const gestisce = ruolo !== null && haPermesso(ruolo, "RESPONSABILE");
  const [righe, setRighe] = useState<Riga[]>([]);
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<{ righe: Riga[]; error?: string }>(
      "/api/verifiche-periodiche",
    );
    setCaricato(true);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere le verifiche.");
      return;
    }
    setErrore(null);
    setRighe(r.dati.righe);
  }, []);

  useEffect(() => {
    void carica();
  }, [carica]);

  async function pianifica(r: Riga) {
    if (invio) return;
    setInvio(true);
    setEsito(null);
    try {
      const res = await apiFetch<{ numero?: string; error?: string }>(
        `/api/impianti/${r.impianto.id}/assistenza-verifica`,
        { method: "POST", body: "{}" },
      );
      setEsito(
        res.ok
          ? `Ordine ${res.dati.numero} creato: tecnico per la verifica di ${r.impianto.matricola}`
          : (res.dati.error ?? "Errore"),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  const daPreparare = righe.filter((r) => !r.prontezza.pronto).length;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Verifiche periodiche
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Gli impianti con la verifica biennale nei prossimi {GIORNI_ORIZZONTE}{" "}
          giorni, o già scaduta: cosa manca perché il giorno della verifica la
          ditta di manutenzione si presenti in regola.
        </p>
      </div>

      {caricato && !errore && righe.length > 0 && (
        <p className="mb-4 text-sm text-text-2">
          {righe.length} {righe.length === 1 ? "verifica" : "verifiche"} in
          arrivo
          {daPreparare > 0 && (
            <span className="font-medium text-danger-text">
              {" "}
              · {daPreparare} da preparare
            </span>
          )}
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
            messaggio={`Nessuna verifica periodica nei prossimi ${GIORNI_ORIZZONTE} giorni`}
          />
        </div>
      ) : (
        <ul className="space-y-4">
          {righe.map((r) => {
            const data = r.voci.find((v) => v.chiave === "data");
            const assistenza = r.voci.find((v) => v.chiave === "assistenza");
            return (
              <li key={r.impianto.id} className="card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ChipProntezza {...r.prontezza} />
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
                    <p
                      className={`mt-1 text-sm ${data?.esito === "MANCA" ? "font-medium text-danger-text" : "text-text-1"}`}
                    >
                      {data?.dettaglio}
                      {r.impianto.organismoNotificato
                        ? ` · ${r.impianto.organismoNotificato}`
                        : ""}
                    </p>
                  </div>
                  {gestisce && assistenza?.esito === "MANCA" && (
                    <button
                      type="button"
                      className="btn-primary h-8 px-3 text-xs"
                      disabled={invio}
                      onClick={() => void pianifica(r)}
                    >
                      Pianifica il tecnico
                    </button>
                  )}
                </div>
                <div className="mt-3 border-t border-border pt-3">
                  <ElencoPreparazione voci={r.voci} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-6 text-xs text-text-3">
        La verifica la commissiona il proprietario; durante la verifica le
        operazioni le esegue la ditta di manutenzione su indicazione del
        verificatore (art. 13 D.P.R. 162/1999).
      </p>
    </div>
  );
}
