"use client";

// Формата на живущия: телефон в ръка, асансьорът спрял. Три натискания и
// описание — нищо повече. Безопасността е най-горе: формата НЕ замества
// алармата в кабината, нито 112.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TIPO_CHIAMATA_LABEL } from "@/lib/enum-labels";

/** Думите на живущия — не тези на централата („Impianto fermo"). */
const TIPI: { valore: string; label: string }[] = [
  { valore: "PERSONA_BLOCCATA", label: "Una persona è bloccata in cabina" },
  { valore: "GUASTO_FERMO", label: "L'ascensore non funziona" },
  {
    valore: "GUASTO_IN_SERVIZIO",
    label: "Funziona, ma c'è un problema (rumori, porte, pulsanti)",
  },
  { valore: "ALTRO", label: TIPO_CHIAMATA_LABEL.ALTRO },
];

export default function FormSegnalazione({ matricola }: { matricola: string }) {
  const router = useRouter();
  const [tipo, setTipo] = useState("");
  const [descrizione, setDescrizione] = useState("");
  const [richiamata, setRichiamata] = useState(false);
  const [telefono, setTelefono] = useState("");
  const [nome, setNome] = useState("");
  const [sito, setSito] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  async function invia(e: React.FormEvent) {
    e.preventDefault();
    if (invio) return;
    if (!tipo) {
      setErrore("Indicare che cosa succede.");
      return;
    }
    setInvio(true);
    setErrore(null);
    try {
      const r = await fetch("/api/segnalazioni", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matricola,
          tipo,
          descrizione: descrizione || null,
          consensoRichiamata: richiamata,
          telefono: richiamata ? telefono || null : null,
          nome: richiamata ? nome || null : null,
          sito,
        }),
      });
      const dati = (await r.json().catch(() => ({}))) as {
        codice?: string;
        giaSegnalato?: boolean;
        error?: string;
      };
      if (!r.ok || !dati.codice) {
        setErrore(dati.error ?? "Invio non riuscito: riprovare.");
        return;
      }
      router.push(`/s/${dati.codice}${dati.giaSegnalato ? "?gia=1" : ""}`);
    } catch {
      setErrore(
        "Connessione assente: riprovare o chiamare l'azienda indicata in cabina.",
      );
    } finally {
      setInvio(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center p-4">
      <div className="card p-6">
        <p className="text-xs font-medium text-text-3">
          Impianto <span className="font-mono text-text-2">{matricola}</span>
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-text-1">
          Segnala un guasto
        </h1>

        <div
          className="mt-4 rounded-lg border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger-text"
          role="note"
        >
          <p className="font-semibold">Qualcuno è bloccato in cabina?</p>
          <p className="mt-1">
            Premere il pulsante di allarme in cabina. In caso di pericolo
            chiamare il{" "}
            <a className="font-semibold underline" href="tel:112">
              112
            </a>
            . Questo modulo non sostituisce l&apos;allarme.
          </p>
        </div>

        <form onSubmit={invia} className="mt-5 space-y-4" noValidate>
          <fieldset>
            <legend className="label">Che cosa succede</legend>
            <div className="space-y-2">
              {TIPI.map((t) => (
                <label
                  key={t.valore}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm ${
                    tipo === t.valore
                      ? "border-accent bg-accent-subtle text-accent-text"
                      : "border-border bg-surface text-text-1"
                  }`}
                >
                  <input
                    type="radio"
                    name="tipo"
                    value={t.valore}
                    checked={tipo === t.valore}
                    onChange={() => setTipo(t.valore)}
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="label" htmlFor="sg-descr">
              Descrizione{" "}
              {tipo === "PERSONA_BLOCCATA" && (
                <span className="font-normal text-text-3">(facoltativa)</span>
              )}
            </label>
            <textarea
              id="sg-descr"
              className="input h-24 py-2"
              maxLength={1000}
              value={descrizione}
              onChange={(e) => setDescrizione(e.target.value)}
              placeholder="Es. la cabina si ferma tra il secondo e il terzo piano"
            />
          </div>

          {/* Капанът: невидим за човек и за четеца, попълнен от бот. */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="sg-sito">Lasciare vuoto</label>
            <input
              id="sg-sito"
              tabIndex={-1}
              autoComplete="off"
              value={sito}
              onChange={(e) => setSito(e.target.value)}
            />
          </div>

          <label className="flex items-start gap-3 text-sm text-text-1">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={richiamata}
              onChange={(e) => setRichiamata(e.target.checked)}
            />
            Desidero essere richiamato
          </label>
          {richiamata && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="sg-tel">
                  Telefono
                </label>
                <input
                  id="sg-tel"
                  type="tel"
                  autoComplete="tel"
                  className="input"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="sg-nome">
                  Nome{" "}
                  <span className="font-normal text-text-3">(facoltativo)</span>
                </label>
                <input
                  id="sg-nome"
                  autoComplete="name"
                  className="input"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
              </div>
            </div>
          )}

          {errore && (
            <p
              role="alert"
              className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              {errore}
            </p>
          )}

          <button
            type="submit"
            className="btn-primary h-11 w-full"
            disabled={invio}
          >
            {invio ? "Invio in corso…" : "Invia la segnalazione"}
          </button>
        </form>

        <p className="mt-5 text-xs leading-5 text-text-3">
          I dati della segnalazione sono trattati dall&apos;impresa di
          manutenzione dell&apos;impianto (titolare del trattamento) solo per
          gestire il guasto. Il telefono e il nome, se indicati, servono a
          richiamarti e si cancellano entro dodici mesi dalla chiusura.
          L&apos;indirizzo IP non viene registrato.
        </p>
        <p className="mt-3 text-xs text-text-3">
          Sei un tecnico?{" "}
          <a
            className="text-accent-text hover:underline"
            href={`/login?da=${encodeURIComponent(`/i/${matricola}`)}`}
          >
            Accedi
          </a>
        </p>
      </div>
    </main>
  );
}
