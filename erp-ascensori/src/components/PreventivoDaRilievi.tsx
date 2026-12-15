"use client";

// Внесената от Rilievi оферта (docs/spec/rilievi.md, етап 2): откъде е, какво
// казва Rilievi сега (при натискане) и потвърждението — приетата там става
// „Approvato“ тук (RESPONSABILE+), отказаната — „Rifiutato“. Сървърът пита
// Rilievi наново и проверява, че нищо не е сменено след внасянето.

import { useState } from "react";
import { apiFetch } from "@/lib/fetch-client";
import { dataOraIt } from "@/lib/format";

interface StatoRilievi {
  stato: "BOZZA" | "INVIATO" | "ACCETTATO" | "RIFIUTATO";
  statoIl: string | null;
  statoQui: string;
  numero: number;
  modificatoInRilievi: boolean;
  modificatoQui: boolean;
  link: string;
}

const ETICHETTA: Record<StatoRilievi["stato"], string> = {
  BOZZA: "Bozza",
  INVIATO: "Inviato",
  ACCETTATO: "Accettato",
  RIFIUTATO: "Rifiutato",
};

export default function PreventivoDaRilievi({
  id,
  rilieviNumero,
  stato,
  puoApprovare,
  onAggiornato,
}: {
  id: string;
  rilieviNumero: number;
  stato: string;
  puoApprovare: boolean;
  onAggiornato: () => void;
}) {
  const [info, setInfo] = useState<StatoRilievi | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  async function verifica() {
    if (invio) return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<StatoRilievi & { error?: string }>(
        `/api/preventivi/${id}/rilievi`,
      );
      if (!r.ok) {
        setInfo(null);
        setErrore(r.dati.error ?? "Rilievi non risponde");
        return;
      }
      setInfo(r.dati);
    } finally {
      setInvio(false);
    }
  }

  async function conferma(esito: "APPROVATO" | "RIFIUTATO") {
    if (invio) return;
    if (
      !confirm(
        esito === "APPROVATO"
          ? "Confermare l'approvazione? Il preventivo diventa «Approvato» (definitivo)."
          : "Confermare il rifiuto? Il preventivo diventa «Rifiutato».",
      )
    )
      return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<{ error?: string }>(
        `/api/preventivi/${id}/rilievi/conferma`,
        { method: "POST", body: JSON.stringify({ esito }) },
      );
      if (!r.ok) {
        setErrore(r.dati.error ?? "Conferma non riuscita");
        return;
      }
      setInfo(null);
      onAggiornato();
    } finally {
      setInvio(false);
    }
  }

  const pulito = info && !info.modificatoInRilievi && !info.modificatoQui;
  return (
    <section className="card mb-6 p-5" aria-labelledby="t-da-rilievi">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="t-da-rilievi" className="text-lg font-semibold text-text-1">
          Da Rilievi Impianti
        </h2>
        {stato === "INVIATO" && (
          <button
            type="button"
            className="btn-secondary h-9 px-3 text-sm"
            disabled={invio}
            onClick={() => void verifica()}
          >
            Verifica in Rilievi
          </button>
        )}
      </div>
      <p className="mt-2 text-sm text-text-2">
        Importato dal preventivo n. {rilieviNumero} di Rilievi. Si approva qui
        solo dopo l&apos;accettazione in Rilievi, con «Conferma approvazione».
      </p>
      {errore && (
        <p
          role="alert"
          className="mt-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      {info && (
        <div className="mt-3 space-y-2 text-sm" role="status">
          <p className="text-text-1">
            In Rilievi:{" "}
            <span className="font-medium">{ETICHETTA[info.stato]}</span>
            {info.statoIl ? ` il ${dataOraIt(info.statoIl)}` : ""} —{" "}
            <a
              className="text-accent-text underline"
              href={info.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              apri in Rilievi
            </a>
          </p>
          {info.modificatoInRilievi && (
            <p className="text-danger-text">
              Il preventivo è stato modificato in Rilievi dopo
              l&apos;importazione: segnalo come «Rifiutato» qui e importa la
              nuova versione.
            </p>
          )}
          {info.modificatoQui && (
            <p className="text-danger-text">
              Il preventivo è stato modificato nel gestionale dopo
              l&apos;importazione: riportalo com&apos;era per confermarlo.
            </p>
          )}
          {pulito && info.stato === "ACCETTATO" && puoApprovare && (
            <button
              type="button"
              className="btn-primary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() => void conferma("APPROVATO")}
            >
              Conferma approvazione
            </button>
          )}
          {pulito && info.stato === "ACCETTATO" && !puoApprovare && (
            <p className="text-text-2">
              Accettato in Rilievi: l&apos;approvazione la conferma un
              responsabile.
            </p>
          )}
          {pulito && info.stato === "RIFIUTATO" && (
            <button
              type="button"
              className="btn-secondary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() => void conferma("RIFIUTATO")}
            >
              Conferma rifiuto
            </button>
          )}
        </div>
      )}
    </section>
  );
}
