"use client";

// „Importa da Rilievi“ в лентата на офертите — само при настроена връзка с
// Rilievi (фирма без Rilievi не вижда мъртъв бутон).

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/fetch-client";

export default function LinkImportaRilievi() {
  const [attivo, setAttivo] = useState(false);
  useEffect(() => {
    void apiFetch<{ configurata: boolean }>("/api/integrazioni/rilievi").then(
      (r) => setAttivo(r.ok && r.dati.configurata),
    );
  }, []);
  if (!attivo) return null;
  return (
    <Link
      href="/preventivi/da-rilievi"
      className="btn-secondary inline-flex items-center gap-1.5"
    >
      Importa da Rilievi
    </Link>
  );
}
