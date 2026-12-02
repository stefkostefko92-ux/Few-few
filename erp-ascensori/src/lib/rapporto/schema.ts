// Съдържанието на рапорта за интервенция — ЕДНА схема за сървъра и за браузъра: офлайн подписът смята отпечатъка
// върху същите нормализирани стойности като сървъра (docs/spec/rapporto-intervento.md, т. 3 — F8). Без Prisma.

import { z } from "zod";
import { CONTROLLI_ART15 } from "@/lib/normativa/verifiche";
import { TIPI_INTERVENTO } from "@/lib/normativa/interventi";
import {
  STATI_ARRIVO,
  STATI_PARTENZA,
  schemaLavori,
} from "@/lib/rapporto/lavori";

export const ESITI_INTERVENTO = [
  "RISOLTO",
  "DA_COMPLETARE",
  "RINVIATO",
  "NON_RISOLVIBILE",
] as const;
const strOpt = z.string().trim().max(2000).nullish();
const uuidOpt = z.string().uuid().nullish();
const dataFacolt = z
  .union([z.string(), z.date()])
  .nullish()
  .transform((v) => (v === null || v === "" ? undefined : v))
  .pipe(z.coerce.date().optional());

const oraHHMM = z
  .string()
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Ora non valida (HH:MM)");

export const rapportinoSchema = z.object({
  dataOra: dataFacolt,
  /** Часовете влизат във фактурирането — до две десетични, най-много 24 на ден. */
  oreLavoro: z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .pipe(
      z
        .string()
        .regex(/^\d{1,2}(\.\d{1,2})?$/, "Ore non valide")
        .refine((v) => Number(v) <= 24, "Massimo 24 ore per intervento"),
    )
    .optional(),
  descrizione: z.string().trim().min(1).max(4000),
  esito: z.enum(ESITI_INTERVENTO).optional(),
  tipoIntervento: z.enum(TIPI_INTERVENTO).optional(),
  materiali: strOpt,
  noteInterne: strOpt,
  tecnicoId: uuidOpt,
  /// Проверките по чл. 15, ал. 4 D.P.R. 162/1999.
  ///
  /// `nullable`, не `boolean`: „не е гледано" и „гледано, не е наред" са
  /// различни неща, а при злополука разликата е между небрежност и открита
  /// неизправност. `undefined` при промяна значи „не пипай“.
  ...Object.fromEntries(
    CONTROLLI_ART15.map((c) => [c.campo, z.boolean().nullish()]),
  ),
  // ── Като в Rilievi (docs/spec/rapporto-intervento.md) ──────────────────────
  segnalato: z.string().trim().max(500).nullish(),
  statoArrivo: z.enum(STATI_ARRIVO).nullish(),
  lavori: schemaLavori.nullish(),
  statoPartenza: z.enum(STATI_PARTENZA).nullish(),
  proveFunzionamento: z.boolean().nullish(),
  /// „HH:MM“ — нощното повикване минава през полунощ, затова редът не се проверява.
  oraArrivo: oraHHMM.nullish(),
  oraFine: oraHHMM.nullish(),
  altriTecnici: z.string().trim().max(200).nullish(),
  noteCliente: z.string().trim().max(1000).nullish(),
});
