// „Importa dati“ (docs/spec/importazione.md) — прегледът и записът. Правилата
// (колони, стойности, ключове) са чисти в `importazione.ts`; файловете се
// четат в `import/csv.ts` и `import/xlsx.ts`. Валидацията на полетата е
// `schemaCreate` на анагрификата — същата като на формата.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import type { CrudConfig } from "@/lib/crud";
import {
  amministratori,
  articoli,
  condomini,
  dipendenti,
  fornitori,
  impianti,
} from "@/lib/entities";
import {
  chiaviNaturali,
  DIMENSIONE_MASSIMA_IMPORT,
  mappaColonne,
  MASSIMO_RIGHE_IMPORT,
  MODELLI_IMPORT,
  rigaDaCelle,
  type EntitaImport,
  type ModelloImport,
  type Riferimento,
} from "@/lib/importazione";
import { leggiCsvNumerato } from "@/lib/import/csv";
import { leggiXlsx } from "@/lib/import/xlsx";

export const CONFIG_IMPORT: Record<EntitaImport, CrudConfig> = {
  amministratori,
  condomini,
  impianti,
  articoli_magazzino: articoli,
  dipendenti,
  fornitori,
};

/** Полетата, от които се смятат ключовете — само те се четат от базата. */
const CAMPI_CHIAVE: Record<EntitaImport, string[]> = {
  amministratori: ["partitaIva", "codiceFiscale", "email"],
  condomini: ["codiceFiscale", "nome", "indirizzo"],
  impianti: ["matricola"],
  articoli_magazzino: ["codice"],
  dipendenti: ["codiceFiscale", "nome", "cognome", "email"],
  fornitori: ["partitaIva", "ragioneSociale"],
};

type Delegato = {
  findMany(a: object): Promise<Record<string, unknown>[]>;
};
const delegato = (cfg: CrudConfig) =>
  (prisma as unknown as Record<string, Delegato>)[cfg.model];

/** Ключовете на записите, които фирмата вече има. */
async function chiaviEsistenti(
  s: Sessione,
  entita: EntitaImport,
): Promise<Set<string>> {
  const righe = await delegato(CONFIG_IMPORT[entita]).findMany({
    where: filtroTenant(s),
    select: Object.fromEntries(CAMPI_CHIAVE[entita].map((c) => [c, true])),
  });
  return new Set(righe.flatMap((r) => chiaviNaturali(entita, r)));
}

const CAMPO_RIFERIMENTO: Record<Riferimento, string> = {
  condominio: "condominioId",
  amministratore: "amministratoreId",
  fornitore: "fornitoreId",
};

/** Прилича на данъчен номер/P. IVA: 11 цифри или 16 знака (физическо лице). */
const pareCodice = (v: string) => /^(\d{11}|[A-Z0-9]{16})$/i.test(v.trim());

/**
 * Връзка по име или номер → id, само във фирмата. Двусмислено име е грешка
 * на реда — случаен избор би вързал импианта към чужд кондоминиум.
 */
async function risolvi(
  s: Sessione,
  tipo: Riferimento,
  v: string,
  cache: Map<string, string | { errore: string }>,
): Promise<string | { errore: string }> {
  const chiave = `${tipo}:${v.trim().toLowerCase()}`;
  const c = cache.get(chiave);
  if (c) return c;
  const eq = (campo: string) => ({
    [campo]: { equals: v.trim(), mode: "insensitive" as const },
  });
  const dove = { ...filtroTenant(s) };
  let trovati: { id: string }[];
  const sel = { select: { id: true }, take: 2 };
  if (tipo === "condominio")
    trovati = await prisma.condominio.findMany({
      where: { ...dove, ...(pareCodice(v) ? eq("codiceFiscale") : eq("nome")) },
      ...sel,
    });
  else if (tipo === "amministratore")
    trovati = await prisma.amministratore.findMany({
      where: {
        ...dove,
        OR: pareCodice(v)
          ? [eq("partitaIva"), eq("codiceFiscale")]
          : [eq("ragioneSociale"), eq("nome")],
      },
      ...sel,
    });
  else
    trovati = await prisma.fornitore.findMany({
      where: {
        ...dove,
        ...(pareCodice(v) ? eq("partitaIva") : eq("ragioneSociale")),
      },
      ...sel,
    });
  const nomi: Record<Riferimento, [string, string]> = {
    condominio: ["Condominio", "Più condomìni"],
    amministratore: ["Amministratore", "Più amministratori"],
    fornitore: ["Fornitore", "Più fornitori"],
  };
  const esito =
    trovati.length === 1
      ? trovati[0].id
      : trovati.length === 0
        ? { errore: `${nomi[tipo][0]} non trovato: ${v}` }
        : {
            errore: `${nomi[tipo][1]} con questo nome (${v}): usare il codice fiscale o la partita IVA`,
          };
  cache.set(chiave, esito);
  return esito;
}

