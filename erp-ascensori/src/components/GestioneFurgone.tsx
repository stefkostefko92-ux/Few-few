"use client";

// Бусът (docs/spec/magazzino-furgone.md): наличността, търсене с баркод,
// товарене/разтоварване от склада, инвентаризация и минимум. Едно и също за
// „Furgoni“ (офисът) и „Il mio furgone“ (техникът). Всичко минава през
// движенията на сървъра; правото го решава сървърът — `movimentabile` само
// скрива бутоните, които той би отказал.

import { useCallback, useEffect, useState } from "react";
import { ScheletroDettaglio, Vuoto } from "@/components/ui";
import { ScannerBarcode } from "@/components/ScannerBarcode";
import { apiFetch } from "@/lib/fetch-client";

interface Riga {
  articoloId: string;
  codice: string;
  nome: string;
  barcode: string | null;
  quantita: number;
  sogliaMinima: number | null;
  sottoSoglia: boolean;
}

interface Dati {
  /** `null` — акаунтът няма бус („Il mio furgone“ без връзка). */
  automezzo: {
    id: string;
    targa: string;
    marca: string;
    modello: string;
    conducente: { nome: string; cognome: string } | null;
  } | null;
  righe: Riga[];
}

interface Articolo {
  id: string;
  codice: string;
  nome: string;
  quantita: number;
}

