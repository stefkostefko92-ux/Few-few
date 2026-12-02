"use client";

// Шестте точки преди периодичната проверка (docs/spec/verifica-periodica.md).
// Иконата е само подкрепа: състоянието е и в текст (WCAG 1.4.1).

import { IcoIntegro, IcoAlterato, IcoNota } from "@/components/icone";
import type { EsitoVoce, VocePreparazione } from "@/lib/preparazione-verifica";

const ETICHETTA: Record<EsitoVoce, string> = {
  OK: "In regola",
  MANCA: "Da fare",
  ATTENZIONE: "Da verificare",
};

const COLORE: Record<EsitoVoce, string> = {
  OK: "text-success-text",
  MANCA: "text-danger-text",
  ATTENZIONE: "text-warning-text",
};

export function ElencoPreparazione({
  voci,
}: {
  voci: readonly VocePreparazione[];
}) {
  return (
    <ul className="space-y-2">
      {voci.map((v) => (
        <li key={v.chiave} className="flex items-start gap-2 text-sm">
          <span className="mt-0.5 shrink-0">
            {v.esito === "OK" ? (
              <IcoIntegro />
            ) : v.esito === "MANCA" ? (
              <IcoAlterato />
            ) : (
              <IcoNota />
            )}
          </span>
          <span className="min-w-0">
            <span className="font-medium text-text-1">{v.titolo}</span>
            <span className={`ml-2 text-xs font-medium ${COLORE[v.esito]}`}>
              {ETICHETTA[v.esito]}
            </span>
            <span className="block text-xs text-text-2">{v.dettaglio}</span>
            <span className="block text-[11px] text-text-3">
              {v.riferimento} D.P.R. 162/1999
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ChipProntezza({
  ok,
  totale,
  pronto,
}: {
  ok: number;
  totale: number;
  pronto: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
        pronto
          ? "bg-success-subtle text-success-text"
          : "bg-danger-subtle text-danger-text"
      }`}
    >
      {pronto ? "Pronto" : "Da preparare"} · {ok}/{totale}
    </span>
  );
}
