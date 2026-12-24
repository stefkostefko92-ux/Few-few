"use client";

// Importa dati (docs/spec/importazione.md): modello CSV → file CSV o Excel →
// anteprima riga per riga → importazione delle sole righe pronte. Nulla viene
// scritto prima della conferma; le righe già presenti non si duplicano.

import { useState } from "react";
import { apiFetch } from "@/lib/fetch-client";
import {
  ENTITA_IMPORTABILI,
  MODELLI_IMPORT,
  type EntitaImport,
} from "@/lib/importazione";

type Stato = "pronta" | "errori" | "presente" | "duplicato";

interface Riga {
  n: number;
  stato: Stato;
  dati: Record<string, unknown>;
  extra: Record<string, number>;
  riferimenti: Record<string, string>;
  errori: string[];
  motivo?: string;
}

interface Anteprima {
  colonne: { campo: string; etichetta: string }[];
  ignorate: string[];
  righe: Riga[];
  riepilogo: {
    pronte: number;
    errori: number;
    presenti: number;
    duplicate: number;
  };
}

interface Esito {
  importate: number;
  errori: { riga: number; errore: string }[];
  saltate: { riga: number; motivo: string }[];
}

const ETICHETTA_STATO: Record<Stato, string> = {
  pronta: "Pronta",
  errori: "Da correggere",
  presente: "Già presente",
  duplicato: "Duplicata nel file",
};

const CLASSE_STATO: Record<Stato, string> = {
  pronta: "bg-accent-subtle text-accent-text",
  errori: "bg-danger-subtle text-danger-text",
  presente: "bg-surface-2 text-text-2",
  duplicato: "bg-warning-subtle text-warning-text",
};

/** Righe mostrate in tabella: oltre, il riepilogo resta completo. */
const MOSTRATE = 300;

function base64(file: File): Promise<string> {
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => ko(r.error);
    r.readAsDataURL(file);
  });
}

