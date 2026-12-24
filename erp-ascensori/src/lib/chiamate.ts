// Повиквания, дежурства и публичен сигнал от QR — чистите правила.
//
// Спецификацията е в docs/spec/chiamate.md. Тук няма база и няма часовник по
// подразбиране: моментът се подава отвън, иначе „работно време" не може да се
// провери в тест.

import { randomBytes } from "node:crypto";

export const TIPI_CHIAMATA = [
  "PERSONA_BLOCCATA",
  "GUASTO_FERMO",
  "GUASTO_IN_SERVIZIO",
  "ALTRO",
] as const;
export type TipoChiamata = (typeof TIPI_CHIAMATA)[number];

export const CANALI_CHIAMATA = [
  "TELEFONO",
  "QR",
  "EMAIL",
  "PORTALE",
  "TELEALLARME",
] as const;
export type CanaleChiamata = (typeof CANALI_CHIAMATA)[number];

export const STATI_CHIAMATA = [
  "NUOVA",
  "IN_GESTIONE",
  "CHIUSA",
  "ANNULLATA",
] as const;
export type StatoChiamata = (typeof STATI_CHIAMATA)[number];

export type Priorita = "ORDINARIA" | "URGENTE" | "EMERGENZA";

/** Т. 1: блокиран човек е спешност; спряна уредба — бърза. */
export function prioritaPerTipo(tipo: TipoChiamata): Priorita {
  switch (tipo) {
    case "PERSONA_BLOCCATA":
      return "EMERGENZA";
    case "GUASTO_FERMO":
      return "URGENTE";
    default:
      return "ORDINARIA";
  }
}

const RANGO: Record<Priorita, number> = {
  ORDINARIA: 0,
  URGENTE: 1,
  EMERGENZA: 2,
};

/**
 * Т. 2. `IN_GESTIONE` се влиза САМО през създаване на ордин — маршрутът за
 * състояние го отказва; тук е позволено, защото таблицата описва графа.
 */
const TRANSIZIONI: Record<StatoChiamata, readonly StatoChiamata[]> = {
  NUOVA: ["IN_GESTIONE", "CHIUSA", "ANNULLATA"],
  // Повикване с ордин не се „анулира": работата е тръгнала, а следата трябва
  // да остане. Ако е било фалшиво, ординът се анулира, повикването — затваря.
  IN_GESTIONE: ["CHIUSA"],
  CHIUSA: [],
  ANNULLATA: [],
};

export function transizioneChiamataAmmessa(
  da: StatoChiamata,
  a: StatoChiamata,
): boolean {
  return TRANSIZIONI[da].includes(a);
}

// ── Дежурства (т. 3) ────────────────────────────────────────────────────────

export const MAX_GIORNI_TURNO = 14;

export interface Intervallo {
  inizio: Date;
  fine: Date;
}

export interface Turno extends Intervallo {
  id: string;
  dipendenteId: string;
}

/** Съобщение на италиански, когато смяната не е валидна; иначе `null`. */
export function validaTurno(t: Intervallo): string | null {
  if (!(t.fine.getTime() > t.inizio.getTime()))
    return "La fine del turno deve essere successiva all'inizio";
  if (t.fine.getTime() - t.inizio.getTime() > MAX_GIORNI_TURNO * 86_400_000)
    return `Un turno di reperibilità dura al massimo ${MAX_GIORNI_TURNO} giorni`;
  return null;
}

/**
 * Първата смяна, с която новата се застъпва, или `null`.
 *
 * Интервалите са ПОЛУОТВОРЕНИ `[inizio, fine)`: смяна до 08:00 и смяна от
 * 08:00 се допират, не се застъпват — иначе предаването на дежурството би било
 * невъзможно да се запише.
 */
