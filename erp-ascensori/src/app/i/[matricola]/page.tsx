// Целта на QR стикера в кабината — ДВА читателя, една лепенка.
//
// Техникът (жива сесия) → право в картата на ТОЗИ импиант. Къс адрес
// (`/i/<matricola>`), защото кодът е по-рядък и се сканира от протрит стикер, а
// при отлепена лепенка човек въвежда матриколата на ръка от табелката.
//
// Живущият (без сесия) → формата „Segnala un guasto" (docs/spec/chiamate.md).
// Стикерите вече са залепени — затова същият адрес, не нов.
//
// Без сесия страницата НЕ издава нищо за уредбата: нито адрес, нито данни,
// нито дори дали матриколата съществува — проверката е при подаването, а
// отговорът е еднакъв за непозната и за двусмислена матрикола.

import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { richiedeSessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import FormSegnalazione from "./FormSegnalazione";

export const metadata: Metadata = {
  title: "Segnala un guasto",
  robots: { index: false, follow: false },
};

export default async function Pagina({
  params,
}: {
  params: Promise<{ matricola: string }>;
}) {
  const { matricola } = await params;
  const m = decodeURIComponent(matricola);
  // Отменената сесия (изход, „прекрати всички") не се брои за жива.
  const s = await richiedeSessione().catch(() => null);
  if (!s) return <FormSegnalazione matricola={m} />;

  const impianto = await prisma.impianto.findFirst({
    where: { matricola: m, ...filtroTenant(s) },
    select: { id: true },
  });
  if (!impianto) notFound();
  redirect(`/impianti/${impianto.id}`);
}
