// Какво носи детайлът на ордер (GET/PUT /api/ordini/[id]) — вижда го TECNICO+.
//
// Вложените записи са само с името, никога цели: `costoOrario` на служителя е DIREZIONE
// (entities.ts, riservati), а codiceFiscale и данните на подизпълнителя не са работа на
// колегата техник. Сумите на предложението — също не (прегледът на Кодаджията, #558).
// Страницата ordini/[id] чете точно тези полета.
export const includeDettaglioOrdine = {
  impianto: true,
  tecnico: { select: { id: true, nome: true, cognome: true } },
  cottimista: { select: { id: true, ragioneSociale: true } },
  squadra: { select: { id: true, nome: true } },
  preventivo: { select: { numero: true } },
  contratto: { select: { numero: true } },
  storico: { orderBy: { createdAt: "desc" as const } },
  fatture: { select: { id: true, numero: true, stato: true } },
  ddt: { select: { id: true, numero: true, data: true } },
} as const;
