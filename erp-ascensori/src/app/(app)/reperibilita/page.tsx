"use client";

// Дежурства — кой поема повикванията извън работно време и при блокиран
// човек (docs/spec/chiamate.md, правило 3). Смените не се застъпват: „кой е
// дежурен сега" има един отговор. Записът — RESPONSABILE+.

import { useCallback, useEffect, useState } from "react";
import { Modale, Vuoto } from "@/components/ui";
import { IcoNuovo, IcoElimina } from "@/components/icone";
import { apiFetch, tutteLeRighe } from "@/lib/fetch-client";
import { dataOraIt, perInputDataOra } from "@/lib/format";
import { haPermesso, isRuolo } from "@/lib/roles";

interface Turno {
  id: string;
  inizio: string;
  fine: string;
  note: string | null;
  dipendente: {
    id: string;
    nome: string;
    cognome: string;
    telefono: string | null;
  };
}

interface Dipendente {
  id: string;
  nome: string;
  cognome: string;
  tipo: string;
  attivo: boolean;
}

/** Предложение за нова смяна: довечера 18:00 → утре 08:00. */
function turnoSerale() {
  const inizio = new Date();
  inizio.setHours(18, 0, 0, 0);
  const fine = new Date(inizio);
  fine.setDate(fine.getDate() + 1);
  fine.setHours(8, 0, 0, 0);
  return { inizio: perInputDataOra(inizio), fine: perInputDataOra(fine) };
}

