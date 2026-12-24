"use client";

// Чернова на поръчка към доставчик: заглавие и редове
// (docs/spec/ordini-fornitore.md, т. 2). Ползва се за нова поръчка и за
// промяна на чернова — тоталът се смята на сървъра, тук е само за ориентир.

import { useEffect, useState } from "react";
import { apiFetch, tutteLeRighe } from "@/lib/fetch-client";
import { IcoNuovoPiccolo, IcoElimina } from "@/components/icone";

export interface RigaEditor {
  articoloId: string | null;
  descrizione: string;
  quantita: string;
  prezzoUnitario: string;
}

export interface TestataEditor {
  fornitoreId: string;
  dataPrevista: string;
  note: string;
}

interface Opzione {
  id: string;
  etichetta: string;
  prezzo?: string | null;
  attivo?: boolean;
}

const RIGA_VUOTA: RigaEditor = {
  articoloId: null,
  descrizione: "",
  quantita: "1",
  prezzoUnitario: "0",
};

export default function EditorOrdineFornitore({
  iniziale,
  righeIniziali,
  etichettaSalva,
  onSalva,
  onModificato,
}: {
  iniziale: TestataEditor;
  righeIniziali: RigaEditor[];
  etichettaSalva: string;
  onSalva: (
    corpo: Record<string, unknown>,
  ) => Promise<string | null /* грешка */>;
  /** Незаписани промени — родителят спира изпращането и PDF-а дотогава. */
  onModificato?: (sporco: boolean) => void;
}) {
  const [testata, setTestata] = useState(iniziale);
  const [righe, setRighe] = useState<RigaEditor[]>(
    righeIniziali.length ? righeIniziali : [{ ...RIGA_VUOTA }],
  );
  const [fornitori, setFornitori] = useState<Opzione[]>([]);
  const [articoli, setArticoli] = useState<Opzione[]>([]);
  const [errore, setErrore] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  useEffect(() => {
    void (async () => {
      const [f, a] = await Promise.all([
        tutteLeRighe<{ id: string; ragioneSociale: string; attivo: boolean }>(
          "/api/fornitori",
        ),
        tutteLeRighe<{
          id: string;
          codice: string;
          nome: string;
          prezzoAcquisto: string | null;
        }>("/api/articoli?attivo=true"),
      ]);
      if (f.ok)
        setFornitori(
          f.righe.map((x) => ({
            id: x.id,
            etichetta: x.ragioneSociale,
            attivo: x.attivo,
          })),
        );
      if (a.ok)
        setArticoli(
          a.righe.map((x) => ({
            id: x.id,
            etichetta: `${x.codice} — ${x.nome}`,
            prezzo: x.prezzoAcquisto,
          })),
        );
    })();
  }, []);

  const sporca = () => onModificato?.(true);
  const cambia = (i: number, campo: Partial<RigaEditor>) => {
    sporca();
    setRighe((rr) => rr.map((r, j) => (j === i ? { ...r, ...campo } : r)));
  };

  function scegliArticolo(i: number, id: string) {
    const a = articoli.find((x) => x.id === id);
    cambia(
      i,
      a
        ? {
            articoloId: a.id,
            descrizione: a.etichetta,
            prezzoUnitario: a.prezzo ?? righe[i].prezzoUnitario,
          }
        : { articoloId: null },
    );
  }

  async function salva(e: React.FormEvent) {
    e.preventDefault();
    if (invio) return;
    setInvio(true);
    setErrore(null);
    try {
      const err = await onSalva({
        fornitoreId: testata.fornitoreId,
        dataPrevista: testata.dataPrevista || null,
        note: testata.note || null,
        righe: righe.map((r) => ({
          articoloId: r.articoloId,
          descrizione: r.descrizione,
          quantita: Number(r.quantita),
          prezzoUnitario: r.prezzoUnitario,
        })),
      });
      if (err) setErrore(err);
      else onModificato?.(false);
    } finally {
      setInvio(false);
    }
  }

  return (
    <form onSubmit={salva} className="card p-5">
      {errore && (
        <p
          role="alert"
          className="mb-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
        >
          {errore}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="of-fornitore">
            Fornitore
          </label>
          <select
            id="of-fornitore"
            className="input"
            required
            value={testata.fornitoreId}
            onChange={(e) => {
              sporca();
              setTestata({ ...testata, fornitoreId: e.target.value });
            }}
          >
            <option value="">Scegli…</option>
            {fornitori
              .filter((f) => f.attivo || f.id === testata.fornitoreId)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.etichetta}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="of-data">
            Consegna prevista
          </label>
          <input
            id="of-data"
            type="date"
            className="input"
            value={testata.dataPrevista}
            onChange={(e) => {
              sporca();
              setTestata({ ...testata, dataPrevista: e.target.value });
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="of-note">
            Note per il fornitore
          </label>
          <input
            id="of-note"
            className="input"
            maxLength={2000}
            value={testata.note}
            onChange={(e) => {
              sporca();
              setTestata({ ...testata, note: e.target.value });
            }}
          />
        </div>
      </div>

      <table className="mt-5 w-full text-sm">
        <caption className="sr-only">Righe dell&apos;ordine</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-text-3">
            <th scope="col" className="py-2 font-medium">
              Articolo di magazzino
            </th>
            <th scope="col" className="py-2 font-medium">
              Descrizione
            </th>
            <th scope="col" className="w-24 py-2 text-right font-medium">
              Quantità
            </th>
            <th scope="col" className="w-32 py-2 text-right font-medium">
              Prezzo unitario (€)
            </th>
            <th scope="col" className="w-10 py-2">
              <span className="sr-only">Azioni</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {righe.map((r, i) => (
            <tr key={i} className="border-b border-border align-top">
              <td className="py-2 pr-2">
                <label className="sr-only" htmlFor={`of-art-${i}`}>
                  Articolo della riga {i + 1}
                </label>
                <select
                  id={`of-art-${i}`}
                  className="input h-9 text-xs"
                  value={r.articoloId ?? ""}
                  onChange={(e) => scegliArticolo(i, e.target.value)}
                >
                  <option value="">Nessuno (servizio, trasporto…)</option>
                  {articoli.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.etichetta}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-2 pr-2">
                <label className="sr-only" htmlFor={`of-descr-${i}`}>
                  Descrizione della riga {i + 1}
                </label>
                <input
                  id={`of-descr-${i}`}
                  className="input h-9"
                  required
                  maxLength={300}
                  value={r.descrizione}
                  onChange={(e) => cambia(i, { descrizione: e.target.value })}
                />
              </td>
              <td className="py-2 pr-2">
                <label className="sr-only" htmlFor={`of-q-${i}`}>
                  Quantità della riga {i + 1}
                </label>
                <input
                  id={`of-q-${i}`}
                  className="input h-9 text-right font-mono"
                  inputMode="numeric"
                  required
                  pattern="[0-9]+"
                  value={r.quantita}
                  onChange={(e) => cambia(i, { quantita: e.target.value })}
                />
              </td>
              <td className="py-2 pr-2">
                <label className="sr-only" htmlFor={`of-p-${i}`}>
                  Prezzo unitario della riga {i + 1}
                </label>
                <input
                  id={`of-p-${i}`}
                  className="input h-9 text-right font-mono"
                  inputMode="decimal"
                  required
                  value={r.prezzoUnitario}
                  onChange={(e) =>
                    cambia(i, { prezzoUnitario: e.target.value })
                  }
                />
              </td>
              <td className="py-2 text-right">
                <button
                  type="button"
                  className="btn-ghost h-9 px-2"
                  disabled={righe.length === 1}
                  onClick={() => {
                    sporca();
                    setRighe((rr) => rr.filter((_, j) => j !== i));
                  }}
                >
                  <IcoElimina />
                  <span className="sr-only">Togli la riga {i + 1}</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-text-3">
        Prezzi IVA esclusa, fino a 4 decimali (es. 0,0045 per la viteria): il
        totale si arrotonda per riga, non per prezzo.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-sm"
          onClick={() => {
            sporca();
            setRighe((rr) => [...rr, { ...RIGA_VUOTA }]);
          }}
        >
          <IcoNuovoPiccolo />
          Aggiungi riga
        </button>
        <button
          type="submit"
          className="btn-primary h-9 px-4 text-sm"
          disabled={invio}
        >
          {etichettaSalva}
        </button>
      </div>
    </form>
  );
}

/** Помощник за страниците: запис през API и текстът на грешката. */
export async function salvaOrdine(
  url: string,
  metodo: "POST" | "PUT",
  corpo: Record<string, unknown>,
): Promise<{ id?: string; errore: string | null }> {
  const r = await apiFetch<{ id?: string; error?: string }>(url, {
    method: metodo,
    body: JSON.stringify(corpo),
  });
  return r.ok
    ? { id: r.dati.id, errore: null }
    : { errore: r.dati.error ?? "Errore" };
}
