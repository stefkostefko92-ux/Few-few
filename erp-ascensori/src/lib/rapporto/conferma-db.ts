// Потвърждението на рапорта — частта с базата (docs/spec/rapporto-intervento.md, т. 2, 5, 6, 8).

import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { leggiFirmaPng } from "@/lib/rapporto/firma-pixel";
import {
  chiaviDaEnv,
  motivoFirmaDisattivata,
  type MotivoDisattivata,
} from "@/lib/rapporto/conferma";
import {
  ETICHETTA,
  ETICHETTA_STORICO,
  contenutoDaRiga,
  improntaContenuto,
  type Istantanea,
  type RigaRapporto,
} from "@/lib/rapporto/impronta";
import {
  verificaSigillo,
  type DatiSigillo,
  type StatoSigillo,
} from "@/lib/rapporto/sigillo";

/** Връзките, от които се рисува рапортът и се прави снимката — едни и същи за преглед, потвърждение и PDF. */
export const includeRapporto = {
  impianto: { select: { matricola: true, indirizzo: true, comune: true } },
  tecnico: { select: { nome: true, cognome: true } },
  ordineLavoro: { select: { numero: true, oggetto: true } },
  materialiUsati: {
    select: {
      quantita: true,
      articolo: { select: { codice: true, nome: true } },
    },
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  },
};

export const chiaviSigillo = () => chiaviDaEnv(process.env);

const TTL_KID_MS = 10_000;
let kidCache: { valori: string[]; scadenza: number } | null = null;

/**
 * Ключовете, с които има печати — РАЗЛИЧНИТЕ стойности, изчислени в базата (не всички редове в паметта), с кратък
 * кеш: `/api/readyz` и прегледът ги питат често, а нов ключ се появява само с нов печат на същия сървър.
 */
export async function kidPresenti(): Promise<string[]> {
  const ora = Date.now();
  if (kidCache && kidCache.scadenza > ora) return kidCache.valori;
  const righe = await prisma.$queryRaw<{ kid: string }[]>`
    SELECT DISTINCT "sigilloKid" AS kid FROM rapportini WHERE "sigilloKid" IS NOT NULL`;
  const valori = righe.map((r) => r.kid);
  kidCache = { valori, scadenza: ora + TTL_KID_MS };
  return valori;
}

/** След нов печат кешът е стар: новият ключ трябва да се вижда веднага. */
export function dimenticaKid(): void {
  kidCache = null;
}

/**
 * Защо подписването е изключено сега (`null` — не е). Гледа ВСИЧКИ печати на инсталацията, не само на фирмата:
 * ключът е един за сървъра.
 */
export async function firmaDisattivata(): Promise<MotivoDisattivata | null> {
  return motivoFirmaDisattivata(chiaviSigillo(), await kidPresenti());
}

/**
 * Хешът на записания образ на подпис: нарисуваното (`firma-pixel.ts`), ако е PNG от платното; иначе — SHA-256 на
 * самия низ (старите подписи отпреди проверката на пикселите). Така печатът покрива и образа, който PDF-ът рисува.
 */
export function hashImmagineFirma(dataUrl: string | null): string | null {
  if (!dataUrl) return null;
  const p = leggiFirmaPng(
    Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
  );
  return p.ok
    ? p.hash
    : createHash("sha256")
        .update(`erp/firma/grezza/v1\n${dataUrl}`)
        .digest("hex");
}

/** Редът, както е в базата — съдържанието и печатът. */
export type RigaSigillata = RigaRapporto & {
  numero: string;
  firmaCliente: string | null;
  firmaTecnico: string | null;
  istantanea: unknown;
  etichettaSigillo: string | null;
  impronta: string | null;
  sigillo: string | null;
  sigilloKid: string | null;
  firmaTecnicoHash: string | null;
  firmaClienteHash: string | null;
  firmaTecnicoNome: string | null;
  firmatarioNome: string | null;
  confermatoAt: Date | null;
  confermatoDa: string | null;
  firmatoAt: Date | null;
};

/** Данните, които печатът покрива — едни и същи при полагането и при проверката. */
export function datiSigilloDi(
  r: Pick<
    RigaSigillata,
    | "numero"
    | "firmaTecnicoHash"
    | "firmaClienteHash"
    | "firmaTecnicoNome"
    | "firmatarioNome"
    | "confermatoDa"
  >,
  impronta: string,
  confermatoAt: Date,
  firmatoAt: Date,
): DatiSigillo {
  return {
    impronta,
    hashTecnico: r.firmaTecnicoHash ?? "",
    hashCliente: r.firmaClienteHash ?? "",
    nomeTecnico: r.firmaTecnicoNome ?? "",
    nomeCliente: r.firmatarioNome ?? "",
    numero: r.numero,
    confermatoAt: confermatoAt.toISOString(),
    confermatoDa: r.confermatoDa ?? "",
    firmatoAt: firmatoAt.toISOString(),
  };
}

/**
 * Състоянието на печата за показване и PDF (т. 8). `null` — рапортът не е подписан. Отпечатъкът се смята НАНОВО от
 * записаното съдържание и снимката: ред, сменен в базата, не съвпада с отпечатъка под печата. Подписан без печат
 * (стар, незапечатан) е „non_corrisponde“: печатът е единственото, което казва, че съдържанието е онова отпреди.
 */
export async function statoSigilloDi(
  r: RigaSigillata,
): Promise<StatoSigillo | null> {
  if (!r.firmatoAt && !r.confermatoAt) return null;
  if (
    !r.sigillo ||
    !r.sigilloKid ||
    !r.impronta ||
    !r.confermatoAt ||
    !r.firmatoAt ||
    !r.istantanea ||
    (r.etichettaSigillo !== ETICHETTA &&
      r.etichettaSigillo !== ETICHETTA_STORICO)
  )
    return "non_corrisponde";
  const stato = verificaSigillo(
    {
      ...datiSigilloDi(r, r.impronta, r.confermatoAt, r.firmatoAt),
      sigillo: r.sigillo,
      sigilloKid: r.sigilloKid,
    },
    chiaviSigillo(),
  );
  if (stato !== "valido") return stato;
  // Образите, които екранът и PDF-ът рисуват, трябва да са онези под печата: печатът покрива хешовете им.
  if (
    hashImmagineFirma(r.firmaCliente) !== r.firmaClienteHash ||
    hashImmagineFirma(r.firmaTecnico) !== r.firmaTecnicoHash
  )
    return "non_corrisponde";
  const ricalcolata = await improntaContenuto(
    contenutoDaRiga(r, r.istantanea as Istantanea),
    r.etichettaSigillo,
  );
  return ricalcolata === r.impronta ? "valido" : "non_corrisponde";
}
