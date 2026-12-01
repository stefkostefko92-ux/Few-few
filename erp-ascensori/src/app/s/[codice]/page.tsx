// Публичният статус на сигнал от QR — какво вижда живущият след подаването.
//
// Само етапите, номерът, видът и часовете. Без имена на служители, без
// телефон, без адрес: адресът на тази страница се препраща в чата на
// кооперацията, тоест е публичен.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { statoPubblico, ETICHETTA_STATO_PUBBLICO } from "@/lib/chiamate";
import { TIPO_CHIAMATA_LABEL, etichetta } from "@/lib/enum-labels";
import { dataOraIt } from "@/lib/format";

export const metadata: Metadata = {
  title: "Stato della segnalazione",
  robots: { index: false, follow: false },
};

interface Passo {
  label: string;
  quando: Date | null;
  fatto: boolean;
}

export default async function Pagina({
  params,
  searchParams,
}: {
  params: Promise<{ codice: string }>;
  searchParams: Promise<{ gia?: string }>;
}) {
  const { codice } = await params;
  const gia = (await searchParams).gia === "1";
  if (!/^[A-Za-z0-9_-]{22}$/.test(codice)) notFound();
  const c = await prisma.chiamata.findUnique({
    where: { codicePubblico: codice },
    select: {
      numero: true,
      tipo: true,
      stato: true,
      ricevutaAt: true,
      chiusaAt: true,
      ordineLavoro: {
        select: {
          stato: true,
          createdAt: true,
          arrivoAt: true,
          ripristinoAt: true,
        },
      },
    },
  });
  if (!c) notFound();
  const stato = statoPubblico(c.stato, c.ordineLavoro?.stato ?? null);
  const o = c.ordineLavoro;
  const passi: Passo[] =
    stato === "CHIUSA_SENZA_INTERVENTO"
      ? [
          { label: "Segnalazione ricevuta", quando: c.ricevutaAt, fatto: true },
          { label: "Chiusa senza intervento", quando: c.chiusaAt, fatto: true },
        ]
      : [
          { label: "Segnalazione ricevuta", quando: c.ricevutaAt, fatto: true },
          {
            label: "Intervento organizzato",
            quando: o?.createdAt ?? null,
            fatto: Boolean(o),
          },
          {
            label: "Tecnico sul posto",
            quando: o?.arrivoAt ?? null,
            fatto: Boolean(o?.arrivoAt),
          },
          {
            label: "Risolta",
            quando: o?.ripristinoAt ?? c.chiusaAt,
            fatto: stato === "RISOLTA",
          },
        ];

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center p-4">
      <div className="card p-6">
        <p className="text-xs font-medium text-text-3">
          Segnalazione <span className="font-mono text-text-2">{c.numero}</span>
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-text-1">
          {ETICHETTA_STATO_PUBBLICO[stato]}
        </h1>
        <p className="mt-1 text-sm text-text-2">
          {etichetta(TIPO_CHIAMATA_LABEL, c.tipo)}
        </p>
        {gia && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-accent/30 bg-accent-subtle px-4 py-3 text-sm text-accent-text"
          >
            Il guasto di questo ascensore è già stato segnalato: qui segui la
            segnalazione aperta.
          </p>
        )}

        <ol className="mt-6 space-y-4" aria-label="Avanzamento">
          {passi.map((p) => (
            <li key={p.label} className="flex gap-3">
              <span
                aria-hidden
                className={`mt-1 h-3 w-3 shrink-0 rounded-full border-2 ${
                  p.fatto ? "border-accent bg-accent" : "border-border-strong"
                }`}
              />
              <div>
                <p
                  className={`text-sm ${p.fatto ? "font-medium text-text-1" : "text-text-3"}`}
                >
                  {p.label}
                  <span className="sr-only">
                    {p.fatto ? " — fatto" : " — in attesa"}
                  </span>
                </p>
                {p.fatto && p.quando && (
                  <p className="text-xs text-text-3">{dataOraIt(p.quando)}</p>
                )}
              </div>
            </li>
          ))}
        </ol>

        <a href={`/s/${codice}`} className="btn-secondary mt-6 w-full">
          Aggiorna
        </a>
        <p className="mt-4 text-xs leading-5 text-text-3">
          Conservare questo indirizzo per seguire la segnalazione. Se qualcuno è
          bloccato in cabina e nessuno risponde all&apos;allarme, chiamare il
          112.
        </p>
      </div>
    </main>
  );
}
