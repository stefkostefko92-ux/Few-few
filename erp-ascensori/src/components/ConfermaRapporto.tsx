"use client";

// „Firma e conferma“ (docs/spec/rapporto-intervento.md, т. 1–4, 10): окончателният рапорт само за четене — така,
// както ще излезе в PDF-а, — двата подписа с имената и отпечатъкът на показаното. Отпечатъкът се смята ТУК, от
// същото съдържание и със същия модул като на сървъра: сървърът подписва само ако неговият е същият.
//
// Онлайн прегледът идва от сървъра (`GET /conferma`); офлайн — от рапорта в опашката и данните на ордина, които
// страницата вече има. Тогава подписът чака в опашката заедно с отпечатъка; ако сървърът види друго съдържание,
// отказва (422) и човекът вижда защо.

import { useEffect, useMemo, useState } from "react";
import { Modale } from "@/components/ui";
import Firma from "@/components/Firma";
import { apiFetch } from "@/lib/fetch-client";
import {
  contenutoDaRiga,
  improntaContenuto,
  type Istantanea,
  type RigaRapporto,
} from "@/lib/rapporto/impronta";
import {
  ETICHETTA_AZIONE,
  ETICHETTA_PARTE,
  ETICHETTA_STATO_ARRIVO,
  ETICHETTA_STATO_PARTENZA,
  type Azione,
  type Parte,
  type StatoArrivo,
  type StatoPartenza,
} from "@/lib/rapporto/lavori";
import { CONTROLLI_ART15 } from "@/lib/normativa/verifiche";
import {
  TIPO_INTERVENTO_LABEL,
  type TipoIntervento,
} from "@/lib/normativa/interventi";
import { dataOraIt } from "@/lib/format";
import type { FirmaInCoda } from "@/lib/coda-offline";

const ESITO: Record<string, string> = {
  RISOLTO: "Risolto",
  DA_COMPLETARE: "Da completare",
  RINVIATO: "Rinviato",
  NON_RISOLVIBILE: "Non risolvibile",
};

export interface AnteprimaRapporto {
  riga: RigaRapporto & { numero?: string; updatedAt?: string };
  istantanea: Istantanea;
}

interface RispostaAnteprima {
  rapportino: RigaRapporto & { numero: string; updatedAt: string };
  istantanea: Istantanea;
  firmaDisattivata: string | null;
  error?: string;
}

