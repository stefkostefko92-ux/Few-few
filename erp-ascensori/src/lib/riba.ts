// Ri.Ba. — файлът за банката (docs/spec/riba.md) — ЧИСТО.
//
// Формат CBI-RIB-001 v6.02: записи по 120 знака, завършени с CRLF. Позициите
// са по публичния анекс на ING („InsideBusiness Payments — RIBA addendum“
// v1.0, 09.2016), който описва същия стандарт поле по поле. Първата дистинта
// се проверява с банката — отговорът ѝ е по-силен от тези тестове.

export const LUNGHEZZA_RECORD = 120;

/**
 * Ефекти в една дистинта — лимитът на действието. Автоматичният избор на
 * екрана е съобразен с него (`propostaDistinta`), иначе основният сценарий
 * — всички годни — пада с 400 точно при голям портфейл.
 */
export const MASSIMO_EFFETTI_DISTINTA = 500;

/** Предложението на екрана: годните по реда на списъка, до лимита. */
export function propostaDistinta(
  righe: readonly { id: string; problemi: readonly string[] }[],
): { ids: string[]; oltre: number } {
  const pronte = righe.filter((r) => !r.problemi.length).map((r) => r.id);
  return {
    ids: pronte.slice(0, MASSIMO_EFFETTI_DISTINTA),
    oltre: Math.max(0, pronte.length - MASSIMO_EFFETTI_DISTINTA),
  };
}

/** Т. 1: главни, без диакритика, само знаците на стандарта; останалото → интервал. */
export function testoCbi(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 /\-:().,'+]/g, " ");
}

/** Буквено-цифрово поле: вляво, допълнено с интервали, отрязано. */
export function campoAn(v: string | null | undefined, lunghezza: number) {
  return testoCbi(v ?? "")
    .slice(0, lunghezza)
    .padEnd(lunghezza, " ");
}

/** Цифрово поле: вдясно, с водещи нули. Твърде дълго е грешка, не отрязване. */
export function campoN(v: number | string, lunghezza: number): string {
  const s = String(v);
  if (!/^\d+$/.test(s)) throw new Error(`Campo numerico non valido: ${s}`);
  if (s.length > lunghezza)
    throw new Error(`Campo numerico troppo lungo: ${s} (max ${lunghezza})`);
  return s.padStart(lunghezza, "0");
}

