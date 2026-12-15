"use client";

// Картичката на поръчка към доставчик (docs/spec/ordini-fornitore.md):
// чернова се редактира; изпратената се получава — складът се движи сам.

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import EditorOrdineFornitore, {
  salvaOrdine,
} from "@/components/EditorOrdineFornitore";
import BadgeOrdineFornitore from "@/components/BadgeOrdineFornitore";
import { ScheletroDettaglio } from "@/components/ui";
import { IcoIndietro, IcoStampa } from "@/components/icone";
import { useRuolo } from "@/components/useRuolo";
import { haPermesso } from "@/lib/roles";
import { apiFetch } from "@/lib/fetch-client";
import { dataIt, euro } from "@/lib/format";
import { ricevibile, type StatoOrdineFornitore } from "@/lib/ordini-fornitore";

interface Riga {
  id: string;
  articoloId: string | null;
  descrizione: string;
  quantita: number;
  quantitaRicevuta: number;
  prezzoUnitario: string;
  totale: string;
  articolo: { codice: string; quantita: number } | null;
}

interface Ordine {
  id: string;
  numero: string;
  stato: StatoOrdineFornitore;
  dataOrdine: string;
  dataPrevista: string | null;
  inviatoAt: string | null;
  chiusoAt: string | null;
  motivoChiusura: string | null;
  updatedAt: string;
  note: string | null;
  totale: string;
  fornitore: {
    id: string;
    ragioneSociale: string;
    email: string | null;
    pec: string | null;
    telefono: string | null;
  };
  righe: Riga[];
}