export function turnoSovrapposto<T extends Intervallo & { id: string }>(
  nuovo: Intervallo & { id?: string },
  esistenti: readonly T[],
): T | null {
  for (const e of esistenti) {
    if (nuovo.id && e.id === nuovo.id) continue;
    if (
      nuovo.inizio.getTime() < e.fine.getTime() &&
      e.inizio.getTime() < nuovo.fine.getTime()
    )
      return e;
  }
  return null;
}

/** Дежурният в момента `t` — смяната, която покрива `t`. */
export function reperibileAl(turni: readonly Turno[], t: Date): string | null {
  const x = t.getTime();
  const turno = turni.find(
    (u) => u.inizio.getTime() <= x && x < u.fine.getTime(),
  );
  return turno?.dipendenteId ?? null;
}

// ── Работно време (т. 4) ────────────────────────────────────────────────────

const ORA_INIZIO = 8;
const ORA_FINE = 18;

/**
 * Пон–пет 08:00–17:59 по часа на Рим. Празниците НЕ се смятат: Великден се
 * мести всяка година, а местните празници (покровителят на града) са различни
 * — интерфейсът го казва, вместо да го крие.
 */
export function inOrarioLavoro(t: Date): boolean {
  const parti = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(t);
  const giorno = parti.find((p) => p.type === "weekday")?.value;
  const ora = Number(parti.find((p) => p.type === "hour")?.value);
  if (giorno === "Sat" || giorno === "Sun") return false;
  return ora >= ORA_INIZIO && ora < ORA_FINE;
}

export interface Suggerimento {
  dipendenteId: string;
  motivo: "reperibile" | "assegnato";
}

/**
 * Кого да предложим. Решава операторът — това е подсказка с причина, не
 * възлагане: той знае, че назначеният е болен, а системата — не.
 */
export function suggerisciTecnico(v: {
  tipo: TipoChiamata;
  ora: Date;
  reperibile: string | null;
  assegnati: readonly string[];
}): Suggerimento | null {
  const r = v.reperibile
    ? ({ dipendenteId: v.reperibile, motivo: "reperibile" } as const)
    : null;
  const a = v.assegnati[0]
    ? ({ dipendenteId: v.assegnati[0], motivo: "assegnato" } as const)
    : null;
  const primaReperibile =
    v.tipo === "PERSONA_BLOCCATA" || !inOrarioLavoro(v.ora);
  return (primaReperibile ? (r ?? a) : (a ?? r)) ?? null;
}

// ── Публичният сигнал ───────────────────────────────────────────────────────

export const LIMITI_SEGNALAZIONE = {
  perIp: 5,
  perImpianto: 10,
  /** Без доверено прокси всички заявки са „една" — тогава вместо по IP. */
  globale: 100,
  finestraMs: 3600_000,
} as const;

/**
 * Броячите, през които минава един сигнал: импиантът винаги; IP-то само ако е
 * надеждно. `ipClient` връща „diretto" без доверено прокси — таван 5 на час
 * върху него би спрял сигналите на цялата инсталация след петия живущ.
 */
export function chiaviLimiteSegnalazione(
  ip: string,
  impiantoId: string | null,
): [chiave: string, limite: number][] {
  // Източникът е ПЪРВИ: броячите се харчат при проверката, и отказан
  // източник иначе изяждаше квотата на асансьора — десет заявки от едно място
  // спираха сигналите за него за час (преглед на Кодаджията, PR #570).
  const k: [string, number][] = [
    ip === "diretto"
      ? ["segn:globale", LIMITI_SEGNALAZIONE.globale]
      : [`segn:ip:${ip}`, LIMITI_SEGNALAZIONE.perIp],
  ];
  if (impiantoId)
    k.push([`segn:imp:${impiantoId}`, LIMITI_SEGNALAZIONE.perImpianto]);
  return k;
}

export type StatoPubblico =
  | "RICEVUTA"
  | "ORGANIZZATO"
  | "RISOLTA"
  | "CHIUSA_SENZA_INTERVENTO";