export default function Pagina() {
  const [entita, setEntita] = useState<EntitaImport>("condomini");
  const [nomeFile, setNomeFile] = useState<string | null>(null);
  const [anteprima, setAnteprima] = useState<Anteprima | null>(null);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const modello = MODELLI_IMPORT[entita];

  function cambiaEntita(e: EntitaImport) {
    setEntita(e);
    setAnteprima(null);
    setEsito(null);
    setErrore(null);
    setNomeFile(null);
  }

  async function carica(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setInvio(true);
    setErrore(null);
    setEsito(null);
    setAnteprima(null);
    setNomeFile(file.name);
    try {
      const r = await apiFetch<Anteprima & { error?: string }>(
        "/api/import/anteprima",
        {
          method: "POST",
          body: JSON.stringify({
            entita,
            nome: file.name,
            contenuto: await base64(file),
          }),
        },
      );
      if (!r.ok) setErrore(r.dati.error ?? "File non leggibile");
      else setAnteprima(r.dati);
    } finally {
      setInvio(false);
    }
  }

  const pronte = anteprima?.righe.filter((r) => r.stato === "pronta") ?? [];

  async function importa() {
    if (invio || !pronte.length) return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<Esito & { error?: string }>("/api/import", {
        method: "POST",
        // Esattamente le righe viste come «Pronta», nell'ordine mostrato.
        body: JSON.stringify({
          entita,
          righe: pronte.map((x) => ({ ...x.dati, ...x.extra })),
        }),
      });
      if (!r.ok) {
        setErrore(r.dati.error ?? "Importazione non riuscita");
        return;
      }
      // Il server numera le righe inviate: si riportano alla riga del file.
      const nFile = (i: number) => pronte[i - 1]?.n ?? i;
      setEsito({
        importate: r.dati.importate,
        errori: r.dati.errori.map((x) => ({ ...x, riga: nFile(x.riga) })),
        saltate: r.dati.saltate.map((x) => ({ ...x, riga: nFile(x.riga) })),
      });
      setAnteprima(null);
    } finally {
      setInvio(false);
    }
  }

  const valore = (r: Riga, campo: string) =>
    r.riferimenti[campo] ??
    (r.extra[campo] !== undefined ? String(r.extra[campo]) : undefined) ??
    (Array.isArray(r.dati[campo])
      ? (r.dati[campo] as string[]).join(", ")
      : String(r.dati[campo] ?? ""));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Importa dati
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Per portare nel gestionale l&apos;anagrafica di un altro programma o
          di un foglio Excel. Prima si vede l&apos;anteprima riga per riga;
          nulla viene scritto finché non si conferma, e le righe già presenti
          non si duplicano.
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

      <section className="card mb-6 p-5" aria-labelledby="t-cosa">
        <h2 id="t-cosa" className="text-lg font-semibold text-text-1">
          1. Cosa importare
        </h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="imp-entita">
              Dati
            </label>
            <select
              id="imp-entita"
              className="input"
              value={entita}
              disabled={invio}
              onChange={(e) => cambiaEntita(e.target.value as EntitaImport)}
            >
              {ENTITA_IMPORTABILI.map((e) => (
                <option key={e} value={e}>
                  {MODELLI_IMPORT[e].etichetta}
                </option>
              ))}
            </select>
          </div>
          <a
            className="btn-secondary inline-flex h-9 items-center px-3 text-sm"
            href={`/api/import/modello?entita=${entita}`}
            download
          >
            Scarica il modello CSV
          </a>
        </div>
        <p className="mt-3 text-xs text-text-3">
          Colonne riconosciute:{" "}
          {modello.colonne.map((c, i) => (
            <span key={c.campo}>
              {i > 0 && ", "}
              {c.obbligatorio ? <strong>{c.etichetta}</strong> : c.etichetta}
            </span>
          ))}
          . In grassetto le obbligatorie. In Excel, formattare come testo le
          colonne con zeri iniziali (partita IVA, CAP).
        </p>
      </section>

      <section className="card mb-6 p-5" aria-labelledby="t-file">
        <h2 id="t-file" className="text-lg font-semibold text-text-1">
          2. Carica il file
        </h2>
        <label className="label mt-3" htmlFor="imp-file">
          File CSV o Excel (.xlsx)
        </label>
        <input
          id="imp-file"
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="input"
          disabled={invio}
          onChange={(e) => void carica(e)}
        />
        <p className="mt-2 text-xs text-text-3">
          Massimo 2 MB e 2000 righe; dal file Excel si legge il primo foglio.
        </p>
      </section>

      {anteprima && (
        <section className="card mb-6 p-5" aria-labelledby="t-controlla">
          <h2 id="t-controlla" className="text-lg font-semibold text-text-1">
            3. Controlla e importa
          </h2>
          <p className="mt-2 text-sm text-text-2" role="status">
            {nomeFile}: {anteprima.riepilogo.pronte} pronte ·{" "}
            {anteprima.riepilogo.errori} da correggere ·{" "}
            {anteprima.riepilogo.presenti} già presenti ·{" "}
            {anteprima.riepilogo.duplicate} duplicate nel file
          </p>
          {anteprima.ignorate.length > 0 && (
            <p className="mt-1 text-xs text-text-3">
              Colonne non riconosciute, ignorate:{" "}
              {anteprima.ignorate.join(", ")}
            </p>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Anteprima dell&apos;importazione
              </caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-text-3">
                  <th scope="col" className="py-2 pr-2 font-medium">
                    Riga
                  </th>
                  <th scope="col" className="py-2 pr-2 font-medium">
                    Stato
                  </th>
                  {anteprima.colonne.slice(0, 4).map((c) => (
                    <th
                      key={c.campo}
                      scope="col"
                      className="py-2 pr-2 font-medium"
                    >
                      {c.etichetta}
                    </th>
                  ))}
                  <th scope="col" className="py-2 font-medium">
                    Note
                  </th>
                </tr>
              </thead>
              <tbody>
                {anteprima.righe.slice(0, MOSTRATE).map((r) => (
                  <tr key={r.n} className="border-b border-border align-top">
                    <td className="py-2 pr-2 font-mono">{r.n}</td>
                    <td className="py-2 pr-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-xs ${CLASSE_STATO[r.stato]}`}
                      >
                        {ETICHETTA_STATO[r.stato]}
                      </span>
                    </td>
                    {anteprima.colonne.slice(0, 4).map((c) => (
                      <td key={c.campo} className="py-2 pr-2">
                        {valore(r, c.campo)}
                      </td>
                    ))}
                    <td className="py-2 text-xs text-text-2">
                      {r.errori.length ? r.errori.join("; ") : (r.motivo ?? "")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {anteprima.righe.length > MOSTRATE && (
            <p className="mt-2 text-xs text-text-3">
              Mostrate le prime {MOSTRATE} righe su {anteprima.righe.length}; il
              riepilogo vale per tutte.
            </p>
          )}
          <button
            type="button"
            className="btn-primary mt-4 h-9 px-4 text-sm"
            disabled={invio || pronte.length === 0}
            onClick={() => void importa()}
          >
            Importa {pronte.length}{" "}
            {pronte.length === 1 ? "riga pronta" : "righe pronte"}
          </button>
          <p className="mt-2 text-xs text-text-3">
            Le righe da correggere non vengono importate: correggerle nel file e
            caricarlo di nuovo — le righe già importate risulteranno «Già
            presente».
          </p>
        </section>
      )}

      {esito && (
        <section className="card p-5" aria-labelledby="t-esito">
          <h2 id="t-esito" className="text-lg font-semibold text-text-1">
            Esito
          </h2>
          <p className="mt-2 text-sm text-text-1" role="status">
            Importate: {esito.importate}
            {esito.saltate.length > 0 && ` · saltate: ${esito.saltate.length}`}
            {esito.errori.length > 0 &&
              ` · non importate: ${esito.errori.length}`}
          </p>
          {[
            ...esito.saltate.map((x) => ({ riga: x.riga, testo: x.motivo })),
            ...esito.errori.map((x) => ({ riga: x.riga, testo: x.errore })),
          ]
            .sort((a, b) => a.riga - b.riga)
            .map((x) => (
              <p
                key={`${x.riga}-${x.testo}`}
                className="mt-1 text-xs text-text-2"
              >
                Riga {x.riga}: {x.testo}
              </p>
            ))}
        </section>
      )}
    </div>
  );
}