/** Цена от доставчик — до 4 десетични, без да се закръглява на екрана. */
const prezzo = (v: string) =>
  `${Number(v).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;

export default function Pagina() {
  const { id } = useParams<{ id: string }>();
  const ruolo = useRuolo();
  const responsabile = ruolo !== null && haPermesso(ruolo, "RESPONSABILE");
  const tecnico = ruolo !== null && haPermesso(ruolo, "TECNICO");
  const [o, setO] = useState<Ordine | null>(null);
  const [mancante, setMancante] = useState(false);
  const [ricevute, setRicevute] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string | null>(null);
  const [messaggio, setMessaggio] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  // Незаписани промени в черновата: изпращане и PDF — след записа.
  const [sporco, setSporco] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<Ordine>(`/api/ordini-fornitore/${id}`);
    if (!r.ok) {
      setMancante(true);
      return;
    }
    setO(r.dati);
    // Подразбиране: остатъкът на всеки ред.
    setRicevute(
      Object.fromEntries(
        r.dati.righe.map((x) => [
          x.id,
          String(Math.max(0, x.quantita - x.quantitaRicevuta)),
        ]),
      ),
    );
  }, [id]);

  useEffect(() => {
    void carica();
  }, [carica]);

  async function stato(nuovo: "INVIATO" | "ANNULLATO" | "CHIUSO") {
    if (invio || !o) return;
    let motivo: string | undefined;
    if (nuovo === "ANNULLATO") {
      if (!window.confirm("Annullare l'ordine? Non si potrà riaprire.")) return;
    }
    if (nuovo === "CHIUSO") {
      const m = window.prompt(
        "Motivo della chiusura a saldo (es. il fornitore non consegna il resto):",
      );
      if (m === null) return;
      motivo = m;
    }
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<{ error?: string }>(
        `/api/ordini-fornitore/${id}/stato`,
        {
          method: "PATCH",
          // Показаната версия: сменена междувременно поръчка дава 409.
          body: JSON.stringify({ stato: nuovo, versione: o.updatedAt, motivo }),
        },
      );
      if (!r.ok) setErrore(r.dati.error ?? "Errore");
      else
        setMessaggio(
          nuovo === "INVIATO"
            ? "Ordine segnato come inviato"
            : nuovo === "CHIUSO"
              ? "Ordine chiuso a saldo: il resto non è più atteso"
              : "Ordine annullato",
        );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function ricevi(e: React.FormEvent) {
    e.preventDefault();
    if (invio || !o) return;
    setInvio(true);
    setErrore(null);
    try {
      const r = await apiFetch<{
        stato: StatoOrdineFornitore;
        movimenti: number;
        error?: string;
      }>(`/api/ordini-fornitore/${id}/ricevi`, {
        method: "POST",
        body: JSON.stringify({
          // Само редовете с пристигнало количество: тавaнът на заявката е 200.
          righe: o.righe
            .filter((x) => x.quantitaRicevuta < x.quantita)
            .map((x) => ({
              rigaId: x.id,
              quantita: Number(ricevute[x.id] ?? 0),
            }))
            .filter((x) => x.quantita > 0),
        }),
      });
      if (!r.ok) {
        setErrore(r.dati.error ?? "Errore");
        return;
      }
      setMessaggio(
        `Merce registrata: ${r.dati.movimenti} ${r.dati.movimenti === 1 ? "carico" : "carichi"} di magazzino` +
          (r.dati.stato === "RICEVUTO"
            ? " · ordine completo"
            : " · resta merce da ricevere"),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  if (mancante)
    return (
      <p className="text-sm text-text-2">
        Ordine non trovato.{" "}
        <Link href="/ordini-fornitore" className="text-accent-text underline">
          Torna agli ordini
        </Link>
      </p>
    );
  if (!o) return <ScheletroDettaglio />;

  const modificabile = o.stato === "BOZZA" && responsabile;

  return (
    <div>
      <Link
        href="/ordini-fornitore"
        className="mb-3 inline-flex items-center gap-1 text-sm text-text-3 hover:text-text-1"
      >
        <IcoIndietro />
        Ordini a fornitore
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-semibold tracking-tight text-text-1">
            {o.numero}
          </h1>
          <p className="mt-1 text-sm text-text-2">
            {o.fornitore.ragioneSociale}
            {o.fornitore.email || o.fornitore.pec
              ? ` · ${o.fornitore.email ?? o.fornitore.pec}`
              : ""}
            {o.fornitore.telefono ? ` · ${o.fornitore.telefono}` : ""}
          </p>
          <p className="mt-1 text-xs text-text-3">
            Creato il {dataIt(o.dataOrdine)}
            {o.inviatoAt ? ` · inviato il ${dataIt(o.inviatoAt)}` : ""}
            {o.dataPrevista
              ? ` · consegna prevista ${dataIt(o.dataPrevista)}`
              : ""}{" "}
            · totale {euro(o.totale)} (IVA esclusa)
          </p>
          {o.stato === "CHIUSO" && o.motivoChiusura && (
            <p className="mt-1 text-xs text-text-2">
              Chiuso a saldo il {dataIt(o.chiusoAt)}: {o.motivoChiusura}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sporco ? (
            <span className="text-xs text-warning-text">
              Salvare la bozza per scaricare il PDF e inviarla
            </span>
          ) : (
            <a
              className="btn-secondary inline-flex items-center gap-1.5"
              href={`/api/ordini-fornitore/${id}/pdf`}
              target="_blank"
              rel="noopener"
            >
              <IcoStampa />
              PDF per il fornitore
            </a>
          )}
          <BadgeOrdineFornitore stato={o.stato} />
          {responsabile && o.stato === "BOZZA" && (
            <button
              type="button"
              className="btn-primary h-9 px-3 text-sm"
              disabled={invio || sporco}
              onClick={() => void stato("INVIATO")}
            >
              Segna come inviato
            </button>
          )}
          {responsabile && (o.stato === "BOZZA" || o.stato === "INVIATO") && (
            <button
              type="button"
              className="btn-secondary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() => void stato("ANNULLATO")}
            >
              Annulla ordine
            </button>
          )}
          {responsabile && o.stato === "PARZIALE" && (
            <button
              type="button"
              className="btn-secondary h-9 px-3 text-sm"
              disabled={invio}
              onClick={() => void stato("CHIUSO")}
            >
              Chiudi a saldo
            </button>
          )}
        </div>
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

      {modificabile ? (
        <>
          <p className="mb-3 text-sm text-text-3">
            Bozza: si modifica finché non viene inviata. Il gestionale non
            spedisce l&apos;ordine: scaricare il PDF, inviarlo al fornitore e
            segnarlo come inviato.
          </p>
          <EditorOrdineFornitore
            key={o.totale + o.righe.length}
            iniziale={{
              fornitoreId: o.fornitore.id,
              dataPrevista: o.dataPrevista?.slice(0, 10) ?? "",
              note: o.note ?? "",
            }}
            righeIniziali={o.righe.map((r) => ({
              articoloId: r.articoloId,
              descrizione: r.descrizione,
              quantita: String(r.quantita),
              prezzoUnitario: r.prezzoUnitario,
            }))}
            etichettaSalva="Salva bozza"
            onSalva={async (corpo) => {
              const r = await salvaOrdine(
                `/api/ordini-fornitore/${id}`,
                "PUT",
                corpo,
              );
              if (!r.errore) {
                setMessaggio("Bozza salvata");
                void carica();
              }
              return r.errore;
            }}
            onModificato={setSporco}
          />
        </>
      ) : (
        <form onSubmit={ricevi} className="card p-5">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Righe dell&apos;ordine {o.numero}
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-3">
                <th scope="col" className="py-2 font-medium">
                  Descrizione
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Ordinato
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Già ricevuto
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Prezzo
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Totale
                </th>
                {ricevibile(o.stato) && tecnico && (
                  <th scope="col" className="w-32 py-2 text-right font-medium">
                    Arrivato ora
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {o.righe.map((r) => {
                const residuo = r.quantita - r.quantitaRicevuta;
                return (
                  <tr key={r.id} className="border-b border-border align-top">
                    <td className="py-2">
                      {r.descrizione}
                      {r.articolo ? (
                        <span className="block text-xs text-text-3">
                          In magazzino: {r.articolo.quantita}
                        </span>
                      ) : (
                        <span className="block text-xs text-text-3">
                          Senza articolo: non carica il magazzino
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right font-mono">{r.quantita}</td>
                    <td className="py-2 text-right font-mono">
                      {r.quantitaRicevuta}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {prezzo(r.prezzoUnitario)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {euro(r.totale)}
                    </td>
                    {ricevibile(o.stato) && tecnico && (
                      <td className="py-2 text-right">
                        {residuo > 0 ? (
                          <>
                            <label className="sr-only" htmlFor={`ric-${r.id}`}>
                              Quantità arrivata: {r.descrizione}
                            </label>
                            <input
                              id={`ric-${r.id}`}
                              className="input h-9 text-right font-mono"
                              inputMode="numeric"
                              pattern="[0-9]+"
                              value={ricevute[r.id] ?? "0"}
                              onChange={(e) =>
                                setRicevute((m) => ({
                                  ...m,
                                  [r.id]: e.target.value,
                                }))
                              }
                            />
                          </>
                        ) : (
                          <span className="text-xs text-text-3">Completa</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {ricevibile(o.stato) && tecnico && (
            <button
              type="submit"
              className="btn-primary mt-4 h-9 px-4 text-sm"
              disabled={invio}
            >
              Registra la merce arrivata
            </button>
          )}
        </form>
      )}
    </div>
  );
}
