"use client";

// Fattura elettronica (docs/spec/sdi-ricevute.md): il pacchetto XML per
// l'intermediario, «Segna come trasmesse» e l'importazione delle ricevute
// dello SdI. Il gestionale prepara i file — la trasmissione resta al canale
// scelto dal cliente.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Vuoto } from "@/components/ui";
import { IcoEsporta } from "@/components/icone";
import { apiFetch, apiFile } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { STATO_LABEL, etichetta } from "@/lib/enum-labels";
import {
  FATTURE_PER_PACCHETTO,
  RICEVUTE_PER_RICHIESTA,
} from "@/lib/sdi/ricevute";

interface Fattura {
  id: string;
  numero: string;
  data: string;
  stato: string;
  statoSdi: string;
  totaleLordo: string;
  scadenzaRinvioSdi: string | null;
  condominio: { nome: string } | null;
  amministratore: {
    ragioneSociale: string | null;
    nome: string;
    cognome: string | null;
  } | null;
}

type EsitoImport =
  | { file: string; esito: "importata"; numero: string; statoSdi: string }
  | { file: string; esito: "gia_importata"; numero: string }
  | { file: string; esito: "scartata"; motivo: string };

const cliente = (f: Fattura) =>
  f.condominio?.nome ??
  f.amministratore?.ragioneSociale ??
  `${f.amministratore?.nome ?? ""} ${f.amministratore?.cognome ?? ""}`.trim();

/** До 200 по статус; `nascoste` — колко не се виждат (казва се, не се реже тихо). */
async function perStato(
  statoSdi: string,
): Promise<{ righe: Fattura[]; nascoste: number }> {
  const r = await apiFetch<{ righe: Fattura[]; totale: number }>(
    `/api/fatture?tipo=EMESSA&statoSdi=${statoSdi}&size=200`,
  );
  if (!r.ok) return { righe: [], nascoste: 0 };
  return {
    righe: r.dati.righe.filter(
      (f) => f.stato !== "BOZZA" && f.stato !== "STORNATA",
    ),
    nascoste: Math.max(0, r.dati.totale - r.dati.righe.length),
  };
}

