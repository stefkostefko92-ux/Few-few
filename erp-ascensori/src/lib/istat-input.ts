// Входът на актуализацията по ISTAT — общ за прегледа и прилагането.

import { z } from "zod";
import { ErroreHttp } from "@/lib/auth";
import {
  annoIstatAmmesso,
  annoIstatSchema,
  riferimentoIstatSchema,
  variazioneInBp,
} from "@/lib/istat";

export const parametriIstatSchema = z.object({
  anno: annoIstatSchema,
  variazione: z.string().max(10),
  riferimento: riferimentoIstatSchema,
});

export function parametri(d: z.infer<typeof parametriIstatSchema>) {
  if (!annoIstatAmmesso(d.anno, new Date()))
    throw new ErroreHttp(400, "Anno non valido: non può essere futuro");
  const variazioneBp = variazioneInBp(d.variazione);
  if (variazioneBp === null)
    throw new ErroreHttp(
      400,
      "Variazione non valida: al massimo due decimali, tra -20 e 20 (es. 1,3)",
    );
  return { anno: d.anno, variazioneBp, riferimento: d.riferimento };
}
