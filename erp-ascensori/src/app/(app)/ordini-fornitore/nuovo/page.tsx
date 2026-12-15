"use client";

// Нова поръчка към доставчик — чернова (docs/spec/ordini-fornitore.md).

import { useRouter } from "next/navigation";
import EditorOrdineFornitore, {
  salvaOrdine,
} from "@/components/EditorOrdineFornitore";

export default function Pagina() {
  const router = useRouter();
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-text-1">
          Nuovo ordine a fornitore
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-3">
          Si salva come bozza: righe e prezzi si cambiano finché l&apos;ordine
          non viene inviato.
        </p>
      </div>
      <EditorOrdineFornitore
        iniziale={{ fornitoreId: "", dataPrevista: "", note: "" }}
        righeIniziali={[]}
        etichettaSalva="Salva bozza"
        onSalva={async (corpo) => {
          const r = await salvaOrdine("/api/ordini-fornitore", "POST", corpo);
          if (r.id) router.push(`/ordini-fornitore/${r.id}`);
          return r.errore;
        }}
      />
    </div>
  );
}
