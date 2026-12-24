"use client";

// Актуализация на абонаментите по ISTAT (docs/spec/canoni-istat.md, част 2):
// клаузата на всеки договор и годишното прилагане с преглед. DIREZIONE+.
// Изменението го въвежда офисът от официалната публикация на ISTAT.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { apiFetch, tutteLeRighe } from "@/lib/fetch-client";
import { euro } from "@/lib/format";

interface Contratto {
  id: string;
  numero: string;
  oggetto: string;
  stato: string;
  canone: string;
  istatQuota: number | null;
  istatSoloAumento: boolean;
  istatUltimoAnno: number | null;
}

interface RigaAnteprima {
  id: string;
  numero: string;
  oggetto: string;
  quota: number;
  attuale: string;
  nuovo: string;
  differenza: string;
  giaAdeguato: boolean;
  ultimoRiferimento: string | null;
  oltreMassimo: boolean;
  bozzePrecedenti: number;
}

/** Таванът на една заявка към `/applica` — изборът се праща на партиди. */
const PARTITA = 500;

interface Parametri {
  anno: number;
  variazione: string;
  riferimento: string;
}

export default function Pagina() {
  const [contratti, setContratti] = useState<Contratto[]>([]);
  const [anno, setAnno] = useState(String(new Date().getFullYear()));
  const [variazione, setVariazione] = useState("");
  const [riferimento, setRiferimento] = useState("");
  const [anteprima, setAnteprima] = useState<{
    righe: RigaAnteprima[];
    sospesi: { id: string; numero: string; oggetto: string }[];
  } | null>(null);
  // Параметрите, с които е направен ПОКАЗАНИЯТ преглед: прилага се точно
  // видяното, не текущото съдържание на полетата.
  const [parametriAnteprima, setParametriAnteprima] =
    useState<Parametri | null>(null);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const caricaContratti = useCallback(async () => {
    const r = await tutteLeRighe<Contratto>("/api/contratti");
    if (r.ok)
      setContratti(
        r.righe.filter((c) => c.stato === "ATTIVO" || c.stato === "SOSPESO"),
      );
  }, []);

  useEffect(() => {
    void caricaContratti();
  }, [caricaContratti]);

  const corpo = (): Parametri => ({
    anno: Number(anno),
    variazione,
    riferimento,
  });

  /** Всяка промяна на параметрите обезсилва прегледа. */
  const nuovoParametro = (set: (v: string) => void) => (v: string) => {
    set(v);
    setAnteprima(null);
    setParametriAnteprima(null);
  };

  async function vediAnteprima(e: React.FormEvent) {
    e.preventDefault();
    setErrore(null);
    setMessaggio(null);
    const inviati = corpo();
    const r = await apiFetch<{
      righe: RigaAnteprima[];
      sospesi: { id: string; numero: string; oggetto: string }[];
      error?: string;
    }>("/api/contratti/istat/anteprima", {
      method: "POST",
      body: JSON.stringify(inviati),
    });
    if (!r.ok) {
      setAnteprima(null);
      setParametriAnteprima(null);
      setErrore(r.dati.error ?? "Errore");
      return;
    }
    setAnteprima(r.dati);
    setParametriAnteprima(inviati);
    setScelte(
      new Set(
        r.dati.righe
          .filter((x) => !x.giaAdeguato && !x.oltreMassimo)
          .map((x) => x.id),
      ),
    );
  }

  async function applica() {
    if (invio || scelte.size === 0 || !parametriAnteprima) return;
    setInvio(true);
    setErrore(null);
    try {
      const ids = [...scelte];
      let aggiornati = 0;
      let invariati = 0;
      let saltati = 0;
      for (let i = 0; i < ids.length; i += PARTITA) {
        const r = await apiFetch<{
          aggiornati: number;
          invariati: number;
          saltati: { id: string; motivo: string }[];
          error?: string;
        }>("/api/contratti/istat/applica", {
          method: "POST",
          body: JSON.stringify({
            ...parametriAnteprima,
            ids: ids.slice(i, i + PARTITA),
          }),
        });
        if (!r.ok) {
          setErrore(
            `${r.dati.error ?? "Errore"}` +
              (aggiornati ? ` (già adeguati: ${aggiornati})` : ""),
          );
          setAnteprima(null);
          setParametriAnteprima(null);
          void caricaContratti();
          return;
        }
        aggiornati += r.dati.aggiornati;
        invariati += r.dati.invariati;
        saltati += r.dati.saltati.length;
      }
      setMessaggio(
        `Canoni adeguati: ${aggiornati} · invariati: ${invariati}` +
          (saltati ? ` · saltati: ${saltati}` : ""),
      );
      setAnteprima(null);
      setParametriAnteprima(null);
      void caricaContratti();
    } finally {
      setInvio(false);
    }
  }

  async function clausola(c: Contratto, quota: number | null) {
    const r = await apiFetch<{ error?: string }>(
      `/api/contratti/${c.id}/istat`,
      {
        method: "PATCH",
        body: JSON.stringify({ quota, soloAumento: c.istatSoloAumento }),
      },
    );
    if (!r.ok) setErrore(r.dati.error ?? "Errore");
    void caricaContratti();
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Adeguamento ISTAT dei canoni
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Una volta l&apos;anno: si inserisce la variazione ufficiale
          dell&apos;indice pubblicata dall&apos;ISTAT, si controlla
          l&apos;anteprima e si applica ai contratti con la clausola. Il
          gestionale non scarica né stima l&apos;indice.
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
      {messaggio && (
        <p
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {messaggio}
        </p>
      )}

      <section className="card mb-6 p-5" aria-labelledby="t-applica">
        <h2 id="t-applica" className="text-lg font-semibold text-text-1">
          Applica l&apos;adeguamento
        </h2>
        <form
          onSubmit={vediAnteprima}
          className="mt-3 grid gap-3 sm:grid-cols-[8rem_10rem_1fr_auto] sm:items-end"
        >
          <div>
            <label className="label" htmlFor="anno">
              Anno
            </label>
            <input
              id="anno"
              className="input"
              inputMode="numeric"
              required
              value={anno}
              onChange={(e) => nuovoParametro(setAnno)(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="variazione">
              Variazione (%)
            </label>
            <input
              id="variazione"
              className="input font-mono"
              placeholder="es. 1,3"
              required
              value={variazione}
              onChange={(e) => nuovoParametro(setVariazione)(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="riferimento">
              Riferimento
            </label>
            <input
              id="riferimento"
              className="input"
              placeholder="es. FOI settembre 2026 su settembre 2025"
              required
              minLength={3}
              maxLength={80}
              value={riferimento}
              onChange={(e) => nuovoParametro(setRiferimento)(e.target.value)}
            />
          </div>
          <button type="submit" className="btn-secondary h-10 px-4 text-sm">
            Anteprima
          </button>
        </form>

        {anteprima &&
          (anteprima.righe.length === 0 ? (
            <div className="mt-4">
              <Vuoto messaggio="Nessun contratto attivo con la clausola ISTAT" />
            </div>
          ) : (
            <>
              <table className="mt-4 w-full text-sm">
                <caption className="sr-only">
                  Anteprima dell&apos;adeguamento
                </caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-3">
                    <th scope="col" className="py-2 pr-2 font-medium">
                      <span className="sr-only">Selezione</span>
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Contratto
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Quota
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Attuale
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Nuovo
                    </th>
                    <th scope="col" className="py-2 pl-3 font-medium">
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {anteprima.righe.map((r) => (
                    <tr key={r.id} className="border-b border-border align-top">
                      <td className="py-2 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Applica a ${r.numero}`}
                          checked={scelte.has(r.id)}
                          disabled={r.giaAdeguato || r.oltreMassimo}
                          onChange={() =>
                            setScelte((s) => {
                              const n = new Set(s);
                              if (n.has(r.id)) n.delete(r.id);
                              else n.add(r.id);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="py-2">
                        <Link
                          href={`/contratti/${r.id}`}
                          className="font-mono text-accent-text hover:underline"
                        >
                          {r.numero}
                        </Link>
                        <span className="block text-xs text-text-3">
                          {r.oggetto}
                        </span>
                      </td>
                      <td className="py-2 text-right font-mono">{r.quota}%</td>
                      <td className="py-2 text-right font-mono">
                        {euro(Number(r.attuale))}
                      </td>
                      <td className="py-2 text-right font-mono font-medium">
                        {euro(Number(r.nuovo))}
                      </td>
                      <td className="py-2 pl-3 text-xs text-text-2">
                        {r.giaAdeguato
                          ? `Già adeguato (${r.ultimoRiferimento ?? "anno in corso"})`
                          : r.oltreMassimo
                            ? "Oltre il massimo del canone"
                            : `${Number(r.differenza) > 0 ? "+" : ""}${euro(Number(r.differenza))}`}
                        {r.bozzePrecedenti > 0 &&
                          ` · ${r.bozzePrecedenti} ${r.bozzePrecedenti === 1 ? "bozza" : "bozze"} al canone precedente`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {anteprima.sospesi.length > 0 && (
                <p className="mt-2 text-xs text-warning-text">
                  Contratti sospesi con la clausola, non adeguati:{" "}
                  {anteprima.sospesi.map((s) => s.numero).join(", ")}
                </p>
              )}
              <button
                type="button"
                className="btn-primary mt-4 h-9 px-4 text-sm"
                disabled={invio || scelte.size === 0}
                onClick={() => void applica()}
              >
                Applica a {scelte.size}{" "}
                {scelte.size === 1 ? "contratto" : "contratti"}
              </button>
            </>
          ))}
      </section>

      <section className="card p-5" aria-labelledby="t-clausola">
        <h2 id="t-clausola" className="text-lg font-semibold text-text-1">
          Clausola ISTAT dei contratti
        </h2>
        <p className="mt-1 text-sm text-text-3">
          La quota della variazione che il contratto prevede (di solito 75% o
          100%). Senza clausola il canone non si adegua.
        </p>
        {contratti.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessun contratto attivo o sospeso" />
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {contratti.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2"
              >
                <span>
                  <span className="font-mono">{c.numero}</span>
                  <span className="text-text-2"> · {c.oggetto}</span>
                  <span className="text-xs text-text-3">
                    {" "}
                    · {euro(Number(c.canone))}
                    {c.istatUltimoAnno
                      ? ` · adeguato ${c.istatUltimoAnno}`
                      : ""}
                  </span>
                </span>
                <span>
                  <label className="sr-only" htmlFor={`q-${c.id}`}>
                    Quota ISTAT di {c.numero}
                  </label>
                  <select
                    id={`q-${c.id}`}
                    className="input h-8 w-40 text-xs"
                    value={c.istatQuota ?? ""}
                    onChange={(e) =>
                      void clausola(
                        c,
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                  >
                    <option value="">Senza clausola</option>
                    <option value="75">75% della variazione</option>
                    <option value="100">100% della variazione</option>
                    {c.istatQuota !== null &&
                      c.istatQuota !== 75 &&
                      c.istatQuota !== 100 && (
                        <option value={c.istatQuota}>
                          {c.istatQuota}% della variazione
                        </option>
                      )}
                  </select>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
