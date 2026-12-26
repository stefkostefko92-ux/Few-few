"use client";

// Решението по офертата (docs/spec/approvazione-preventivo.md, т. 5): име и
// декларация за правомощия; при отказ — причина по избор. Продуктът не
// тълкува кой е упълномощен: отметката е декларация на решаващия.

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function FormDecisione({
  chiave,
  impronta,
}: {
  chiave: string;
  /** Отпечатъкът на показаното съдържание — пътува с решението. */
  impronta: string;
}) {
  const router = useRouter();
  const [scelta, setScelta] = useState<"APPROVATO" | "RIFIUTATO">("APPROVATO");
  const [nome, setNome] = useState("");
  const [autorizzato, setAutorizzato] = useState(false);
  const [dataDelibera, setDataDelibera] = useState("");
  const [nota, setNota] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  async function invia(e: React.FormEvent) {
    e.preventDefault();
    if (invio) return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await fetch(`/api/approvazioni/${chiave}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          scelta === "APPROVATO"
            ? {
                decisione: scelta,
                impronta,
                nome,
                autorizzato,
                dataDelibera: dataDelibera || null,
                nota: nota || null,
              }
            : { decisione: scelta, impronta, nome, nota: nota || null },
        ),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { error?: string };
        setErrore(d.error ?? "Operazione non riuscita: riprovare");
        return;
      }
      router.refresh();
    } catch {
      setErrore("Connessione assente: riprovare");
    } finally {
      setInvio(false);
    }
  }

  return (
    <form
      onSubmit={invia}
      className="mt-6 space-y-4 border-t border-border pt-5"
    >
      <fieldset>
        <legend className="label mb-2">La sua decisione</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {(
            [
              ["APPROVATO", "Accetto il preventivo"],
              ["RIFIUTATO", "Rifiuto il preventivo"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className="inline-flex items-center gap-2">
              <input
                type="radio"
                name="decisione"
                value={v}
                checked={scelta === v}
                onChange={() => setScelta(v)}
              />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="nome">
          Nome e cognome
        </label>
        <input
          id="nome"
          className="input"
          required
          minLength={3}
          maxLength={120}
          autoComplete="name"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
        />
      </div>
      {scelta === "APPROVATO" && (
        <>
          <div>
            <label className="label" htmlFor="delibera">
              Data della delibera assembleare (se prevista)
            </label>
            <input
              id="delibera"
              type="date"
              className="input"
              value={dataDelibera}
              onChange={(e) => setDataDelibera(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2 text-sm text-text-1">
            <input
              type="checkbox"
              className="mt-1"
              required
              checked={autorizzato}
              onChange={(e) => setAutorizzato(e.target.checked)}
            />
            Dichiaro di essere autorizzato ad accettare il preventivo per conto
            del committente.
          </label>
        </>
      )}
      <div>
        <label className="label" htmlFor="nota">
          {scelta === "APPROVATO"
            ? "Note (facoltative)"
            : "Motivo (facoltativo)"}
        </label>
        <textarea
          id="nota"
          className="input min-h-16 py-2"
          maxLength={1000}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
        />
      </div>
      {errore && (
        <p role="alert" className="text-sm text-danger-text">
          {errore}
        </p>
      )}
      <button type="submit" className="btn-primary w-full" disabled={invio}>
        {scelta === "APPROVATO"
          ? "Accetta il preventivo"
          : "Rifiuta il preventivo"}
      </button>
      <p className="text-xs leading-5 text-text-3">
        Registriamo nome, data e ora della decisione e l&apos;impronta del
        documento così come lo vede ora. Non registriamo l&apos;indirizzo IP.
      </p>
    </form>
  );
}
