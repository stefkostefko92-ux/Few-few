// Одобрение на офертата онлайн (docs/spec/approvazione-preventivo.md) —
// чистите правила: ключът, срокът, кога връзката важи, отпечатъкът на
// документа и валидацията на решението.

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { toCents } from "@/lib/totals";

/** 128 бита, base64url — за адрес, без знаци за екраниране. */
export const RE_CHIAVE = /^[A-Za-z0-9_-]{22}$/;

export function generaChiaveApprovazione(): string {
  return randomBytes(16).toString("base64url");
}

/** В базата отива само отпечатъкът: изтекла база не дава работещи връзки. */
export function hashChiave(chiave: string): string {
  return createHash("sha256").update(chiave).digest("hex");
}

/** Т. 2: денят на връзката + валидността на офертата. */
export function scadenzaLink(creataAt: Date, validitaGiorni: number): Date {
  return new Date(creataAt.getTime() + validitaGiorni * 86_400_000);
}

/** Т. 3: само изпратена оферта, само преди срока. */
export function linkValido(
  stato: string,
  scadeAt: Date | null,
  ora: Date,
): boolean {
  return (
    stato === "INVIATO" && scadeAt !== null && scadeAt.getTime() > ora.getTime()
  );
}

type Numero = string | number | { toString(): string };

export interface ContenutoPreventivo {
  numero: string;
  oggetto: string;
  totaleNetto: Numero;
  totaleIva: Numero;
  totaleLordo: Numero;
  voci: readonly {
    descrizione: string;
    quantita: Numero;
    prezzoUnitario: Numero;
    aliquotaIva: Numero;
    totale: Numero;
  }[];
}

/**
 * Т. 4: какво точно е прието. Каноничен JSON (фиксиран ред на полетата),
 * сумите в ЦЕЛИ центове — „1000" и „1000.00" са едно и също, а промяна от
 * един цент сменя отпечатъка.
 */
export function improntaPreventivo(p: ContenutoPreventivo): string {
  const c = (v: Numero) => toCents(String(v));
  const canonico = JSON.stringify([
    p.numero,
    p.oggetto,
    c(p.totaleNetto),
    c(p.totaleIva),
    c(p.totaleLordo),
    p.voci.map((v) => [
      v.descrizione,
      c(v.quantita),
      c(v.prezzoUnitario),
      c(v.aliquotaIva),
      c(v.totale),
    ]),
  ]);
  return createHash("sha256").update(canonico).digest("hex");
}

const improntaVista = z.string().regex(/^[0-9a-f]{64}$/);

/** Т. 5. Продуктът НЕ тълкува правомощията: отметката е декларация. */
export const decisioneSchema = z.discriminatedUnion("decisione", [
  z.object({
    decisione: z.literal("APPROVATO"),
    /** Отпечатъкът на съдържанието, което страницата е показала. */
    impronta: improntaVista,
    nome: z.string().trim().min(3).max(120),
    autorizzato: z.literal(true),
    dataDelibera: z.coerce.date().nullish(),
    nota: z.string().trim().max(1000).nullish(),
  }),
  z.object({
    decisione: z.literal("RIFIUTATO"),
    impronta: improntaVista,
    nome: z.string().trim().min(3).max(120),
    nota: z.string().trim().max(1000).nullish(),
  }),
]);
export type Decisione = z.infer<typeof decisioneSchema>;
