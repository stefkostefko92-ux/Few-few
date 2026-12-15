"use client";

// Il mio furgone (docs/spec/magazzino-furgone.md): il furgone di cui il
// tecnico è conducente — cosa c'è a bordo, ricerca con il codice a barre,
// carico e scarico dal magazzino, conteggio. Il collegamento account ↔
// dipendente lo fa l'amministratore in «Utenti».

import { GestioneFurgone } from "@/components/GestioneFurgone";

export default function Pagina() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Il mio furgone
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          I materiali dei rapportini escono da qui quando ci sono; altrimenti
          dal magazzino centrale.
        </p>
      </div>
      <GestioneFurgone url="/api/furgoni/mio" movimentabile />
    </div>
  );
}
