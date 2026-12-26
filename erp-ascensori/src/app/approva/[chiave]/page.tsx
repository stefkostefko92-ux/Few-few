// Одобрение на офертата онлайн — какво вижда възложителят по връзката
// (docs/spec/approvazione-preventivo.md). Без вход; адресът е таен ключ.
// Решена оферта показва решението; изтекла — само номера.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { preventivoPerChiave } from "@/lib/approvazione-db";
import { dataIt, euro } from "@/lib/format";
import FormDecisione from "./FormDecisione";

export const metadata: Metadata = {
  title: "Approvazione del preventivo",
  robots: { index: false, follow: false },
};

export default async function Pagina({
  params,
}: {
  params: Promise<{ chiave: string }>;
}) {
  const { chiave } = await params;
  const r = await preventivoPerChiave(chiave);
  if (!r) notFound();
  const p = r.pubblico;
  const azienda = p.azienda?.ragioneSociale ?? "La ditta di manutenzione";

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center p-4">
      <div className="card p-6">
        <p className="text-xs font-medium text-text-3">{azienda}</p>
        <h1 className="mt-1 text-2xl font-semibold text-text-1">
          Preventivo <span className="font-mono">{p.numero}</span>
        </h1>

        {!p.voci ? (
          <p className="mt-4 text-sm text-text-2">
            Questo preventivo non è più decidibile online. Per informazioni
            contattare {azienda}
            {p.azienda?.telefono ? ` al ${p.azienda.telefono}` : ""}.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-text-1">{p.oggetto}</p>
            <p className="mt-1 text-xs text-text-3">
              Emesso il {dataIt(p.data)}
              {p.impianto
                ? ` · impianto ${p.impianto.matricola}${p.impianto.indirizzo ? `, ${p.impianto.indirizzo}` : ""}`
                : ""}
              {p.valido && p.scadeAt
                ? ` · decidibile online fino al ${dataIt(p.scadeAt)}`
                : ""}
            </p>
            {p.descrizione && (
              <p className="mt-3 whitespace-pre-line text-sm text-text-2">
                {p.descrizione}
              </p>
            )}

            <table className="mt-5 w-full text-sm">
              <caption className="sr-only">Voci del preventivo</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-text-3">
                  <th scope="col" className="py-2 font-medium">
                    Descrizione
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Q.tà
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Prezzo
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Totale
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.voci.map((v, i) => (
                  <tr key={i} className="border-b border-border align-top">
                    <td className="py-2 pr-3 text-text-1">{v.descrizione}</td>
                    <td className="py-2 text-right font-mono">
                      {Number(v.quantita)}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {euro(Number(v.prezzoUnitario))}
                    </td>
                    <td className="py-2 text-right font-mono">
                      {euro(Number(v.totale))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-3 ml-auto w-56 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-text-3">Imponibile</dt>
                <dd className="font-mono">{euro(Number(p.totaleNetto))}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-3">IVA</dt>
                <dd className="font-mono">{euro(Number(p.totaleIva))}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Totale</dt>
                <dd className="font-mono">{euro(Number(p.totaleLordo))}</dd>
              </div>
            </dl>

            {p.valido && p.impronta ? (
              <FormDecisione chiave={chiave} impronta={p.impronta} />
            ) : (
              <p
                role="status"
                className={`mt-6 rounded-lg px-4 py-3 text-sm ${
                  p.stato === "APPROVATO"
                    ? "bg-success-subtle text-success-text"
                    : "bg-surface-3 text-text-1"
                }`}
              >
                {p.stato === "APPROVATO" ? "Approvato" : "Rifiutato"}
                {"decisoDa" in p && p.decisoDa ? ` da ${p.decisoDa}` : ""}
                {"decisoAt" in p && p.decisoAt
                  ? ` il ${dataIt(p.decisoAt)}`
                  : ""}
                .
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
