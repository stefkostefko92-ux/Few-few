// Старото подписване само с подписа на клиента — СПРЯНО (docs/spec/rapporto-intervento.md, т. 9 — F1).
//
// Подпис без отпечатък и без печат не доказва какво е подписано. Отговорът е 410 за всичко: старите записи в опашката
// на телефона стават „rifiutato“ с причината и минават през „Firma e conferma“ (`/conferma`).

import { gestito, errore } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";

export const POST = gestito(async () => {
  await richiedeRuolo("TECNICO");
  return errore(
    410,
    "Questa firma non è più accettata: usare «Firma e conferma» sul rapportino",
  );
});
