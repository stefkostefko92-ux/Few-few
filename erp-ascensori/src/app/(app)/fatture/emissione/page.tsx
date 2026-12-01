"use client";

// Издаване на черновите на пакет (docs/spec/canoni-istat.md, част 1): какво
// липсва за SDI, избор и „Emetti le selezionate“. Сървърът проверява наново
// всяка фактура в своя транзакция — изборът тук е само предложение.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Vuoto } from "@/components/ui";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { fromCents, toCents } from "@/lib/totals";

/** Таванът на една заявка към `/api/fatture/emetti` — изборът се праща на партиди. */
const PARTITA = 200;

interface Riga {
  id: string;
  numero: string;
  data: string;
  oggetto: string;
  totaleLordo: string;
  contratto: string | null;
  cliente: string | null;
  problemi: string[];
}

interface Esito {
  emesse: string[];
  scartate: { numero: string; motivi: string[] }[];
  saltate: string[];
}

export default function Pagina() {
  const [soloCanoni, setSoloCanoni] = useState(true);
  const [righe, setRighe] = useState<Riga[]>([]);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<{ righe: Riga[]; error?: string }>(
      `/api/fatture/da-emettere${soloCanoni ? "?soloCanoni=1" : ""}`,
    );
    setCaricato(true);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere le bozze.");
      return;
    }
    setErrore(null);
    setRighe(r.dati.righe);
    // Предложение: всички без проблеми.
    setScelte(
      new Set(r.dati.righe.filter((x) => !x.problemi.length).map((x) => x.id)),
    );
  }, [soloCanoni]);

  useEffect(() => {
    void carica();
  }, [carica]);

  const pronte = useMemo(
    () => righe.filter((r) => !r.problemi.length),
    [righe],
  );
  const totaleScelto = fromCents(
    righe
      .filter((r) => scelte.has(r.id))
      .reduce((n, r) => n + toCents(r.totaleLordo), 0),
  );

  async function emetti() {
    if (invio || scelte.size === 0) return;
    setInvio(true);
    setEsito(null);
    try {
      // На партиди по 200 (тавана на сървъра), последователно и със СЪЩИЯ
      // лот: 400 избрани иначе даваха 400 Bad Request и не се издаваше нищо.
      const ids = [...scelte];
      const lotto = crypto.randomUUID();
      const tutto: Esito = { emesse: [], scartate: [], saltate: [] };
      for (let i = 0; i < ids.length; i += PARTITA) {
        const r = await apiFetch<Esito & { error?: string }>(
          "/api/fatture/emetti",
          {
            method: "POST",
            body: JSON.stringify({ ids: ids.slice(i, i + PARTITA), lotto }),
          },
        );
        if (!r.ok) {
          setErrore(
            `${r.dati.error ?? "Errore"}` +
              (tutto.emesse.length
                ? ` (già emesse in questo passaggio: ${tutto.emesse.length})`
                : ""),
          );
          setEsito(tutto);
          void carica();
          return;
        }
        tutto.emesse.push(...r.dati.emesse);
        tutto.scartate.push(...r.dati.scartate);
        tutto.saltate.push(...r.dati.saltate);
      }
      setEsito(tutto);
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
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Emissione fatture
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-3">
            Le bozze da emettere, con il controllo dei requisiti per lo SdI: si
            emettono in un passaggio quelle complete, le altre restano in bozza
            con il motivo.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-text-2">
          <input
            type="checkbox"
            checked={soloCanoni}
            onChange={(e) => setSoloCanoni(e.target.checked)}
          />
          Solo canoni dei contratti
        </label>
      </div>

      {esito && (
        <div
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          <p>
            Emesse {esito.emesse.length}
            {esito.emesse.length ? `: ${esito.emesse.join(", ")}` : ""}
            {esito.scartate.length
              ? ` · non emesse ${esito.scartate.length}`
              : ""}
            {esito.saltate.length
              ? ` · già emesse o non trovate ${esito.saltate.length}`
              : ""}
          </p>
          {esito.scartate.map((x) => (
            <p key={x.numero} className="mt-1 text-xs">
              {x.numero}: {x.motivi.join("; ")}
            </p>
          ))}
        </div>
      )}

      {errore ? (
        <p role="alert" className="card px-4 py-6 text-sm text-danger-text">
          {errore}
        </p>
      ) : !caricato ? (
        <p className="text-sm text-text-3">Caricamento…</p>
      ) : righe.length === 0 ? (
        <div className="card">
          <Vuoto messaggio="Nessuna bozza da emettere" />
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-text-2">
              {righe.length} {righe.length === 1 ? "bozza" : "bozze"} ·{" "}
              {pronte.length} pronte · selezionate {scelte.size} (
              {euro(totaleScelto)})
            </p>
            <button
              type="button"
              className="btn-primary h-9 px-4 text-sm"
              disabled={invio || scelte.size === 0}
              onClick={() => void emetti()}
            >
              {invio ? "Emissione…" : "Emetti le selezionate"}
            </button>
          </div>
          <ul className="card divide-y divide-border overflow-hidden">
            {righe.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={`Seleziona ${r.numero}`}
                  checked={scelte.has(r.id)}
                  disabled={r.problemi.length > 0}
                  onChange={() => inverti(r.id)}
                />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <Link
                      href={`/fatture/${r.id}`}
                      className="font-mono font-medium text-accent-text hover:underline"
                    >
                      {r.numero}
                    </Link>
                    <span className="text-text-1">{r.cliente ?? "—"}</span>
                    <span className="text-xs text-text-3">
                      {dataIt(r.data)}
                      {r.contratto ? ` · contratto ${r.contratto}` : ""}
                    </span>
                  </div>
                  <p className="text-xs text-text-2">{r.oggetto}</p>
                  {r.problemi.length > 0 && (
                    <ul className="mt-1 list-disc pl-4 text-xs text-danger-text">
                      {r.problemi.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <span className="shrink-0 font-mono text-sm text-text-1">
                  {euro(Number(r.totaleLordo))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-6 text-xs text-text-3">
        L&apos;emissione rende il documento definitivo; la trasmissione allo SdI
        resta un passaggio separato.
      </p>
    </div>
  );
}