/** `ддммгг` по календара на Рим. */
export function dataCbi(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}${p.month}${p.year}`;
}

/** Т. 5: италиански IBAN (27), mod-97 → ABI, CAB, сметка. */
export function bancaDaIban(
  iban: string,
): { abi: string; cab: string; conto: string } | null {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^IT\d{2}[A-Z]\d{10}[A-Z0-9]{12}$/.test(s)) return null;
  const riordinato = s.slice(4) + s.slice(0, 4);
  let resto = 0;
  for (const c of riordinato) {
    const n = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (const d of n) resto = (resto * 10 + Number(d)) % 97;
  }
  if (resto !== 1) return null;
  return { abi: s.slice(5, 10), cab: s.slice(10, 15), conto: s.slice(15) };
}

export interface CreditoreRiba {
  codiceSia: string | null;
  iban: string | null;
  ragioneSociale: string;
  indirizzo: string | null;
  cap: string | null;
  citta: string | null;
  provincia: string | null;
  /** P. IVA или данъчен номер — полето F50 е едно. */
  codiceFiscale: string | null;
}

export interface DebitoreRiba {
  denominazione: string;
  codiceFiscale: string | null;
  indirizzo: string | null;
  cap: string | null;
  citta: string | null;
  provincia: string | null;
  abi: string | null;
  cab: string | null;
}

export interface EffettoRibaInput {
  /** Номер по ред в дистинтата: 1…N, без пропуски. */
  progressivo: number;
  /** Номерът на разписката, даден от кредитора (до 10 цифри). */
  numeroRicevuta: number;
  scadenza: Date;
  importoCents: number;
  debitore: DebitoreRiba;
  /** Основанието — номер и дата на фактурата; до 80 знака на два реда. */
  riferimento: string;
}

const RE_ABI_CAB = /^\d{5}$/;
const RE_SIA = /^[A-Z0-9]{5}$/;

/** Номерът на разписката — цифрите от номера на фактурата („FT-2026-0123“ → 20260123). */
export function numeroRicevuta(numeroFattura: string): number | null {
  const cifre = numeroFattura.replace(/\D/g, "");
  if (!cifre || cifre.length > 10) return null;
  return Number(cifre);
}

/** Т. 6: какво липсва на ефекта, по име (италиански — показва се на офиса). */
export function erroriEffetto(e: EffettoRibaInput, oggi: Date): string[] {
  const d = e.debitore;
  const errori: string[] = [];
  if (!(e.importoCents > 0)) errori.push("Importo da incassare nullo");
  if (dataCbiOrdinabile(e.scadenza) < dataCbiOrdinabile(oggi))
    errori.push("Scadenza già passata");
  if (!d.denominazione.trim()) errori.push("Nome del debitore mancante");
  if (!d.codiceFiscale?.trim())
    errori.push("Codice fiscale del debitore mancante");
  if (!d.indirizzo?.trim() || !/^\d{5}$/.test(d.cap ?? "") || !d.citta?.trim())
    errori.push("Indirizzo del debitore incompleto");
  if (!RE_ABI_CAB.test(d.abi ?? "") || !RE_ABI_CAB.test(d.cab ?? ""))
    errori.push("ABI e CAB della banca d'appoggio mancanti o non validi");
  return errori;
}

/** Кредиторът: код SIA, IBAN, данъчен номер. */
export function erroriCreditore(c: CreditoreRiba): string[] {
  const errori: string[] = [];
  if (!RE_SIA.test((c.codiceSia ?? "").toUpperCase()))
    errori.push("Codice SIA dell'azienda mancante o non valido (5 caratteri)");
  if (!c.iban || !bancaDaIban(c.iban))
    errori.push("IBAN dell'azienda mancante o non valido");
  if (!c.codiceFiscale?.trim())
    errori.push("Codice fiscale o partita IVA dell'azienda mancante");
  return errori;
}

/** ггггммдд — за сравнение на дати по календара на Рим. */
function dataCbiOrdinabile(d: Date): string {
  const s = dataCbi(d);
  return `20${s.slice(4, 6)}${s.slice(2, 4)}${s.slice(0, 2)}`;
}

function record(parti: string[]): string {
  const r = parti.join("");
  if (r.length !== LUNGHEZZA_RECORD)
    throw new Error(`Record di ${r.length} caratteri invece di 120: ${r}`);
  return r;
}

const SP = (n: number) => " ".repeat(n);

/**
 * Т. 4: `IB` + седем записа на ефект + `EF`, всеки с CRLF. Хвърля при невалиден
 * вход — готовността се проверява ПРЕДИ (`erroriEffetto`, `erroriCreditore`).
 */
export function generaFileRiba(p: {
  creditore: CreditoreRiba;
  nomeSupporto: string;
  dataCreazione: Date;
  effetti: readonly EffettoRibaInput[];
}): string {
  if (!p.effetti.length) throw new Error("Distinta vuota");
  p.effetti.forEach((e, i) => {
    if (e.progressivo !== i + 1)
      throw new Error(`Numero progressivo ${e.progressivo} al posto ${i + 1}`);
  });
  const c = p.creditore;
  const banca = c.iban ? bancaDaIban(c.iban) : null;
  if (!banca || erroriCreditore(c).length)
    throw new Error("Dati del creditore incompleti");
  const sia = campoAn(c.codiceSia, 5);
  const data = dataCbi(p.dataCreazione);
  const supporto = campoAn(p.nomeSupporto, 20);

  const righe: string[] = [];
  righe.push(
    record([
      " ",
      "IB",
      sia,
      campoN(banca.abi, 5),
      data,
      supporto,
      SP(6), // 40–45 свободен текст
      SP(59), // 46–104
      SP(1), // 105 вид поток
      SP(1), // 106 квалификатор
      campoN(0, 5), // 107–111
      SP(2),
      "E",
      SP(1),
      campoN(0, 5),
    ]),
  );

  let totale = 0;
  for (const e of p.effetti) {
    const n = campoN(e.progressivo, 7);
    const d = e.debitore;
    totale += e.importoCents;
    righe.push(
      record([
        " ",
        "14",
        n,
        SP(12),
        dataCbi(e.scadenza),
        "30000",
        campoN(e.importoCents, 13),
        "-",
        campoN(banca.abi, 5),
        campoN(banca.cab, 5),
        campoAn(banca.conto, 12),
        campoN(d.abi ?? "", 5),
        campoN(d.cab ?? "", 5),
        SP(12), // 80–91
        sia, // 92–96
        "4", // 97 вид код
        SP(16), // 98–113 код на клиента
        SP(1), // 114
        SP(5), // 115–119
        "E",
      ]),
      record([
        " ",
        "20",
        n,
        campoAn(c.ragioneSociale, 24),
        campoAn(c.indirizzo, 24),
        campoAn(`${c.cap ?? ""} ${c.citta ?? ""}`.trim(), 24),
        campoAn(c.provincia, 24),
        SP(14),
      ]),
      record([
        " ",
        "30",
        n,
        // Двете полета по 30 са съседни: режат се по НОРМАЛИЗИРАНИЯ текст
        // („ß“ → „SS“, NFD губи знак), иначе границата губи или повтаря буква.
        campoAn(d.denominazione, 60),
        campoAn(d.codiceFiscale, 16),
        SP(34),
      ]),
      record([
        " ",
        "40",
        n,
        campoAn(d.indirizzo, 30),
        campoN(d.cap ?? "", 5),
        campoAn(`${d.citta ?? ""} ${d.provincia ?? ""}`.trim(), 25),
        SP(50),
      ]),
      record([
        " ",
        "50",
        n,
        campoAn(e.riferimento, 80), // 40 + 40, както записа 30
        SP(10),
        campoAn(c.codiceFiscale, 16),
        SP(4),
      ]),
      record([
        " ",
        "51",
        n,
        campoN(e.numeroRicevuta, 10),
        campoAn(c.ragioneSociale, 20),
        campoAn(c.provincia, 15),
        SP(65),
      ]),
      record([" ", "70", n, SP(110)]),
    );
  }

  righe.push(
    record([
      " ",
      "EF",
      sia,
      campoN(banca.abi, 5),
      data,
      supporto,
      SP(6),
      campoN(p.effetti.length, 7),
      campoN(totale, 15),
      campoN(0, 15),
      campoN(p.effetti.length * 7 + 2, 7),
      SP(24),
      "E",
      SP(6),
    ]),
  );
  return righe.map((r) => r + "\r\n").join("");
}
