// La scheda dell'impianto per matricola — per i collegamenti da altri
// programmi (Rilievi Impianti: «Apri nel gestionale», docs/spec/rilievi.md).
// A differenza di `/i/<matricola>` (lo stesso indirizzo serve il modulo
// pubblico «Segnala un guasto»), questo è DENTRO l'area riservata: senza
// sessione il middleware porta al login e poi qui.

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { richiedeSessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";

export default async function Pagina({
  params,
}: {
  params: Promise<{ matricola: string }>;
}) {
  const { matricola } = await params;
  let m = matricola;
  try {
    m = decodeURIComponent(matricola);
  } catch {
    /* già decodificata */
  }
  const s = await richiedeSessione();
  const impianto = await prisma.impianto.findFirst({
    where: {
      matricola: { equals: m.trim(), mode: "insensitive" },
      ...filtroTenant(s),
    },
    select: { id: true },
  });
  if (!impianto) notFound();
  redirect(`/impianti/${impianto.id}`);
}
