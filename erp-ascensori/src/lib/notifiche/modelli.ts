// Какво пише в известието и на кого се праща — ЧИСТО, без база и без мрежа.
//
// Тук е и правилото за минимизацията, защото то е свойство на ТЕКСТА, не на
// транспорта. Известието напуска сървъра, минава през чуждо реле и остава в
// нечия кутия завинаги. Затова в него влизат само:
//
//   • матриколата на уредбата (тя е върху табелката, публична е на място);
//   • видът на срока и датата му;
//   • номерът на документа, ако става дума за документ;
//   • връзка към записа в гестионала — истинските данни се четат СЛЕД вход.
//
// НЕ влизат: имена на живи хора, адреси на кондомини, суми, телефони.
// Основанието е чл. 5(1)(в) ОРЗД, а практическата проверка е проста — известие,
// препратено по грешка, не бива да казва нищо на този, който го получи.

// Праговете (90/60/30) НЕ се обявяват тук: те живеят веднъж, в
// `scadenze-logic.ts` (`sogliePendenti`). Второ копие изглежда безобидно точно
// докато някой не смени едното — и известието тръгне на праг, на който
// автоматизмът не вдига флаг.

export type TipoNotifica =
  | "SCADENZA_IMPIANTO"
  | "SCADENZA_AUTOMEZZO"
  | "FATTURA_SCADUTA"
  | "PREVENTIVO_SCADUTO"
  | "CHIAMATA_NUOVA"
  | "CHIAMATA_ASSEGNATA"
  | "PRESCRIZIONI"
  | "PREVENTIVO_DECISO";

export interface Modello {
  tipo: TipoNotifica;
  /** Идемпотентният ключ. Едно събитие = един ключ, завинаги. */
  chiave: string;
  oggetto: string;
  corpo: string;
}