/**
 * Байтовете на файла → редове и номерата им във файла: `.xlsx` по
 * съдържание, иначе CSV (UTF-8 или Windows-1252).
 */
function righeDaFile(
  nome: string,
  b: Buffer,
): { righe: string[][]; numeri: number[] } {
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const x = leggiXlsx(new Uint8Array(b));
    if (!x.ok) throw new ErroreHttp(422, x.motivo);
    return x;
  }
  if (/\.(xls|ods|numbers)$/i.test(nome))
    throw new ErroreHttp(
      422,
      "Formato non supportato: salvare come .xlsx o .csv",
    );
  let testo: string;
  try {
    testo = new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    // „CSV (delimitato dal separatore di elenco)“ от италианския Excel.
    testo = new TextDecoder("windows-1252").decode(b);
  }
  return leggiCsvNumerato(testo);
}

function etichettaCampo(modello: ModelloImport, campo: string): string {
  return modello.colonne.find((c) => c.campo === campo)?.etichetta ?? campo;
}

export type StatoRiga = "pronta" | "errori" | "presente" | "duplicato";

export interface RigaAnteprima {
  n: number;
  stato: StatoRiga;
  dati: Record<string, unknown>;
  extra: Record<string, number>;
  /** Връзките, както са написани във файла (за екрана). */
  riferimenti: Record<string, string>;
  errori: string[];
  motivo?: string;
}

/** Прегледът — нищо не се записва. */
export async function anteprimaImport(
  s: Sessione,
  entita: EntitaImport,
  file: { nome: string; contenuto: string },
) {
  const b = Buffer.from(file.contenuto, "base64");
  if (b.length > DIMENSIONE_MASSIMA_IMPORT)
    throw new ErroreHttp(413, "File troppo grande (massimo 2 MB)");
  const { righe: tabella, numeri } = righeDaFile(file.nome, b);
  if (tabella.length < 2)
    throw new ErroreHttp(422, "Il file non contiene righe di dati");
  if (tabella.length - 1 > MASSIMO_RIGHE_IMPORT)
    throw new ErroreHttp(
      422,
      `Troppe righe: massimo ${MASSIMO_RIGHE_IMPORT} per importazione`,
    );
  const modello = MODELLI_IMPORT[entita];
  const mappa = mappaColonne(tabella[0], modello);
  if (mappa.mancanti.length)
    throw new ErroreHttp(
      422,
      `Colonne obbligatorie mancanti: ${mappa.mancanti.join(", ")}`,
    );

  const cfg = CONFIG_IMPORT[entita];
  const esistenti = await chiaviEsistenti(s, entita);
  const viste = new Map<string, number>();
  const cache = new Map<string, string | { errore: string }>();
  const righe: RigaAnteprima[] = [];
  for (let i = 1; i < tabella.length; i++) {
    // Редът, който човекът вижда във файла, не поредният индекс.
    const n = numeri[i];
    const r = rigaDaCelle(modello, mappa, tabella[i]);
    for (const [tipo, v] of Object.entries(r.riferimenti) as [
      Riferimento,
      string,
    ][]) {
      const id = await risolvi(s, tipo, v, cache);
      if (typeof id === "string") r.dati[CAMPO_RIFERIMENTO[tipo]] = id;
      else r.errori.push(id.errore);
    }
    const p = cfg.schemaCreate.safeParse(r.dati);
    if (!p.success)
      for (const x of p.error.issues)
        r.errori.push(
          `${etichettaCampo(modello, String(x.path[0] ?? ""))}: ${x.message}`,
        );
    const chiavi = chiaviNaturali(entita, r.dati);
    const riga: RigaAnteprima = {
      n,
      stato: "pronta",
      dati: r.dati,
      extra: r.extra,
      riferimenti: r.riferimenti,
      errori: [...new Set(r.errori)],
    };
    const doppia = chiavi.find((k) => viste.has(k));
    if (riga.errori.length) riga.stato = "errori";
    else if (chiavi.some((k) => esistenti.has(k))) {
      riga.stato = "presente";
      riga.motivo = "già presente";
    } else if (doppia) {
      riga.stato = "duplicato";
      riga.motivo = `uguale alla riga ${viste.get(doppia)}`;
    } else for (const k of chiavi) viste.set(k, n);
    righe.push(riga);
  }
  const conta = (st: StatoRiga) => righe.filter((r) => r.stato === st).length;
  return {
    entita,
    colonne: modello.colonne
      .filter((c) => c.campo in mappa.indici)
      .map((c) => ({ campo: c.campo, etichetta: c.etichetta })),
    ignorate: mappa.ignorate,
    righe,
    riepilogo: {
      pronte: conta("pronta"),
      errori: conta("errori"),
      presenti: conta("presente"),
      duplicate: conta("duplicato"),
    },
  };
}

