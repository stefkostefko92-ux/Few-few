"use client";

// „Importa da Rilievi“ (docs/spec/rilievi.md, етап 2): изпратените и приетите
// оферти от Rilievi Impianti влизат тук като „Inviato“, точно до цент.

import Link from "next/link";
import { IcoIndietro } from "@/components/icone";
import PreventiviRilievi from "@/components/PreventiviRilievi";

export default function Pagina() {
  return (
    <div>
      <Link
        href="/preventivi"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-text-2 hover:text-text-1"
      >
        <IcoIndietro />
        Preventivi
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-text-1">
        Importa da Rilievi
      </h1>
      <p className="mt-1 mb-6 max-w-2xl text-sm text-text-2">
        Si importano i preventivi inviati o accettati in Rilievi Impianti: le
        righe e i totali arrivano al centesimo, il preventivo entra come
        «Inviato». Un preventivo accettato in Rilievi si approva qui con
        «Conferma approvazione».
      </p>
      <section className="card p-5">
        <PreventiviRilievi cerca />
      </section>
    </div>
  );
}
