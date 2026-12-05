"use client";

// Опашката се праща от КОЯ ДА Е страница (docs/spec/rapportino-offline.md,
// т. 3): техникът излиза от шахтата и отваря таблото, не непременно ордина.
// И казва, когато няма мрежа — с думи, не само с икона.

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/fetch-client";
import { EVENTO_CODA, sincronizza, vociInCoda } from "@/lib/coda-offline-idb";

export default function SincronizzaCoda() {
  const [online, setOnline] = useState(true);
  const [inAttesa, setInAttesa] = useState(0);

  useEffect(() => {
    let utenteId: string | null = null;
    let vivo = true;

    const conta = async () => {
      const voci = await vociInCoda().catch(() => []);
      if (vivo)
        setInAttesa(
          voci.filter((v) => !utenteId || v.utenteId === utenteId).length,
        );
    };
    const prova = async () => {
      if (!navigator.onLine) return;
      if (!utenteId) {
        const me = await apiFetch<{ id?: string }>("/api/me");
        if (me.ok && me.dati.id) utenteId = me.dati.id;
      }
      await sincronizza(utenteId).catch(() => 0);
      await conta();
    };

    setOnline(navigator.onLine);
    void prova();
    const suOnline = () => {
      setOnline(true);
      void prova();
    };
    const suOffline = () => setOnline(false);
    const suCoda = () => void conta();
    window.addEventListener("online", suOnline);
    window.addEventListener("offline", suOffline);
    window.addEventListener(EVENTO_CODA, suCoda);
    // Таймерът стига и за чакането между опитите (`prossimoTentativoAt`).
    const t = setInterval(() => void prova(), 30_000);
    return () => {
      vivo = false;
      clearInterval(t);
      window.removeEventListener("online", suOnline);
      window.removeEventListener("offline", suOffline);
      window.removeEventListener(EVENTO_CODA, suCoda);
    };
  }, []);

  if (online && inAttesa === 0) return null;
  return (
    <div
      role="status"
      className="vetro fixed bottom-4 right-4 z-30 max-w-xs rounded-xl border px-4 py-2.5 text-sm text-text-1"
    >
      {!online && <p className="font-medium">Offline</p>}
      <p className="text-text-2">
        {inAttesa > 0
          ? `${inAttesa} ${inAttesa === 1 ? "rapportino salvato" : "rapportini salvati"} sul telefono${online ? ": invio in corso" : ", verranno inviati appena torna la rete"}`
          : "I rapportini si salvano sul telefono e partono appena torna la rete"}
      </p>
    </div>
  );
}
