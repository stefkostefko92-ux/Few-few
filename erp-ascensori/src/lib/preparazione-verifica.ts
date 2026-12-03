// Подготовка за периодичната проверка (docs/spec/verifica-periodica.md) —
// шестте точки, чисто. Разпоредбите са по действащия текст на D.P.R. 162/1999
// (с DPR 8/2015 и DPR 23/2017), сверен с Normattiva на 2026-12-02 от
// Асансьорчика; продуктът не твърди повече от тях.

import { giorniAllaScadenza } from "@/lib/prescrizioni";
import {
  MESI_VERIFICA_SEMESTRALE,
  mesiControlliManutenzione,
} from "@/lib/normativa/verifiche";

/** Колко дни напред гледа списъкът „Verifiche periodiche". */
export const GIORNI_ORIZZONTE = 90;

/** Чл. 15, ал. 4: проверките на поддържащата фирма — на 6 месеца (товарните: 12). */
export const MESI_SEMESTRALE = MESI_VERIFICA_SEMESTRALE;

/** Контролите по чл. 15, ал. 4 — полетата на рапорта и името им за човека. */
export const CONTROLLI_ART15 = [
  { campo: "vParacadute", etichetta: "Paracadute" },
  { campo: "vLimitatoreVelocita", etichetta: "Limitatore di velocità" },
  { campo: "vFuni", etichetta: "Funi e attacchi" },
  { campo: "vIsolamentoElettrico", etichetta: "Isolamento elettrico" },
  { campo: "vMessaTerra", etichetta: "Messa a terra" },
] as const;

export type EsitoVoce = "OK" | "MANCA" | "ATTENZIONE";

export interface VocePreparazione {
  chiave:
    | "data"
    | "dati"
    | "verbale"
    | "prescrizioni"
    | "semestrale"
    | "assistenza";
  titolo: string;
  riferimento: string;
  esito: EsitoVoce;
  dettaglio: string;
}

export interface DatiPreparazione {
  /** Видът уредба: товарният асансьор се проверява на 12 месеца, не на 6. */
  tipoImpianto?: string | null;
  prossimaVerifica: Date | null;
  /** Изходът на `problemiConformita` — една истина за липсващите данни. */
  conformita: readonly string[];
  ultimaVerifica: {
    data: Date;
    conVerbale: boolean;
    prescrizioniAperte: number;
  } | null;
  ultimaSemestrale: {
    data: Date;
    controlli: Readonly<Record<string, boolean | null | undefined>>;
  } | null;
  assistenza: { numero: string; dataInizio: Date | null } | null;
}

function dataRoma(t: Date): string {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(t);
}

function mesiPrima(t: Date, mesi: number): Date {
  const r = new Date(t);
  r.setUTCMonth(r.getUTCMonth() - mesi);
  return r;
}