export const ETICHETTA_STATO_PUBBLICO: Record<StatoPubblico, string> = {
  RICEVUTA: "Segnalazione ricevuta",
  ORGANIZZATO: "Intervento organizzato",
  RISOLTA: "Risolta",
  CHIUSA_SENZA_INTERVENTO: "Chiusa senza intervento",
};

/** Ордин в тези състояния = работата е свършена. */
const ORDINE_CONCLUSO: ReadonlySet<string> = new Set(["COMPLETATO", "CHIUSO"]);

/**
 * Какво вижда живущият. Вътрешното състояние не излиза: „ANNULLATA" може да
 * значи „дубликат" или „шега", а и двете за него са „затворено".
 *
 * Етапът се чете от ОРДИНА, не само от повикването: „Risolta" значи свършена
 * работа, а затворено на ръка повикване не е доказателство за нея (преглед
 * на Кодаджията, PR #570).
 */
export function statoPubblico(
  stato: StatoChiamata,
  statoOrdine: string | null = null,
): StatoPubblico {
  if (stato === "NUOVA") return "RICEVUTA";
  if (stato === "ANNULLATA" || statoOrdine === "ANNULLATO")
    return "CHIUSA_SENZA_INTERVENTO";
  if (statoOrdine && ORDINE_CONCLUSO.has(statoOrdine)) return "RISOLTA";
  // Ордин в работа — дори повикването да е затворено на телефона.
  if (statoOrdine || stato === "IN_GESTIONE") return "ORGANIZZATO";
  return "CHIUSA_SENZA_INTERVENTO";
}

/**
 * Над квотата на асансьора: към кой отворен сигнал (подредени от най-новия)
 * се присъединява новият. Само към такъв със СЪЩАТА ИЛИ ПО-ВИСОКА спешност —
 * иначе „persona bloccata" потъваше в отворен „rumore in cabina", без запис и
 * без известие (преглед на Кодаджията, PR #570). `null` = новият е по-спешен
 * от всички отворени: записва се въпреки квотата. Таванът остава: след него
 * има отворен сигнал от това ниво и следващите отиват при него.
 */
export function segnalazioneDaUnire<T extends { tipo: TipoChiamata }>(
  tipo: TipoChiamata,
  aperte: readonly T[],
): T | null {
  const r = RANGO[prioritaPerTipo(tipo)];
  return aperte.find((a) => RANGO[prioritaPerTipo(a.tipo)] >= r) ?? null;
}

/**
 * 128 бита случайност, base64url. НЕ UUID-ът на записа: той се вижда във
 * вътрешните адреси и не бива да е ключът към публична страница.
 */
export function generaCodicePubblico(): string {
  return randomBytes(16).toString("base64url");
}

// ── Затваряне и срок (т. 6, лични данни) ───────────────────────────────────

/**
 * Ордин в тези състояния затваря повикването, от което е роден. Анулираният —
 * също: от IN_GESTIONE иначе няма друг път и сигналът виси „организиран"
 * завинаги. Какво вижда живущият решава `statoPubblico` по ордина.
 */
export function chiamataDaChiudere(statoOrdine: string): boolean {
  return ORDINE_CONCLUSO.has(statoOrdine) || statoOrdine === "ANNULLATO";
}

export const MESI_CONSERVAZIONE_CHIAMANTE = 12;

/** Затворените преди този момент губят името и телефона на подаващия. */
export function limiteDatiChiamante(ora: Date): Date {
  const limite = new Date(ora);
  limite.setUTCMonth(limite.getUTCMonth() - MESI_CONSERVAZIONE_CHIAMANTE);
  return limite;
}

/** Име и телефон на подаващия падат 12 месеца след затварянето. */
export function datiChiamanteDaCancellare(
  chiusaAt: Date | null,
  ora: Date,
): boolean {
  if (!chiusaAt) return false;
  return chiusaAt.getTime() < limiteDatiChiamante(ora).getTime();
}