export default function ConfermaRapporto({
  rapportinoId,
  locale,
  onChiudi,
  onFirmato,
}: {
  /** Рапорт на сървъра. */
  rapportinoId?: string;
  /** Рапорт в опашката на телефона: прегледът е сглобен тук, подписът отива в опашката. */
  locale?: AnteprimaRapporto & {
    onFirmaLocale: (f: FirmaInCoda) => Promise<void>;
  };
  onChiudi: () => void;
  onFirmato: () => void;
}) {
  const [anteprima, setAnteprima] = useState<AnteprimaRapporto | null>(
    locale ?? null,
  );
  const [disattivata, setDisattivata] = useState(false);
  const [firmaTecnico, setFirmaTecnico] = useState<string | null>(null);
  const [nomeTecnico, setNomeTecnico] = useState(
    locale?.istantanea.tecnico ?? "",
  );
  const [firmaCliente, setFirmaCliente] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [ruolo, setRuolo] = useState("");
  const [impronta, setImpronta] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);

  async function caricaAnteprima() {
    if (!rapportinoId) return;
    const r = await apiFetch<RispostaAnteprima>(
      `/api/rapportini/${rapportinoId}/conferma`,
    );
    if (!r.ok) {
      setErrore(r.dati.error ?? "Rapportino non disponibile");
      return;
    }
    setAnteprima({ riga: r.dati.rapportino, istantanea: r.dati.istantanea });
    setDisattivata(!!r.dati.firmaDisattivata);
    setNomeTecnico((n) => n || r.dati.istantanea.tecnico || "");
  }

  useEffect(() => {
    void caricaAnteprima();
    // Прегледът се зарежда веднъж при отваряне; наново — само след отказ (422).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rapportinoId]);

  // Ролята е част от показаното: отпечатъкът се смята наново при всяка промяна.
  const istantanea = useMemo<Istantanea | null>(
    () =>
      anteprima && {
        ...anteprima.istantanea,
        ruoloFirmatario: ruolo.trim() || null,
      },
    [anteprima, ruolo],
  );
  useEffect(() => {
    let vivo = true;
    // Докато новият отпечатък се смята, старият не бива да тръгне (бутонът е изключен без отпечатък).
    setImpronta(null);
    if (!anteprima || !istantanea) return;
    void improntaContenuto(contenutoDaRiga(anteprima.riga, istantanea)).then(
      (i) => vivo && setImpronta(i),
    );
    return () => {
      vivo = false;
    };
  }, [anteprima, istantanea]);

  async function conferma(e: React.FormEvent) {
    e.preventDefault();
    if (inCorso || !anteprima || !impronta) return;
    if (!firmaTecnico || !firmaCliente) {
      setErrore(
        "Servono entrambe le firme: del tecnico e di chi firma per il cliente",
      );
      return;
    }
    setInCorso(true);
    setErrore(null);
    const firma: FirmaInCoda = {
      impronta,
      firmaTecnico,
      firmaTecnicoNome: nomeTecnico.trim(),
      firmaCliente,
      firmatarioNome: nome.trim(),
      firmatarioRuolo: ruolo.trim() || null,
    };
    try {
      if (locale) {
        await locale.onFirmaLocale(firma);
        onFirmato();
        return;
      }
      const r = await apiFetch<{ error?: string; codice?: string }>(
        `/api/rapportini/${rapportinoId}/conferma`,
        {
          method: "POST",
          body: JSON.stringify({
            ...firma,
            updatedAt: anteprima.riga.updatedAt ?? null,
          }),
        },
      );
      if (!r.ok) {
        setErrore(r.dati.error ?? "Errore");
        // Съдържанието се е сменило: прегледът наново, подписите — отначало.
        if (r.stato === 409 || r.dati.codice === "impronta_diversa")
          void caricaAnteprima();
        return;
      }
      onFirmato();
    } finally {
      setInCorso(false);
    }
  }

  const riga = anteprima?.riga;
  const titolo = `Firma e conferma${riga?.numero ? ` — ${riga.numero}` : " — rapportino salvato sul telefono"}`;

  return (
    <Modale titolo={titolo} aperto onChiudi={onChiudi} largo>
      {!anteprima || !istantanea || !riga ? (
        <p className="text-sm text-text-3">{errore ?? "Caricamento…"}</p>
      ) : (
        <form onSubmit={conferma}>
          <Riepilogo riga={riga} istantanea={istantanea} />

          {!riga.statoPartenza && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              Manca lo stato dell&apos;impianto alla partenza: il rapportino non
              si può firmare.
            </p>
          )}
          {disattivata && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              Firma non disponibile: la chiave del sigillo non è configurata sul
              server. Avvisare l&apos;amministratore.
            </p>
          )}

          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            <fieldset>
              <legend className="mb-2 font-medium text-text-1">
                Il tecnico
              </legend>
              <label className="label" htmlFor="cf-tecnico">
                Nome e cognome del tecnico{" "}
                <span className="text-danger-text">*</span>
              </label>
              <input
                id="cf-tecnico"
                className="input"
                required
                maxLength={120}
                value={nomeTecnico}
                onChange={(e) => setNomeTecnico(e.target.value)}
              />
              <div className="mt-3 overflow-x-auto">
                <Firma
                  etichetta="Firma del tecnico"
                  larghezza={420}
                  altezza={160}
                  onCambia={setFirmaTecnico}
                />
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-medium text-text-1">
                Per il cliente
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="cf-nome">
                    Nome e cognome di chi firma{" "}
                    <span className="text-danger-text">*</span>
                  </label>
                  <input
                    id="cf-nome"
                    className="input"
                    required
                    maxLength={200}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="cf-ruolo">
                    Qualifica
                  </label>
                  <input
                    id="cf-ruolo"
                    className="input"
                    maxLength={200}
                    placeholder="Amministratore, portiere…"
                    value={ruolo}
                    onChange={(e) => setRuolo(e.target.value)}
                  />
                </div>
              </div>
              <div className="mt-3 overflow-x-auto">
                <Firma
                  etichetta="Firma di chi firma per il cliente"
                  larghezza={420}
                  altezza={160}
                  onCambia={setFirmaCliente}
                />
              </div>
            </fieldset>
          </div>

          <p className="mt-4 text-xs text-text-3">
            Impronta del rapportino mostrato:{" "}
            <span className="font-mono text-text-2">
              {impronta ? `${impronta.slice(0, 16)}…` : "…"}
            </span>
            . Dopo la conferma il rapportino non si modifica più. La firma
            tracciata non prova chi ha firmato: come su carta, vale come
            accettazione dell&apos;intervento descritto.
          </p>

          {errore && (
            <p
              role="alert"
              className="mt-4 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text"
            >
              {errore}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onChiudi}>
              Annulla
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={
                inCorso || !impronta || !riga.statoPartenza || disattivata
              }
            >
              {inCorso ? "Invio…" : "Firma e conferma"}
            </button>
          </div>
        </form>
      )}
    </Modale>
  );
}