export default function Pagina() {
  const [daTrasmettere, setDaTrasmettere] = useState<Fattura[]>([]);
  const [scartate, setScartate] = useState<Fattura[]>([]);
  const [nascoste, setNascoste] = useState(0);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [esiti, setEsiti] = useState<EsitoImport[] | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const [n, g, s] = await Promise.all([
      perStato("NON_INVIATA"),
      perStato("GENERATA"),
      perStato("SCARTATA"),
    ]);
    setDaTrasmettere([...n.righe, ...g.righe]);
    setNascoste(n.nascoste + g.nascoste + s.nascoste);
    setScartate(s.righe);
    // Изборът оцелява презареждането (пакет → „Segna come trasmesse“ за
    // същите), но само за фактурите, които още са в списъка.
    const vivi = new Set([...n.righe, ...g.righe].map((f) => f.id));
    setScelte((prima) => new Set([...prima].filter((id) => vivi.has(id))));
  }, []);

  useEffect(() => {
    void carica();
  }, [carica]);

  function inverti(id: string) {
    setScelte((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function pacchetto() {
    if (invio || scelte.size === 0) return;
    setInvio(true);
    setErrore(null);
    setMessaggio(null);
    try {
      const res = await apiFile("/api/sdi/pacchetto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...scelte] }),
      });
      if (!res || !res.ok) {
        const dati = res ? await res.json().catch(() => ({})) : {};
        setErrore(
          (dati as { error?: string }).error ?? "Pacchetto non generato",
        );
        return;
      }
      const blob = await res.blob();
      const nome =
        /filename="([^"]+)"/.exec(
          res.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? "fatture_sdi.zip";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = nome;
      a.click();
      URL.revokeObjectURL(a.href);
      const escluse = Number(res.headers.get("X-Fatture-Escluse") ?? 0);
      setMessaggio(
        `Pacchetto scaricato: ${res.headers.get("X-Fatture-Incluse")} file` +
          (escluse ? ` · ${escluse} escluse (vedere ESCLUSE.txt)` : ""),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function segnaTrasmesse() {
    const ids = daTrasmettere
      .filter((f) => scelte.has(f.id) && f.statoSdi === "GENERATA")
      .map((f) => f.id);
    if (invio || !ids.length) return;
    setInvio(true);
    setErrore(null);
    try {
      let fatte = 0;
      const errori: string[] = [];
      for (const id of ids) {
        const r = await apiFetch<{ error?: string }>(`/api/fatture/${id}/sdi`, {
          method: "PATCH",
          body: JSON.stringify({ stato: "INVIATA" }),
        });
        if (r.ok) fatte++;
        else errori.push(r.dati.error ?? "Errore");
      }
      setMessaggio(
        `Segnate come trasmesse: ${fatte}` +
          (errori.length ? ` · non segnate: ${errori.length}` : ""),
      );
      if (errori.length) setErrore(errori.join(" · "));
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function importa(e: React.ChangeEvent<HTMLInputElement>) {
    const lista = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!lista.length) return;
    setInvio(true);
    setErrore(null);
    setEsiti(null);
    try {
      const files = await Promise.all(
        lista.map(async (f) => ({ nome: f.name, contenuto: await f.text() })),
      );
      // На порции, колкото приема действието: папка от PEC лесно надхвърля
      // една заявка. Подредбата RC → NE важи в порцията; NE, дошло преди RC
      // си, се казва и се внася при следващия импорт.
      const tutti: EsitoImport[] = [];
      for (let i = 0; i < files.length; i += RICEVUTE_PER_RICHIESTA) {
        const r = await apiFetch<{ esiti: EsitoImport[]; error?: string }>(
          "/api/sdi/ricevute",
          {
            method: "POST",
            body: JSON.stringify({
              files: files.slice(i, i + RICEVUTE_PER_RICHIESTA),
            }),
          },
        );
        if (!r.ok) {
          setErrore(
            `${r.dati.error ?? "Importazione non riuscita"}` +
              (tutti.length ? ` (file già elaborati: ${tutti.length})` : ""),
          );
          break;
        }
        tutti.push(...r.dati.esiti);
      }
      setEsiti(tutti);
      void carica();
    } finally {
      setInvio(false);
    }
  }

  const generate = daTrasmettere.filter(
    (f) => scelte.has(f.id) && f.statoSdi === "GENERATA",
  ).length;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Fattura elettronica
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Il gestionale prepara i file XML e legge le ricevute dello SdI; la
          trasmissione avviene tramite il proprio intermediario o il portale
          Fatture e Corrispettivi.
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

      <section className="card mb-6 p-5" aria-labelledby="t-trasmettere">
        <h2 id="t-trasmettere" className="text-lg font-semibold text-text-1">
          Da trasmettere
        </h2>
        {daTrasmettere.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessuna fattura da trasmettere" />
          </div>
        ) : (
          <>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">Fatture da trasmettere</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-text-3">
                  <th scope="col" className="py-2 pr-2 font-medium">
                    <span className="sr-only">Selezione</span>
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Fattura
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Cliente
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Stato SdI
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Totale
                  </th>
                </tr>
              </thead>
              <tbody>
                {daTrasmettere.map((f) => (
                  <tr key={f.id} className="border-b border-border">
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Seleziona ${f.numero}`}
                        checked={scelte.has(f.id)}
                        onChange={() => inverti(f.id)}
                      />
                    </td>
                    <td className="py-2">
                      <Link
                        href={`/fatture/${f.id}`}
                        className="font-mono text-accent-text hover:underline"
                      >
                        {f.numero}
                      </Link>
                      <span className="block text-xs text-text-3">
                        {dataIt(f.data)}
                      </span>
                    </td>
                    <td className="py-2">{cliente(f)}</td>
                    <td className="py-2">
                      {etichetta(STATO_LABEL, f.statoSdi)}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {euro(f.totaleLordo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-sm"
                disabled={
                  invio ||
                  scelte.size === 0 ||
                  scelte.size > FATTURE_PER_PACCHETTO
                }
                onClick={() => void pacchetto()}
              >
                <IcoEsporta />
                Scarica pacchetto XML ({scelte.size})
              </button>
              <button
                type="button"
                className="btn-secondary h-9 px-4 text-sm"
                disabled={invio || generate === 0}
                onClick={() => void segnaTrasmesse()}
              >
                Segna come trasmesse ({generate})
              </button>
            </div>
            <p className="mt-2 text-xs text-text-3">
              «Segna come trasmesse» vale solo per i file già generati: dopo
              averli caricati presso l&apos;intermediario. Un pacchetto contiene
              al massimo {FATTURE_PER_PACCHETTO} fatture.
              {nascoste > 0 &&
                " Sono mostrate solo le prime 200 fatture per stato SdI: le altre compariranno dopo aver trasmesso queste."}
            </p>
          </>
        )}
      </section>

      <section className="card mb-6 p-5" aria-labelledby="t-ricevute">
        <h2 id="t-ricevute" className="text-lg font-semibold text-text-1">
          Importa ricevute SdI
        </h2>
        <p className="mt-1 text-sm text-text-3">
          Ricevute di consegna, scarti, mancate consegne ed esiti in formato XML
          (non .p7m). Lo stato delle fatture si aggiorna da sé; una ricevuta già
          importata non viene registrata due volte.
        </p>
        <label className="label mt-3" htmlFor="ricevute">
          File XML delle ricevute
        </label>
        <input
          id="ricevute"
          type="file"
          accept=".xml,application/xml,text/xml"
          multiple
          disabled={invio}
          onChange={(e) => void importa(e)}
          className="text-sm"
        />
        {esiti && (
          <table className="mt-4 w-full text-sm">
            <caption className="sr-only">Esito dell&apos;importazione</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  File
                </th>
                <th scope="col" className="py-2 font-medium">
                  Esito
                </th>
              </tr>
            </thead>
            <tbody>
              {esiti.map((e) => (
                <tr key={e.file} className="border-b border-border">
                  <td className="py-2 font-mono text-xs">{e.file}</td>
                  <td className="py-2">
                    {e.esito === "importata"
                      ? `Importata: ${e.numero} → ${etichetta(STATO_LABEL, e.statoSdi)}`
                      : e.esito === "gia_importata"
                        ? `Già importata (${e.numero})`
                        : `Scartata: ${e.motivo}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-5" aria-labelledby="t-scartate">
        <h2 id="t-scartate" className="text-lg font-semibold text-text-1">
          Scartate dallo SdI
        </h2>
        <p className="mt-1 text-sm text-text-3">
          Una fattura scartata non è emessa: va corretta e ritrasmessa con lo
          stesso numero entro 5 giorni dallo scarto.
        </p>
        {scartate.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Nessuna fattura scartata" />
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {scartate.map((f) => (
              <li key={f.id} className="flex justify-between gap-3 py-2">
                <Link
                  href={`/fatture/${f.id}`}
                  className="font-mono text-accent-text hover:underline"
                >
                  {f.numero}
                </Link>
                <span className="text-warning-text">
                  {f.scadenzaRinvioSdi
                    ? `Ritrasmettere entro il ${dataIt(f.scadenzaRinvioSdi)}`
                    : "Da ritrasmettere"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
