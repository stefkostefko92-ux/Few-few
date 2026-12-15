// Одобрение онлайн — четенето по ключа (docs/spec/approvazione-preventivo.md).
// Едно място за API-то и за публичната страница: какво се показва при
// валидна, решена и изтекла връзка.

import { prisma } from "@/lib/prisma";
import {
  RE_CHIAVE,
  hashChiave,
  improntaPreventivo,
  linkValido,
} from "@/lib/approvazione";

export async function preventivoPerChiave(chiave: string, ora = new Date()) {
  if (!RE_CHIAVE.test(chiave)) return null;
  const p = await prisma.preventivo.findUnique({
    where: { approvazioneTokenHash: hashChiave(chiave) },
    select: {
      id: true,
      numero: true,
      stato: true,
      oggetto: true,
      descrizione: true,
      createdAt: true,
      validitaGiorni: true,
      totaleNetto: true,
      totaleIva: true,
      totaleLordo: true,
      approvazioneScadeAt: true,
      decisoAt: true,
      decisoDa: true,
      tenantId: true,
      impianto: { select: { matricola: true, indirizzo: true } },
      voci: {
        orderBy: { ordine: "asc" },
        select: {
          descrizione: true,
          quantita: true,
          prezzoUnitario: true,
          aliquotaIva: true,
          totale: true,
        },
      },
    },
  });
  if (!p) return null;
  const azienda = await prisma.datiAzienda.findFirst({
    where: { tenantId: p.tenantId },
    select: { ragioneSociale: true, telefono: true, email: true },
  });
  const valido = linkValido(p.stato, p.approvazioneScadeAt, ora);
  const inTermine =
    p.approvazioneScadeAt !== null && p.approvazioneScadeAt > ora;
  const deciso =
    (p.stato === "APPROVATO" || p.stato === "RIFIUTATO") && p.decisoAt;
  // Съдържанието — само докато връзката може да реши или показва решението.
  const mostra = inTermine && (valido || deciso);
  return {
    id: p.id,
    pubblico: {
      valido,
      numero: p.numero,
      stato: p.stato,
      azienda,
      ...(mostra
        ? {
            oggetto: p.oggetto,
            descrizione: p.descrizione,
            data: p.createdAt,
            scadeAt: p.approvazioneScadeAt,
            impianto: p.impianto,
            voci: p.voci,
            totaleNetto: p.totaleNetto,
            totaleIva: p.totaleIva,
            totaleLordo: p.totaleLordo,
            // Отпечатъкът на ТОВА, което страницата показва — решението го
            // връща и сървърът отказва, ако междувременно е сменено.
            ...(valido ? { impronta: improntaPreventivo(p) } : {}),
            ...(deciso ? { decisoAt: p.decisoAt, decisoDa: p.decisoDa } : {}),
          }
        : {}),
    },
  };
}
