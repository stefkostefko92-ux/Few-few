"use client";

// Инструкциите за инсталиране — първо за устройството в ръката, после за другите. Бутонът „Installa l'app“ се
// показва само когато браузърът сам предлага инсталиране (Chrome, Edge); на iPhone/iPad остават стъпките в Safari.

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ISTRUZIONI,
  ordineIstruzioni,
  PIATTAFORME,
  type Piattaforma,
} from "@/lib/pwa";
import {
  EVENTO_INSTALLAZIONE,
  installa,
  puoInstallare,
  statoDispositivo,
} from "@/lib/pwa-browser";

export default function Installa() {
  const [dispositivo, setDispositivo] = useState<Piattaforma | null>(null);
  const [giaInstallata, setGiaInstallata] = useState(false);
  const [pulsante, setPulsante] = useState(false);
  const [esito, setEsito] = useState<string | null>(null);

  useEffect(() => {
    const aggiorna = () => {
      const s = statoDispositivo();
      setDispositivo(s.piattaforma);
      setGiaInstallata(s.installata);
      setPulsante(puoInstallare());
    };
    aggiorna();
    window.addEventListener(EVENTO_INSTALLAZIONE, aggiorna);
    return () => window.removeEventListener(EVENTO_INSTALLAZIONE, aggiorna);
  }, []);

  async function premi() {
    const ok = await installa();
    setEsito(
      ok
        ? "Installata: la trovi tra le app del dispositivo."
        : "Installazione annullata. Puoi riprovare quando vuoi.",
    );
  }

  const ordine = dispositivo ? ordineIstruzioni(dispositivo) : [...PIATTAFORME];

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-semibold text-text-1">
        Installa ERP Ascensori
      </h1>
      <p className="mt-3 text-text-2">
        Installata, l&apos;app si apre con un&apos;icona, a tutto schermo, e
        resta utilizzabile anche dove la rete non arriva: in sala macchine il
        rapportino e la firma si salvano sul telefono e partono da soli quando
        torna il segnale.
      </p>

      {giaInstallata ? (
        <p
          role="status"
          className="mt-6 rounded-md bg-success-subtle px-4 py-3 text-success-text"
        >
          L&apos;app è già installata su questo dispositivo.
        </p>
      ) : (
        pulsante && (
          <div className="mt-6">
            <button className="btn-primary" onClick={() => void premi()}>
              Installa l&apos;app
            </button>
          </div>
        )
      )}
      {esito && (
        <p role="status" className="mt-3 text-sm text-text-2">
          {esito}
        </p>
      )}

      <div className="mt-8 space-y-6">
        {ordine.map((p) => (
          <section key={p} className="card p-5" aria-labelledby={`t-${p}`}>
            <h2 id={`t-${p}`} className="text-lg font-semibold text-text-1">
              {ISTRUZIONI[p].titolo}
              {p === dispositivo && (
                <span className="ml-2 text-sm font-normal text-text-3">
                  — il tuo dispositivo
                </span>
              )}
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-text-2">
              {ISTRUZIONI[p].passi.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      <p className="mt-8 text-sm text-text-3">
        Dopo l&apos;installazione si accede una volta, come dal browser. I dati
        restano sul server dell&apos;azienda: sul telefono si salvano solo i
        rapportini in attesa di rete.{" "}
        <Link href="/login" className="text-accent-text underline">
          Vai all&apos;accesso
        </Link>
      </p>
    </main>
  );
}
