"use client";

// Обиколки по зони (docs/spec/giri.md): ордините на месеца, групирани по
// община и подредени по адрес; цяла зона се дава на един техник с едно
// натискане, а маршрутът се отваря в Maps на телефона. Без следене на хора.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Badge, Vuoto } from "@/components/ui";
import { IcoPrecedente, IcoSuccessiva } from "@/components/icone";
import { apiFetch, tutteLeRighe } from "@/lib/fetch-client";
import { dataIt } from "@/lib/format";
import { MESI_IT } from "@/lib/calendario";
import { haPermesso, isRuolo } from "@/lib/roles";

interface VisitaVista {
  id: string;
  numero: string;
  oggetto: string;
  stato: string;
  priorita: string;
  data: string;
  matricola: string | null;
  indirizzo: string | null;
  tecnicoId: string | null;
  tecnico: string | null;
}

interface ZonaVista {
  zona: string;
  daAssegnare: number;
  percorsi: string[];
  visite: VisitaVista[];
}

interface Dipendente {
  id: string;
  nome: string;
  cognome: string;
  tipo: string;
  attivo: boolean;
}

function meseDi(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function sposta(mese: string, delta: number) {
  const [a, m] = mese.split("-").map(Number);
  return meseDi(new Date(a, m - 1 + delta, 1));
}

export default function Pagina() {
  const [mese, setMese] = useState(() => meseDi(new Date()));
  const [zone, setZone] = useState<ZonaVista[]>([]);
  const [caricato, setCaricato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [tecnici, setTecnici] = useState<Dipendente[]>([]);
  const [puoAssegnare, setPuoAssegnare] = useState(false);
  const [scelta, setScelta] = useState<Record<string, string>>({});
  const [esito, setEsito] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);

  const carica = useCallback(async () => {
    const r = await apiFetch<{ zone: ZonaVista[]; error?: string }>(
      `/api/giri?mese=${mese}`,
    );
    setCaricato(true);
    if (!r.ok) {
      setErrore(r.dati.error ?? "Impossibile leggere i giri.");
      return;
    }
    setErrore(null);
    setZone(r.dati.zone);
  }, [mese]);

  useEffect(() => {
    void carica();
  }, [carica]);

  useEffect(() => {
    void (async () => {
      const [d, me] = await Promise.all([
        tutteLeRighe<Dipendente>("/api/dipendenti"),
        apiFetch<{ ruolo?: string }>("/api/me"),
      ]);
      if (d.ok)
        setTecnici(d.righe.filter((x) => x.tipo === "TECNICO" && x.attivo));
      const ruolo = me.dati.ruolo;
      if (me.ok && ruolo && isRuolo(ruolo))
        setPuoAssegnare(haPermesso(ruolo, "RESPONSABILE"));
    })();
  }, []);

  async function assegna(z: ZonaVista) {
    const tecnicoId = scelta[z.zona];
    if (!tecnicoId || invio) return;
    setInvio(true);
    setEsito(null);
    try {
      const r = await apiFetch<{ aggiornati?: number; error?: string }>(
        "/api/giri/assegna",
        {
          method: "POST",
          body: JSON.stringify({
            ordineIds: z.visite.map((v) => v.id),
            tecnicoId,
          }),
        },
      );
      if (!r.ok) {
        setEsito(r.dati.error ?? "Errore");
        return;
      }
      const t = tecnici.find((x) => x.id === tecnicoId);
      setEsito(
        `${z.zona}: ${r.dati.aggiornati} ${r.dati.aggiornati === 1 ? "visita assegnata" : "visite assegnate"} a ${t?.nome ?? ""} ${t?.cognome ?? ""}`.trim(),
      );
      void carica();
    } finally {
      setInvio(false);
    }
  }

  const [anno, m] = mese.split("-").map(Number);
  const totale = zone.reduce((n, z) => n + z.visite.length, 0);
  const daAssegnare = zone.reduce((n, z) => n + z.daAssegnare, 0);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-1">
            Giri di manutenzione
          </h1>
          <p className="mt-1 text-sm text-text-3">
            Gli interventi del mese raggruppati per comune e ordinati per
            indirizzo: si assegna una zona intera in un passaggio
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="btn-secondary h-9 w-9 px-0"
            onClick={() => setMese(sposta(mese, -1))}
            aria-label="Mese precedente"
          >
            <IcoPrecedente />
          </button>
          <span
            className="min-w-36 text-center text-sm font-medium text-text-1"
            aria-live="polite"
          >
            {MESI_IT[m - 1]} {anno}
          </span>
          <button
            className="btn-secondary h-9 w-9 px-0"
            onClick={() => setMese(sposta(mese, 1))}
            aria-label="Mese successivo"
          >
            <IcoSuccessiva />
          </button>
        </div>
      </div>

      {caricato && !errore && totale > 0 && (
        <p className="mb-4 text-sm text-text-2">
          {totale} {totale === 1 ? "intervento" : "interventi"} in {zone.length}{" "}
          {zone.length === 1 ? "zona" : "zone"}
          {daAssegnare > 0 && (
            <span className="text-warning-text">
              {" "}
              · {daAssegnare} da assegnare
            </span>
          )}
        </p>
      )}
      {esito && (
        <p
          role="status"
          className="mb-4 rounded-md bg-accent-subtle px-3 py-2 text-sm text-accent-text"
        >
          {esito}
        </p>
      )}

      {errore ? (
        <p role="alert" className="card px-4 py-6 text-sm text-danger-text">
          {errore}
        </p>
      ) : !caricato ? (
        <p className="text-sm text-text-3">Caricamento…</p>
      ) : zone.length === 0 ? (
        <div className="card">
          <Vuoto messaggio="Nessun intervento con impianto in questo mese" />
        </div>
      ) : (
        <div className="space-y-5">
          {zone.map((z) => (
            <section
              key={z.zona}
              className="card overflow-hidden"
              aria-labelledby={`zona-${z.zona}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
                <div>
                  <h2
                    id={`zona-${z.zona}`}
                    className="text-lg font-semibold text-text-1"
                  >
                    {z.zona}
                  </h2>
                  <p className="text-xs text-text-3">
                    {z.visite.length}{" "}
                    {z.visite.length === 1 ? "intervento" : "interventi"}
                    {z.daAssegnare > 0
                      ? ` · ${z.daAssegnare} da assegnare`
                      : " · tutti assegnati"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {z.percorsi.map((u, i) => (
                    <a
                      key={u}
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary h-8 px-3 text-xs"
                    >
                      Apri percorso in Maps
                      {z.percorsi.length > 1
                        ? ` (${i + 1}/${z.percorsi.length})`
                        : ""}
                    </a>
                  ))}
                  {puoAssegnare && z.daAssegnare > 0 && (
                    <>
                      <label className="sr-only" htmlFor={`tec-${z.zona}`}>
                        Tecnico per la zona {z.zona}
                      </label>
                      <select
                        id={`tec-${z.zona}`}
                        className="input h-8 w-44 text-xs"
                        value={scelta[z.zona] ?? ""}
                        onChange={(e) =>
                          setScelta({ ...scelta, [z.zona]: e.target.value })
                        }
                      >
                        <option value="">— Tecnico —</option>
                        {tecnici.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nome} {t.cognome}
                          </option>
                        ))}
                      </select>
                      <button
                        className="btn-primary h-8 px-3 text-xs"
                        disabled={!scelta[z.zona] || invio}
                        onClick={() => void assegna(z)}
                      >
                        Assegna la zona
                      </button>
                    </>
                  )}
                </div>
              </div>
              <ol className="divide-y divide-border">
                {z.visite.map((v, i) => (
                  <li
                    key={v.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm"
                  >
                    <span
                      className="w-6 text-right font-mono text-xs text-text-3"
                      aria-hidden
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-text-1">
                        {v.indirizzo ?? "Indirizzo mancante"}
                      </span>
                      <span className="text-xs text-text-3">
                        {dataIt(v.data)} ·{" "}
                        <Link
                          href={`/ordini/${v.id}`}
                          className="font-mono text-accent-text hover:underline"
                        >
                          {v.numero}
                        </Link>
                        {v.matricola ? ` · ${v.matricola}` : ""}
                      </span>
                    </span>
                    <Badge valore={v.stato} />
                    <span className="w-40 text-right text-xs">
                      {v.tecnico ? (
                        <span className="text-text-2">{v.tecnico}</span>
                      ) : (
                        <span className="font-medium text-warning-text">
                          Da assegnare
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-text-3">
        Il percorso si apre in Google Maps sul dispositivo di chi lo tocca. Il
        gestionale non registra la posizione dei tecnici.
      </p>
    </div>
  );
}
