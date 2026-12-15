// Състоянието на поръчка към доставчик. Свои етикети: PARZIALE тук е
// „получено отчасти“, не „платено отчасти“ като при фактурите.

import {
  ETICHETTA_STATO_ORDINE_FORNITORE,
  type StatoOrdineFornitore,
} from "@/lib/ordini-fornitore";

const STILE: Record<StatoOrdineFornitore, string> = {
  BOZZA: "bg-surface-3 text-text-2",
  INVIATO: "bg-accent-subtle text-accent-text",
  PARZIALE: "bg-warning-subtle text-warning-text",
  RICEVUTO: "bg-success-subtle text-success-text",
  ANNULLATO: "bg-surface-2 text-text-3",
  CHIUSO: "bg-surface-3 text-text-2",
};

export default function BadgeOrdineFornitore({
  stato,
}: {
  stato: StatoOrdineFornitore;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STILE[stato]}`}
    >
      {ETICHETTA_STATO_ORDINE_FORNITORE[stato]}
    </span>
  );
}