export function GestioneFurgone({
  url,
  movimentabile,
}: {
  url: string;
  movimentabile: boolean;
}) {
  const [dati, setDati] = useState<Dati | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [scelto, setScelto] = useState<Articolo | null>(null);
  const [quantita, setQuantita] = useState("1");
  const [contato, setContato] = useState("");
  const [motivo, setMotivo] = useState("");
  const [soglia, setSoglia] = useState("");
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<Dati & { error?: string }>(url);
    if (!r.ok) {
      setDati(null);
      setErrore(r.dati.error ?? "Furgone non disponibile");
      return null;
    }
    setDati(r.dati);
    return r.dati;
  }, [url]);

  useEffect(() => {
    void carica();
  }, [carica]);

  const cerca = useCallback(async (codice: string) => {
    setErrore(null);
    setMessaggio(null);
    const r = await apiFetch<Articolo & { error?: string }>(
      `/api/articoli/barcode/${encodeURIComponent(codice)}`,
    );
    if (!r.ok) {
      setScelto(null);
      setErrore(r.dati.error ?? "Articolo non trovato");
      return;
    }
    setScelto(r.dati);
    setContato("");
    setMotivo("");
  }, []);

  /**
   * По id — след действие и от таблицата. Повторно търсене по код можеше да
   * върне ДРУГ артикул (код на един = баркод на друг) и следващото „Carica“
   * да отиде към него (преглед на C4).
   */
  const scegli = useCallback(async (articoloId: string) => {
    const r = await apiFetch<{
      articolo: { id: string; codice: string; nome: string };
      centrale: number;
      error?: string;
    }>(`/api/furgoni/giacenze?articoloId=${articoloId}`);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Articolo non trovato");
      return;
    }
    setScelto({ ...r.dati.articolo, quantita: r.dati.centrale });
  }, []);

  if (!dati)
    return errore ? (
      <p
        role="alert"
        className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
      >
        {errore}
      </p>
    ) : (
      <ScheletroDettaglio carte={2} />
    );

  const m = dati.automezzo;
  if (!m)
    return (
      <Vuoto messaggio="Nessun furgone collegato al tuo account: l'amministratore collega l'account al dipendente conducente in «Utenti»" />
    );
  // Функциите по-долу са „издигнати“: стесняването на `m` не стига до тях.
  const idFurgone = m.id;
  const nelFurgone = (id: string) =>
    dati.righe.find((r) => r.articoloId === id)?.quantita ?? 0;
  const rigaScelta = scelto
    ? dati.righe.find((r) => r.articoloId === scelto.id)
    : undefined;

  async function esegui(
    percorso: string,
    metodo: "POST" | "PATCH",
    corpo: unknown,
    ok: (d: Record<string, unknown>) => string,
  ) {
    if (invio) return;
    setInvio(true);
    setErrore(null);
    setMessaggio(null);
    try {
      const r = await apiFetch<Record<string, unknown> & { error?: string }>(
        `/api/furgoni/${idFurgone}/${percorso}`,
        { method: metodo, body: JSON.stringify(corpo) },
      );
      if (!r.ok) {
        setErrore(r.dati.error ?? "Operazione non riuscita");
        return;
      }
      const testo = ok(r.dati);
      await carica();
      // Потвърждението — след опресняването.
      if (scelto) await scegli(scelto.id);
      setMessaggio(testo);
    } finally {
      setInvio(false);
    }
  }

  const q = Number(quantita);
  const qValida = Number.isInteger(q) && q >= 1;

  return (
    <div>
      <p className="mb-4 text-sm text-text-2">
        <span className="font-mono font-semibold text-text-1">{m.targa}</span>{" "}
        {m.marca} {m.modello}
        {m.conducente &&
          ` — conducente ${m.conducente.nome} ${m.conducente.cognome}`}
      </p>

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

      <section className="card mb-6 p-5" aria-labelledby={`t-cerca-${m.id}`}>
        <h2
          id={`t-cerca-${m.id}`}
          className="text-lg font-semibold text-text-1"
        >
          Cerca un articolo
        </h2>
        <div className="mt-3">
          <ScannerBarcode
            id={`barcode-${m.id}`}
            etichetta="Codice a barre o codice"
            onCodice={(c) => void cerca(c)}
            disabilitato={invio}
          />
        </div>
        {scelto && (
          <div className="mt-4 border-t border-border pt-4">
            <p className="text-sm text-text-1">
              <span className="font-mono">{scelto.codice}</span> — {scelto.nome}
            </p>
            <p className="mt-1 text-sm text-text-2" aria-live="polite">
              Nel furgone: <strong>{nelFurgone(scelto.id)}</strong> · In
              magazzino: <strong>{scelto.quantita}</strong>
              {rigaScelta?.sogliaMinima != null &&
                ` · minimo nel furgone ${rigaScelta.sogliaMinima}`}
            </p>
            {movimentabile && (
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div>
                  <label className="label" htmlFor={`q-${m.id}`}>
                    Quantità
                  </label>
                  <input
                    id={`q-${m.id}`}
                    className="input"
                    type="number"
                    min={1}
                    step={1}
                    value={quantita}
                    onChange={(e) => setQuantita(e.target.value)}
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-primary h-9 px-3 text-sm"
                      disabled={invio || !qValida}
                      onClick={() =>
                        void esegui(
                          "trasferimenti",
                          "POST",
                          {
                            articoloId: scelto.id,
                            quantita: q,
                            verso: "CARICO",
                          },
                          () => `Caricati ${q} × ${scelto.codice} nel furgone`,
                        )
                      }
                    >
                      Carica dal magazzino
                    </button>
                    <button
                      type="button"
                      className="btn-secondary h-9 px-3 text-sm"
                      disabled={invio || !qValida}
                      onClick={() =>
                        void esegui(
                          "trasferimenti",
                          "POST",
                          {
                            articoloId: scelto.id,
                            quantita: q,
                            verso: "SCARICO",
                          },
                          () =>
                            `Riportati ${q} × ${scelto.codice} in magazzino`,
                        )
                      }
                    >
                      Scarica in magazzino
                    </button>
                  </div>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void esegui(
                      "inventario",
                      "POST",
                      {
                        articoloId: scelto.id,
                        contato: Number(contato),
                        motivo,
                      },
                      (d) =>
                        d.rettifica === 0
                          ? "Conteggio registrato: nessuna differenza"
                          : `Conteggio registrato: rettifica ${Number(d.rettifica) > 0 ? "+" : ""}${String(d.rettifica)}`,
                    );
                  }}
                >
                  <label className="label" htmlFor={`conta-${m.id}`}>
                    Pezzi contati nel furgone
                  </label>
                  <input
                    id={`conta-${m.id}`}
                    className="input"
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={contato}
                    onChange={(e) => setContato(e.target.value)}
                  />
                  <label className="label mt-2" htmlFor={`motivo-${m.id}`}>
                    Motivo
                  </label>
                  <input
                    id={`motivo-${m.id}`}
                    className="input"
                    required
                    minLength={5}
                    maxLength={200}
                    placeholder="Es. inventario mensile"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn-secondary mt-2 h-9 px-3 text-sm"
                    disabled={invio}
                  >
                    Registra conteggio
                  </button>
                </form>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = soglia.trim() === "" ? null : Number(soglia);
                    void esegui(
                      "soglia",
                      "PATCH",
                      { articoloId: scelto.id, sogliaMinima: v },
                      () =>
                        v === null
                          ? "Minimo nel furgone rimosso"
                          : `Minimo nel furgone: ${v}`,
                    );
                  }}
                >
                  <label className="label" htmlFor={`soglia-${m.id}`}>
                    Minimo nel furgone
                  </label>
                  <input
                    id={`soglia-${m.id}`}
                    className="input"
                    type="number"
                    min={0}
                    step={1}
                    placeholder="Vuoto = nessun minimo"
                    value={soglia}
                    onChange={(e) => setSoglia(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn-secondary mt-2 h-9 px-3 text-sm"
                    disabled={invio}
                  >
                    Salva minimo
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="card p-5" aria-labelledby={`t-giacenza-${m.id}`}>
        <h2
          id={`t-giacenza-${m.id}`}
          className="text-lg font-semibold text-text-1"
        >
          Nel furgone
        </h2>
        {dati.righe.length === 0 ? (
          <div className="mt-3">
            <Vuoto messaggio="Furgone vuoto: caricare gli articoli dal magazzino" />
          </div>
        ) : (
          <table className="mt-3 w-full text-sm">
            <caption className="sr-only">
              Articoli nel furgone {m.targa}
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  Articolo
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Pezzi
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Minimo
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Azioni</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dati.righe.map((r) => (
                <tr key={r.articoloId} className="border-b border-border">
                  <td className="py-2">
                    <span className="font-mono">{r.codice}</span>
                    <span className="block text-xs text-text-3">{r.nome}</span>
                  </td>
                  <td className="py-2 text-right font-mono">
                    {r.quantita}
                    {r.sottoSoglia && (
                      <span className="ml-2 rounded bg-warning-subtle px-1.5 py-0.5 text-xs text-warning-text">
                        Sotto minimo
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right font-mono">
                    {r.sogliaMinima ?? "—"}
                  </td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      className="text-sm text-accent-text hover:underline"
                      onClick={() => {
                        setErrore(null);
                        setMessaggio(null);
                        setContato("");
                        setMotivo("");
                        void scegli(r.articoloId);
                      }}
                    >
                      Seleziona<span className="sr-only"> {r.codice}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
