"use client";

// Данните от огледа в картата на импианта (docs/spec/rilievi.md): „Apri in
// Rilievi“ (търсене по матрикула) и „Confronta con Rilievi“ — разликите поле
// по поле; прилагат се само избраните, а сървърът тегли картата наново от
// Rilievi (не ползва показаното). Етап 2: офертите на картата. Етап 3 (път
// A): „Nuovo rilievo in Rilievi“ стои ВИНАГИ, с матрикулата, адреса и
// техническите данни — то е само връзка и не иска ключ; ключът трябва само за
// сравнението и офертите.

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";
import {
  linkNuovoRilievo,
  linkRicerca,
  type DatiNuovoRilievo,
} from "@/lib/rilievi";
import PreventiviRilievi from "@/components/PreventiviRilievi";

interface Confronto {
  scheda: {
    id: string;
    data: string | null;
    aggiornataIl: string | null;
    link: string;
  } | null;
  altre: number;
  differenze: {
    campo: string;
    etichetta: string;
    attuale: string;
    rilievo: string;
  }[];
  versione: string;
  ricerca: string;
}

export default function RilievoImpianto({
  impiantoId,
  impianto,
  puoModificare,
  onAggiornato,
}: {
  impiantoId: string;
  impianto: DatiNuovoRilievo;
  puoModificare: boolean;
  onAggiornato: () => void;
}) {
  const { matricola } = impianto;
  const [url, setUrl] = useState<string | null>(null);
  const [conChiave, setConChiave] = useState(false);
  const [confronto, setConfronto] = useState<Confronto | null>(null);
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  // Le due aperture in Rilievi sono solo collegamenti e non chiedono la
  // chiave; il confronto e i preventivi sì.
  useEffect(() => {
    void apiFetch<{ configurata: boolean; url: string | null }>(
      "/api/integrazioni/rilievi",
    ).then((r) => {
      setUrl(r.ok ? r.dati.url : null);
      setConChiave(r.ok && r.dati.configurata);
    });
  }, []);

  if (!url) return null;

  async function confronta() {
    if (invio) return;
    setInvio(true);
    setErrore(null);
    setMessaggio(null);
    try {
      const r = await apiFetch<Confronto & { error?: string }>(
        `/api/impianti/${impiantoId}/rilievo`,
      );
      if (!r.ok) {
        setConfronto(null);
        setErrore(r.dati.error ?? "Confronto non riuscito");
        return;
      }
      setConfronto(r.dati);
      setScelti(new Set(r.dati.differenze.map((d) => d.campo)));
    } finally {
      setInvio(false);
    }
  }

  async function applica() {
    if (invio || !confronto?.scheda || scelti.size === 0) return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<{ error?: string }>(
        `/api/impianti/${impiantoId}/rilievo`,
        {
          method: "POST",
          body: JSON.stringify({
            schedaId: confronto.scheda.id,
            campi: [...scelti],
            versione: confronto.versione,
            versioneScheda: confronto.scheda.aggiornataIl,
          }),
        },
      );
      if (!r.ok) {
        setErrore(r.dati.error ?? "Applicazione non riuscita");
        return;
      }
      setConfronto(null);
      setMessaggio(
        `Dati del rilievo applicati: ${scelti.size} ${scelti.size === 1 ? "campo" : "campi"}`,
      );
      onAggiornato();
    } finally {
      setInvio(false);
    }
  }

  return (
    <section className="card mb-6 p-5" aria-labelledby="t-rilievo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="t-rilievo" className="text-lg font-semibold text-text-1">
          Rilievo sul posto
        </h2>
        <div className="flex flex-wrap gap-2">
          <a
            className="btn-secondary inline-flex h-9 items-center px-3 text-sm"
            href={linkRicerca(url, matricola)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Apri in Rilievi
          </a>
          <a
            className="btn-secondary inline-flex h-9 items-center px-3 text-sm"
            href={linkNuovoRilievo(url, impianto)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Nuovo rilievo in Rilievi
          </a>
          {conChiave && (
            <button
              type="button"
              className="btn-secondary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() => void confronta()}
            >
              Confronta con Rilievi
            </button>
          )}
        </div>
      </div>
      <p className="mt-2 text-sm text-text-2">
        Il nuovo rilievo si apre con matricola, indirizzo e dati tecnici già
        scritti; in Rilievi non si salva nulla finché il tecnico non preme
        «Salva».
        {!conChiave &&
          " Per confrontare i dati e vedere i preventivi serve la chiave di Rilievi (Impostazioni → Integrazioni)."}
      </p>
      {errore && (
        <p
          role="alert"
          className="mt-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      {messaggio && (
        <p
          role="status"
          className="mt-3 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {messaggio}
        </p>
      )}
      {confronto && !confronto.scheda && (
        <p className="mt-3 text-sm text-text-2" role="status">
          Nessuna scheda di Rilievi con la matricola {matricola}.{" "}
          <a
            className="text-accent-text underline"
            href={linkNuovoRilievo(url, impianto)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Nuovo rilievo in Rilievi
          </a>{" "}
          (matricola, indirizzo e dati tecnici già scritti).
        </p>
      )}
      {confronto?.scheda && (
        <div className="mt-3">
          <p className="text-sm text-text-2" role="status">
            Scheda di Rilievi
            {confronto.scheda.data
              ? ` del ${dataIt(confronto.scheda.data)}`
              : ""}
            {confronto.altre > 0 &&
              ` (la più recente; altre ${confronto.altre} con la stessa matricola)`}
            {" — "}
            <a
              className="text-accent-text underline"
              href={confronto.scheda.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              apri la scheda
            </a>
            {confronto.differenze.length === 0 &&
              ". I dati tecnici coincidono."}
          </p>
          {confronto.differenze.length > 0 && (
            <>
              <table className="mt-3 w-full text-sm">
                <caption className="sr-only">
                  Differenze tra impianto e rilievo
                </caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-3">
                    <th scope="col" className="py-2 pr-2 font-medium">
                      <span className="sr-only">Applica</span>
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Campo
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Nel gestionale
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Nel rilievo
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {confronto.differenze.map((d) => (
                    <tr key={d.campo} className="border-b border-border">
                      <td className="py-2 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Applica ${d.etichetta}`}
                          checked={scelti.has(d.campo)}
                          disabled={!puoModificare}
                          onChange={() =>
                            setScelti((s) => {
                              const n = new Set(s);
                              if (n.has(d.campo)) n.delete(d.campo);
                              else n.add(d.campo);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="py-2">{d.etichetta}</td>
                      <td className="py-2">{d.attuale || "—"}</td>
                      <td className="py-2 font-medium">{d.rilievo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {puoModificare && (
                <button
                  type="button"
                  className="btn-primary mt-3 h-9 px-3 text-sm"
                  disabled={invio || scelti.size === 0}
                  onClick={() => void applica()}
                >
                  Applica i campi scelti ({scelti.size})
                </button>
              )}
            </>
          )}
          <h3 className="mt-5 mb-2 text-sm font-semibold text-text-1">
            Preventivi di questa scheda in Rilievi
          </h3>
          <PreventiviRilievi scheda={confronto.scheda.id} />
        </div>
      )}
    </section>
  );
}