function dataIt(d: Date): string {
  return d.toLocaleDateString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function piede(url: string, percorso: string): string {
  // Безлично, не с „ти": писмото отива при администратор на кооперация или в
  // офиса на фирмата — регистърът на търговско писмо, не на приложение.
  return `\n\nScheda nel gestionale: ${url}${percorso}\n\n—\nMessaggio generato automaticamente dal gestionale ERP Ascensori. Si prega di non rispondere.`;
}

/**
 * Срок по закон на уредба (чл. 13 D.P.R. 162/1999 и подобни).
 *
 * Обектът на писмото носи ДНИТЕ, защото това е, което се чете в списъка с
 * непрочетена поща: „fra 30 giorni" се различава от „fra 90" с един поглед.
 */
export function modelloScadenzaImpianto(v: {
  scadenzaId: string;
  matricola: string;
  tipo: string;
  scadenza: Date;
  soglia: number;
  impiantoId: string;
  appUrl: string;
}): Modello {
  return {
    tipo: "SCADENZA_IMPIANTO",
    chiave: `scadenza-impianto:${v.scadenzaId}:${v.soglia}`,
    oggetto: `Scadenza fra ${v.soglia} giorni — impianto ${v.matricola}`,
    corpo:
      `Impianto ${v.matricola}\n` +
      `Adempimento: ${v.tipo}\n` +
      `Scadenza: ${dataIt(v.scadenza)} (fra ${v.soglia} giorni)\n\n` +
      "Se l'adempimento è già stato eseguito, registrarlo nel gestionale: " +
      "l'avviso si ripete alle soglie successive finché la scadenza risulta aperta." +
      piede(v.appUrl, `/impianti/${v.impiantoId}`),
  };
}

/**
 * Предписанията на органа: последните 15 дни или изтекъл срок
 * (docs/spec/prescrizioni.md, т. 8). Без текста на предписанията и без адреса —
 * препратено по грешка, писмото не казва какво не е наред в чия сграда.
 * Ключът носи СРОКА: нов срок е ново събитие.
 */
export function modelloPrescrizioni(v: {
  verificaId: string;
  matricola: string;
  scadenza: Date;
  soglia: "15" | "scadute";
  impiantoId: string;
  appUrl: string;
}): Modello {
  const scadute = v.soglia === "scadute";
  return {
    tipo: "PRESCRIZIONI",
    chiave: `prescrizioni:${v.verificaId}:${v.scadenza.toISOString().slice(0, 10)}:${v.soglia}`,
    oggetto: `Prescrizioni ${scadute ? "scadute" : "in scadenza"} — impianto ${v.matricola}`,
    corpo:
      `Impianto ${v.matricola}\n` +
      `Termine per le prescrizioni dell'organismo: ${dataIt(v.scadenza)}\n\n` +
      (scadute
        ? "Il termine è superato e le prescrizioni risultano ancora aperte. "
        : "Mancano 15 giorni o meno al termine e le prescrizioni risultano ancora aperte. ") +
      "Se sono già state eseguite, registrarlo nel gestionale." +
      piede(v.appUrl, "/prescrizioni"),
  };
}

/**
 * Срок на превозно средство: застраховка, преглед, обслужване.
 *
 * КЛЮЧЪТ НОСИ ДАТАТА, не състоянието. С „…:rosso" вторият път, когато същият
 * автомобил влезе в червено — след като документите са били подновени и после
 * пак са изтекли — уникалният индекс би сметнал известието за дубликат и то
 * НЯМАШЕ ДА ТРЪГНЕ. Подновяването сменя датата, значи сменя и ключа.
 *
 * Писмото казва КОЙ срок изтича. Първата версия пишеше „Stato del mezzo:
 * rosso" — вътрешен код, — без да казва дали е застраховката (без която колата
 * не бива да излиза) или обслужването.
 */
export function modelloScadenzaAutomezzo(v: {
  automezzoId: string;
  targa: string;
  /** Италианският етикет на най-близкия срок: „Assicurazione", „Revisione"… */
  voce: string;
  scadenza: Date;
  appUrl: string;
}): Modello {
  return {
    tipo: "SCADENZA_AUTOMEZZO",
    chiave: `scadenza-automezzo:${v.automezzoId}:${v.scadenza.toISOString().slice(0, 10)}`,
    oggetto: `Automezzo ${v.targa} — ${v.voce.toLowerCase()} in scadenza il ${dataIt(v.scadenza)}`,
    corpo:
      `Automezzo ${v.targa}\n` +
      `Scadenza più vicina: ${v.voce}, ${dataIt(v.scadenza)}\n\n` +
      "Con revisione o assicurazione scadute il mezzo non deve circolare." +
      piede(v.appUrl, `/automezzi`),
  };
}

/**
 * Просрочена фактура.
 *
 * БЕЗ СУМАТА. Тя не е нужна, за да се разбере, че трябва да се погледне, и е
 * точно данните, които не искаме в чужда пощенска кутия.
 */
export function modelloFatturaScaduta(v: {
  fatturaId: string;
  numero: string;
  scadenza: Date;
  appUrl: string;
}): Modello {
  return {
    tipo: "FATTURA_SCADUTA",
    chiave: `fattura-scaduta:${v.fatturaId}`,
    oggetto: `Fattura ${v.numero} scaduta`,
    corpo:
      `Fattura ${v.numero}\n` +
      `Termine di pagamento: ${dataIt(v.scadenza)} — superato\n\n` +
      "Valutare l'invio di un sollecito. Gli interessi di mora decorrono " +
      "dal giorno successivo alla scadenza (D.Lgs. 231/2002)." +
      piede(v.appUrl, `/fatture/${v.fatturaId}`),
  };
}

/** Изтекла оферта — търговско, не нормативно, но се губи по същия начин. */
/**
 * Решение онлайн по оферта (docs/spec/approvazione-preventivo.md): номер и
 * решение. Без името на решилия и без суми — те са в продукта, зад вход.
 */
export function modelloPreventivoDeciso(v: {
  preventivoId: string;
  numero: string;
  decisione: "APPROVATO" | "RIFIUTATO";
  appUrl: string;
}): Modello {
  const esito = v.decisione === "APPROVATO" ? "approvato" : "rifiutato";
  return {
    tipo: "PREVENTIVO_DECISO",
    chiave: `preventivo-deciso:${v.preventivoId}`,
    oggetto: `Preventivo ${v.numero} ${esito} online`,
    corpo:
      `Preventivo ${v.numero}\n` +
      `Il committente lo ha ${esito} tramite il link di approvazione.\n\n` +
      "Chi ha deciso, quando e l'impronta del documento sono nella scheda del preventivo." +
      piede(v.appUrl, `/preventivi/${v.preventivoId}`),
  };
}

export function modelloPreventivoScaduto(v: {
  preventivoId: string;
  numero: string;
  appUrl: string;
}): Modello {
  return {
    tipo: "PREVENTIVO_SCADUTO",
    chiave: `preventivo-scaduto:${v.preventivoId}`,
    oggetto: `Preventivo ${v.numero} scaduto`,
    corpo:
      `Preventivo ${v.numero}\n` +
      "Il termine di validità è trascorso senza accettazione.\n\n" +
      "Se la trattativa è ancora aperta, emettere un nuovo preventivo." +
      piede(v.appUrl, `/preventivi/${v.preventivoId}`),
  };
}

/**
 * Нов сигнал от QR в кабината — до офиса.
 *
 * БЕЗ телефона и името на подаващия (чл. 5(1)(в) ОРЗД): писмото се препраща,
 * стои в споделени кутии, а за действие стига връзката към записа.
 */
export function modelloChiamataNuova(v: {
  chiamataId: string;
  numero: string;
  matricola: string;
  tipo: string;
  appUrl: string;
}): Modello {
  return {
    tipo: "CHIAMATA_NUOVA",
    chiave: `chiamata-nuova:${v.chiamataId}`,
    oggetto: `Nuova segnalazione ${v.numero} — impianto ${v.matricola}`,
    corpo:
      `Segnalazione ${v.numero} dal QR in cabina\n` +
      `Impianto ${v.matricola}\n` +
      `Tipo: ${v.tipo}\n\n` +
      "Valutare la segnalazione e, se serve, creare l'ordine di lavoro." +
      piede(v.appUrl, "/chiamate"),
  };
}

/** Ордин от повикване — до техника, на когото е възложен. */
export function modelloChiamataAssegnata(v: {
  ordineId: string;
  numeroOrdine: string;
  matricola: string | null;
  tipo: string;
  appUrl: string;
}): Modello {
  return {
    tipo: "CHIAMATA_ASSEGNATA",
    chiave: `chiamata-assegnata:${v.ordineId}`,
    oggetto: `Intervento ${v.numeroOrdine}${v.matricola ? ` — impianto ${v.matricola}` : ""}`,
    corpo:
      `Ordine di lavoro ${v.numeroOrdine}\n` +
      (v.matricola ? `Impianto ${v.matricola}\n` : "") +
      `Chiamata: ${v.tipo}\n\n` +
      "Aprire l'ordine per i dettagli e registrare l'arrivo sul posto." +
      piede(v.appUrl, `/ordini/${v.ordineId}`),
  };
}

/**
 * Разбира списъка с получатели.
 *
 * Празният вход НЕ е грешка — той значи „никой не е посочен", тоест функцията е
 * изключена за тази фирма. Дублираните адреси се махат: две еднакви известия в
 * една кутия учат човека да ги трие, без да ги чете.
 */
export function destinatari(v: string | null | undefined): string[] {
  return [
    ...new Set(
      String(v ?? "")
        .split(/[,;]/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/** Колко пъти опитваме, преди да обявим известието за неизпратено. */
export const MAX_TENTATIVI = 5;

/**
 * След колко време е следващият опит.
 *
 * Експоненциално, с таван от шест часа: пощенските релета отказват временно при
 * пик (греylisting е точно това) и връщането след минута не помага на никого.
 */
export function prossimoTentativo(tentativi: number, ora: Date): Date {
  const minuti = Math.min(360, 5 * Math.pow(3, Math.max(0, tentativi - 1)));
  return new Date(ora.getTime() + minuti * 60_000);
}