export default function Pagina() {
  const [turni, setTurni] = useState<Turno[]>([]);
  const [ora, setOra] = useState<{ nome: string; fine: string } | null>(null);
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [puoScrivere, setPuoScrivere] = useState(false);
  const [tecnici, setTecnici] = useState<Dipendente[]>([]);
  const [aperto, setAperto] = useState(false);
  const [form, setForm] = useState({
    dipendenteId: "",
    ...turnoSerale(),
    note: "",
  });
  const [erroreForm, setErroreForm] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<{
      righe: Turno[];
      ora: { nome: string; fine: string } | null;
      error?: string;
    }>("/api/reperibilita");
    setCaricato(true);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere i turni.");
      return;
    }
    setErrore(null);
    setTurni(r.dati.righe);
    setOra(r.dati.ora);
  }, []);

  useEffect(() => {
    void carica();
    void (async () => {
      const me = await apiFetch<{ ruolo?: string }>("/api/me");
      const ruolo = me.dati.ruolo;
      if (me.ok && ruolo && isRuolo(ruolo))
        setPuoScrivere(haPermesso(ruolo, "RESPONSABILE"));
      const d = await tutteLeRighe<Dipendente>("/api/dipendenti");
      if (d.ok)
        setTecnici(d.righe.filter((x) => x.tipo === "TECNICO" && x.attivo));
    })();
  }, [carica]);

  async function salva(e: React.FormEvent) {
    e.preventDefault();
    if (invio) return;
    setInvio(true);
    setErroreForm(null);
    try {
      const r = await apiFetch<{ error?: string }>("/api/reperibilita", {
        method: "POST",
        body: JSON.stringify({
          dipendenteId: form.dipendenteId,
          inizio: new Date(form.inizio).toISOString(),
          fine: new Date(form.fine).toISOString(),
          note: form.note || null,
        }),
      });
      if (!r.ok) {
        setErroreForm(r.dati.error ?? "Errore");
        return;
      }
      setAperto(false);
      void carica();
    } finally {
      setInvio(false);
    }
  }

  async function elimina(t: Turno) {
    if (
      !window.confirm(
        `Eliminare il turno di ${t.dipendente.nome} ${t.dipendente.cognome}?`,
      )
    )
      return;
    const r = await apiFetch<{ error?: string }>(`/api/reperibilita/${t.id}`, {
      method: "DELETE",
    });
    if (!r.ok) setErrore(r.dati.error ?? "Errore");
    void carica();
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Reperibilità
          </h1>
          <p className="mt-1 text-sm text-text-3">
            Chi risponde alle chiamate fuori orario e quando c&apos;è una
            persona bloccata
          </p>
        </div>
        {puoScrivere && (
          <button
            className="btn-primary inline-flex items-center gap-1.5"
            onClick={() => {
              setForm({ dipendenteId: "", ...turnoSerale(), note: "" });
              setErroreForm(null);
              setAperto(true);
            }}
          >
            <IcoNuovo />
            Nuovo turno
          </button>
        )}
      </div>

      <div className="card mb-5 px-4 py-3 text-sm">
        {ora ? (
          <p className="text-text-2">
            In servizio ora:{" "}
            <span className="font-medium text-text-1">{ora.nome}</span>, fino al{" "}
            {dataOraIt(ora.fine)}
          </p>
        ) : (
          <p className="text-warning-text">
            Nessun tecnico reperibile in questo momento: le chiamate fuori
            orario vanno al tecnico assegnato all&apos;impianto.
          </p>
        )}
      </div>

      <div className="card overflow-hidden">
        {errore ? (
          <p role="alert" className="px-4 py-6 text-sm text-danger-text">
            {errore}
          </p>
        ) : !caricato ? (
          <p className="px-4 py-6 text-sm text-text-3">Caricamento…</p>
        ) : turni.length === 0 ? (
          <Vuoto messaggio="Nessun turno nelle prossime quattro settimane" />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-strong bg-surface-2 text-left text-xs font-medium uppercase tracking-wide text-text-3">
                  <th className="px-3 py-2.5">Tecnico</th>
                  <th className="px-3 py-2.5">Dal</th>
                  <th className="px-3 py-2.5">Al</th>
                  <th className="hidden px-3 py-2.5 md:table-cell">Note</th>
                  {puoScrivere && (
                    <th className="px-3 py-2.5 text-right">Azioni</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {turni.map((t) => (
                  <tr
                    key={t.id}
                    className="border-b border-border last:border-0 hover:bg-surface-2"
                  >
                    <td className="px-3 py-2.5 text-text-1">
                      {t.dipendente.nome} {t.dipendente.cognome}
                      {t.dipendente.telefono && (
                        <div className="text-xs text-text-3">
                          {t.dipendente.telefono}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-text-2">
                      {dataOraIt(t.inizio)}
                    </td>
                    <td className="px-3 py-2.5 text-text-2">
                      {dataOraIt(t.fine)}
                    </td>
                    <td className="hidden px-3 py-2.5 text-text-3 md:table-cell">
                      {t.note ?? "—"}
                    </td>
                    {puoScrivere && (
                      <td className="px-3 py-2.5 text-right">
                        <button
                          className="btn-ghost h-8 px-2 text-danger-text"
                          onClick={() => void elimina(t)}
                          aria-label={`Elimina il turno di ${t.dipendente.nome} ${t.dipendente.cognome} del ${dataOraIt(t.inizio)}`}
                        >
                          <IcoElimina />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modale
        titolo="Nuovo turno di reperibilità"
        aperto={aperto}
        onChiudi={() => setAperto(false)}
      >
        <form onSubmit={salva} className="space-y-4">
          <div>
            <label className="label" htmlFor="tr-tecnico">
              Tecnico
            </label>
            <select
              id="tr-tecnico"
              className="input"
              required
              value={form.dipendenteId}
              onChange={(e) =>
                setForm({ ...form, dipendenteId: e.target.value })
              }
            >
              <option value="">— Scegliere —</option>
              {tecnici.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome} {t.cognome}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="tr-inizio">
                Inizio
              </label>
              <input
                id="tr-inizio"
                type="datetime-local"
                className="input"
                required
                value={form.inizio}
                onChange={(e) => setForm({ ...form, inizio: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="tr-fine">
                Fine
              </label>
              <input
                id="tr-fine"
                type="datetime-local"
                className="input"
                required
                value={form.fine}
                onChange={(e) => setForm({ ...form, fine: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="tr-note">
              Note
            </label>
            <input
              id="tr-note"
              className="input"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>
          <p className="text-xs text-text-3">
            I turni non si sovrappongono: il cambio di turno alle 08:00 si
            registra come fine di uno e inizio dell&apos;altro alla stessa ora.
          </p>
          {erroreForm && (
            <p
              role="alert"
              className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              {erroreForm}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setAperto(false)}
            >
              Annulla
            </button>
            <button type="submit" className="btn-primary" disabled={invio}>
              Salva turno
            </button>
          </div>
        </form>
      </Modale>
    </div>
  );
}