/** Рапортът само за четене — същите части като в PDF-а. */
export function Riepilogo({
  riga,
  istantanea,
}: {
  riga: RigaRapporto;
  istantanea: Istantanea;
}) {
  const lavori = contenutoDaRiga(riga, istantanea).lavori;
  const controlli = CONTROLLI_ART15.filter(
    (c) => riga[c.campo] === true || riga[c.campo] === false,
  );
  const sn = (v: boolean | null | undefined) =>
    v === true ? "Sì" : v === false ? "No" : "—";
  return (
    <div className="space-y-4 rounded-md border border-border p-4 text-sm">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <Voce
          t="Impianto"
          v={
            istantanea.impianto
              ? `${istantanea.impianto.matricola} — ${istantanea.impianto.indirizzo}`
              : "—"
          }
        />
        <Voce
          t="Ordine"
          v={`${istantanea.ordine.numero} — ${istantanea.ordine.oggetto}`}
        />
        <Voce t="Data" v={dataOraIt(String(riga.dataOra))} />
        <Voce
          t="Orario"
          v={`${riga.oraArrivo ?? "—"} – ${riga.oraFine ?? "—"}`}
        />
        <Voce
          t="Motivo dell'intervento"
          v={
            TIPO_INTERVENTO_LABEL[riga.tipoIntervento as TipoIntervento] ??
            riga.tipoIntervento
          }
        />
        <Voce t="Cosa è stato segnalato" v={riga.segnalato || "—"} />
        <Voce
          t="All'arrivo l'impianto era"
          v={
            riga.statoArrivo
              ? ETICHETTA_STATO_ARRIVO[riga.statoArrivo as StatoArrivo]
              : "—"
          }
        />
        <Voce
          t="Tecnici"
          v={
            [istantanea.tecnico, riga.altriTecnici]
              .filter(Boolean)
              .join(", ") || "—"
          }
        />
      </dl>

      <section>
        <h3 className="font-medium text-text-1">Lavori eseguiti</h3>
        {lavori.length ? (
          <ul className="mt-1 list-disc pl-5">
            {lavori.map((l, i) => (
              <li key={i}>
                {ETICHETTA_PARTE[l.parte as Parte]} ·{" "}
                {ETICHETTA_AZIONE[l.azione as Azione]}
                {l.descrizione ? ` · ${l.descrizione}` : ""}
                {l.quantita ? ` · ${l.quantita}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-3">—</p>
        )}
        <p className="mt-2 whitespace-pre-wrap text-text-2">
          {riga.descrizione}
        </p>
      </section>

      {controlli.length > 0 && (
        <section>
          <h3 className="font-medium text-text-1">Verifiche art. 15</h3>
          <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
            {controlli.map((c) => (
              <li key={c.campo}>
                {c.etichetta}: {riga[c.campo] ? "conforme" : "NON conforme"}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(istantanea.materiali.length > 0 || riga.materiali) && (
        <section>
          <h3 className="font-medium text-text-1">Materiali</h3>
          <ul className="mt-1 list-disc pl-5">
            {istantanea.materiali.map((m, i) => (
              <li key={i}>
                {m.codice} — {m.nome} × {m.quantita}
              </li>
            ))}
            {riga.materiali
              ?.split("\n")
              .map((x) => x.trim())
              .filter(Boolean)
              .map((x, i) => (
                <li key={`t${i}`}>{x}</li>
              ))}
          </ul>
        </section>
      )}

      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <Voce t="Esito" v={ESITO[riga.esito] ?? riga.esito} />
        <Voce t="Ore di lavoro" v={String(riga.oreLavoro)} />
        <Voce
          t="Prove di funzionamento eseguite"
          v={sn(riga.proveFunzionamento)}
        />
        <Voce
          t="Alla partenza l'impianto è"
          v={
            riga.statoPartenza
              ? ETICHETTA_STATO_PARTENZA[riga.statoPartenza as StatoPartenza]
              : "—"
          }
        />
      </dl>
      {riga.noteCliente && (
        <section>
          <h3 className="font-medium text-text-1">Note per il cliente</h3>
          <p className="whitespace-pre-wrap text-text-2">{riga.noteCliente}</p>
        </section>
      )}
    </div>
  );
}

function Voce({ t, v }: { t: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-text-3">{t}</dt>
      <dd className="text-text-1">{v}</dd>
    </div>
  );
}