export function vociPreparazione(
  d: DatiPreparazione,
  oggi: Date,
): VocePreparazione[] {
  const voci: VocePreparazione[] = [];

  // 1. Датата.
  if (!d.prossimaVerifica)
    voci.push({
      chiave: "data",
      titolo: "Data della verifica",
      riferimento: "art. 13 c.1",
      esito: "ATTENZIONE",
      dettaglio: "Data non nota: concordarla con l'organismo incaricato",
    });
  else {
    const g = giorniAllaScadenza(d.prossimaVerifica, oggi);
    voci.push({
      chiave: "data",
      titolo: "Data della verifica",
      riferimento: "art. 13 c.1",
      esito: g < 0 ? "MANCA" : "OK",
      dettaglio:
        g < 0
          ? `Verifica biennale scaduta il ${dataRoma(d.prossimaVerifica)}`
          : g === 0
            ? "Prevista oggi"
            : `Prevista il ${dataRoma(d.prossimaVerifica)} (fra ${g} ${g === 1 ? "giorno" : "giorni"})`,
    });
  }

  // 2. Идентификационните данни.
  voci.push({
    chiave: "dati",
    titolo: "Dati di identificazione",
    riferimento: "art. 12 e art. 16 c.3",
    esito: d.conformita.length ? "MANCA" : "OK",
    dettaglio: d.conformita.length
      ? d.conformita[0] +
        (d.conformita.length > 1 ? ` (+${d.conformita.length - 1})` : "")
      : "Matricola, Comune e organismo incaricato registrati",
  });

  // 3–4. Протоколът и предписанията от предишната проверка.
  const u = d.ultimaVerifica;
  voci.push(
    !u
      ? {
          chiave: "verbale",
          titolo: "Verbale della verifica precedente",
          riferimento: "art. 16 c.1",
          esito: "ATTENZIONE",
          dettaglio: "Nessuna verifica registrata nel gestionale",
        }
      : {
          chiave: "verbale",
          titolo: "Verbale della verifica precedente",
          riferimento: "art. 16 c.1",
          esito: u.conVerbale ? "OK" : "MANCA",
          dettaglio: u.conVerbale
            ? `Verbale del ${dataRoma(u.data)} allegato`
            : `Allegare il verbale della verifica del ${dataRoma(u.data)}`,
        },
  );
  voci.push(
    !u
      ? {
          chiave: "prescrizioni",
          titolo: "Prescrizioni della verifica precedente",
          riferimento: "art. 13 c.3",
          esito: "ATTENZIONE",
          dettaglio: "Nessuna verifica registrata nel gestionale",
        }
      : {
          chiave: "prescrizioni",
          titolo: "Prescrizioni della verifica precedente",
          riferimento: "art. 13 c.3",
          esito: u.prescrizioniAperte > 0 ? "MANCA" : "OK",
          dettaglio:
            u.prescrizioniAperte > 0
              ? `${u.prescrizioniAperte} ${u.prescrizioniAperte === 1 ? "prescrizione ancora aperta" : "prescrizioni ancora aperte"}: l'organismo verifica che siano eseguite`
              : "Nessuna prescrizione aperta",
        },
  );

  // 5. Проверките на поддържащия: на 6 месеца, на 12 при товарния асансьор.
  const s = d.ultimaSemestrale;
  const riferimento = d.prossimaVerifica ?? oggi;
  const mesi = mesiControlliManutenzione(d.tipoImpianto);
  const titolo = mesi === 12 ? "Controlli annuali" : "Controlli semestrali";
  if (!s)
    voci.push({
      chiave: "semestrale",
      titolo,
      riferimento: "art. 15 c.4",
      esito: "MANCA",
      dettaglio: `Nessun controllo ${mesi === 12 ? "annuale" : "semestrale"} registrato`,
    });
  else {
    const anomalie = CONTROLLI_ART15.filter(
      (c) => s.controlli[c.campo] === false,
    );
    const mancanti = CONTROLLI_ART15.filter(
      (c) => s.controlli[c.campo] == null,
    );
    const vecchio = s.data < mesiPrima(riferimento, mesi);
    const quando = `Ultimo controllo il ${dataRoma(s.data)}`;
    voci.push({
      chiave: "semestrale",
      titolo,
      riferimento: "art. 15 c.4",
      esito: anomalie.length
        ? "MANCA"
        : vecchio || mancanti.length
          ? "ATTENZIONE"
          : "OK",
      dettaglio: anomalie.length
        ? `${quando}: anomalia su ${anomalie.map((c) => c.etichetta.toLowerCase()).join(", ")}`
        : vecchio
          ? `${quando}: oltre ${mesi} mesi prima della verifica`
          : mancanti.length
            ? `${quando}: non registrato ${mancanti.map((c) => c.etichetta.toLowerCase()).join(", ")}`
            : `${quando}: tutti i controlli eseguiti`,
    });
  }

  // 6. Техникът за деня на проверката.
  voci.push({
    chiave: "assistenza",
    titolo: "Tecnico per la verifica",
    riferimento: "art. 13 c.3–4",
    esito: d.assistenza ? "OK" : "MANCA",
    dettaglio: d.assistenza
      ? `Ordine ${d.assistenza.numero}${d.assistenza.dataInizio ? ` del ${dataRoma(d.assistenza.dataInizio)}` : ""}`
      : "Pianificare il tecnico: le operazioni durante la verifica le esegue la ditta di manutenzione",
  });

  return voci;
}

/** Готов = нито една точка „липсва"; „внимание" не спира. */
export function prontezza(voci: readonly VocePreparazione[]): {
  ok: number;
  totale: number;
  pronto: boolean;
} {
  return {
    ok: voci.filter((v) => v.esito === "OK").length,
    totale: voci.length,
    pronto: voci.every((v) => v.esito !== "MANCA"),
  };
}

/** Денят на проверката; без дата или при минала — след седмица. */
export function dataAssistenzaPredefinita(
  prossimaVerifica: Date | null,
  oggi: Date,
): Date {
  if (prossimaVerifica && prossimaVerifica.getTime() > oggi.getTime())
    return prossimaVerifica;
  return new Date(oggi.getTime() + 7 * 86_400_000);
}