type Creatore = {
  create(a: object): Promise<{ id: string }>;
};

/**
 * Записът: всеки ред наново през схемата, връзките по фирма и ключовете
 * (дубликат в базата или по-горе в пакета → „saltate“, не грешка). Артикул с
 * `giacenzaIniziale` → движение ENTRATA в същата транзакция.
 */
export async function importa(
  s: Sessione,
  entita: EntitaImport,
  righe: readonly Record<string, unknown>[],
) {
  const cfg = CONFIG_IMPORT[entita];
  const esistenti = await chiaviEsistenti(s, entita);
  const viste = new Set<string>();
  let importate = 0;
  const errori: { riga: number; errore: string }[] = [];
  const saltate: { riga: number; motivo: string }[] = [];

  for (let i = 0; i < righe.length; i++) {
    const riga = i + 1;
    const { giacenzaIniziale, ...resto } = righe[i];
    const parsed = cfg.schemaCreate.safeParse(resto);
    if (!parsed.success) {
      errori.push({
        riga,
        errore: parsed.error.issues
          .map((x) => `${x.path.join(".")}: ${x.message}`)
          .join("; "),
      });
      continue;
    }
    const giacenza =
      entita === "articoli_magazzino" && giacenzaIniziale !== undefined
        ? Number(giacenzaIniziale)
        : 0;
    if (!Number.isInteger(giacenza) || giacenza < 0 || giacenza > 1_000_000) {
      errori.push({ riga, errore: "giacenzaIniziale: numero non valido" });
      continue;
    }
    try {
      // Външните ключове на реда — по фирма, както при единичния запис: FK в
      // базата проверява само съществуване.
      await verificaRiferimenti(s, parsed.data);
    } catch (e) {
      // Само отказът е „неправилна връзка“; паднала база не се маскира.
      if (!(e instanceof ErroreHttp)) throw e;
      errori.push({ riga, errore: "riferimento non valido" });
      continue;
    }
    const chiavi = chiaviNaturali(
      entita,
      parsed.data as Record<string, unknown>,
    );
    if (chiavi.some((k) => esistenti.has(k))) {
      saltate.push({ riga, motivo: "già presente" });
      continue;
    }
    if (chiavi.some((k) => viste.has(k))) {
      saltate.push({ riga, motivo: "duplicato nel file" });
      continue;
    }
    try {
      const creato = await prisma.$transaction(async (tx) => {
        // Два едновременни вноса на един файл: ключовете, прочетени преди
        // цикъла, не виждат другия. Под ключалката по фирма и вид — проверка
        // наново в базата, после записът.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`import:${s.tenantId ?? "-"}:${entita}`}, 0))`;
        if (
          await giaInBase(tx, s, entita, parsed.data as Record<string, unknown>)
        )
          return false;
        // Без tenantDiCreazione редовете се раждат с tenantId = null и
        // изчезват от списъците на фирмата, която току-що ги е внесла.
        const creato = await (tx as unknown as Record<string, Creatore>)[
          cfg.model
        ].create({
          data: {
            ...(parsed.data as object),
            ...(cfg.senzaTenant ? {} : tenantDiCreazione(s)),
          },
        });
        if (giacenza > 0) await caricoIniziale(tx, s, creato.id, giacenza);
        return true;
      });
      for (const k of chiavi) viste.add(k);
      if (creato) importate++;
      else saltate.push({ riga, motivo: "già presente" });
    } catch (e) {
      const codice = (e as { code?: string }).code;
      errori.push({
        riga,
        errore:
          codice === "P2002"
            ? "duplicato su campo univoco"
            : "errore di scrittura",
      });
    }
  }

  await scriviAudit({
    azione: "IMPORT",
    entita,
    dettagli: { importate, errori: errori.length, saltate: saltate.length },
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return { importate, errori, saltate };
}

const uguale = (v: unknown) =>
  typeof v === "string" && v.trim()
    ? { equals: v.trim(), mode: "insensitive" as const }
    : undefined;

/**
 * Има ли вече запис със същия естествен ключ — заявка само по полетата на
 * ключа (`chiaviNaturali`), в транзакцията под ключалката на вноса.
 */
async function giaInBase(
  tx: Prisma.TransactionClient,
  s: Sessione,
  entita: EntitaImport,
  d: Record<string, unknown>,
): Promise<boolean> {
  const o: Record<string, unknown>[] = [];
  const per = (campo: string) => {
    const u = uguale(d[campo]);
    if (u) o.push({ [campo]: u });
  };
  const tutti = (...campi: string[]) => {
    if (campi.every((c) => uguale(d[c])))
      o.push({ AND: campi.map((c) => ({ [c]: uguale(d[c]) })) });
  };
  switch (entita) {
    case "amministratori":
      per("partitaIva");
      per("codiceFiscale");
      per("email");
      break;
    case "condomini":
      per("codiceFiscale");
      tutti("nome", "indirizzo");
      break;
    case "impianti":
      per("matricola");
      break;
    case "articoli_magazzino":
      per("codice");
      break;
    case "dipendenti":
      per("codiceFiscale");
      // Като `chiaviNaturali`: име + фамилия + имейл (липсващ — без имейл).
      if (uguale(d.email)) tutti("nome", "cognome", "email");
      else if (uguale(d.nome) && uguale(d.cognome))
        o.push({
          AND: [
            { nome: uguale(d.nome) },
            { cognome: uguale(d.cognome) },
            { email: null },
          ],
        });
      break;
    case "fornitori":
      per("partitaIva");
      per("ragioneSociale");
      break;
  }
  if (!o.length) return false;
  const n = await (
    tx as unknown as Record<string, { count(a: object): Promise<number> }>
  )[CONFIG_IMPORT[entita].model].count({
    where: { ...filtroTenant(s), OR: o },
  });
  return n > 0;
}

/** Наличността и при миграция — само през движение. */
async function caricoIniziale(
  tx: Prisma.TransactionClient,
  s: Sessione,
  articoloId: string,
  quantita: number,
) {
  await tx.articoloMagazzino.update({
    where: { id: articoloId },
    data: { quantita: { increment: quantita } },
  });
  await tx.movimentoMagazzino.create({
    data: {
      articoloId,
      tipo: "ENTRATA",
      quantita,
      nota: "Giacenza iniziale da importazione",
      ...tenantDiCreazione(s),
    },
  });
}
