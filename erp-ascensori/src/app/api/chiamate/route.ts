// Повиквания: списък и запис (docs/spec/chiamate.md). Вътрешен модул —
// OPERATORE+ (операторът на телефона), CLIENTE не.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { paginazione, testoParam, enumParam } from "@/lib/query";
import { filtroTenant } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import { dettagliCreazione } from "@/lib/audit-dettagli";
import { CANALI_CHIAMATA, TIPI_CHIAMATA, STATI_CHIAMATA } from "@/lib/chiamate";
import { creaChiamata } from "@/lib/chiamate-db";

const testo = z.string().trim().max(1000).nullish();

const schema = z.object({
  // QR се ражда само от публичната форма — не се „въвежда" на ръка.
  canale: z.enum(CANALI_CHIAMATA).refine((c) => c !== "QR", {
    message: "Il canale QR è riservato alle segnalazioni dalla cabina",
  }),
  tipo: z.enum(TIPI_CHIAMATA),
  // Моментът на сигнала — не в бъдещето (часовникът за отзив тръгва оттук).
  ricevutaAt: z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 60_000, {
      message: "L'ora della chiamata non può essere nel futuro",
    })
    .nullish(),
  impiantoId: z.string().uuid().nullish(),
  descrizione: testo,
  nomeChiamante: z.string().trim().max(120).nullish(),
  telefonoChiamante: z.string().trim().max(40).nullish(),
});

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const url = new URL(req.url);
  const { page, size, skip, take } = paginazione(url);
  const stato = enumParam(url, "stato", STATI_CHIAMATA);
  const q = testoParam(url);
  const where = {
    ...filtroTenant(s),
    ...(stato ? { stato } : {}),
    ...(q
      ? {
          OR: [
            { numero: { contains: q, mode: "insensitive" as const } },
            { descrizione: { contains: q, mode: "insensitive" as const } },
            {
              impianto: {
                matricola: { contains: q, mode: "insensitive" as const },
              },
            },
          ],
        }
      : {}),
  };
  const [righe, totale] = await Promise.all([
    prisma.chiamata.findMany({
      where,
      include: {
        impianto: { select: { id: true, matricola: true, indirizzo: true } },
        ordineLavoro: {
          select: {
            id: true,
            numero: true,
            stato: true,
            arrivoAt: true,
            tecnico: { select: { nome: true, cognome: true } },
          },
        },
      },
      // Отворените първо, най-старият сигнал най-горе: той чака най-дълго.
      orderBy: [{ stato: "asc" }, { ricevutaAt: "asc" }],
      skip,
      take,
    }),
    prisma.chiamata.count({ where }),
  ]);
  return ok({ righe, totale, page, size });
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const d = await corpoValidato(req, schema);
  await verificaRiferimenti(s, d);
  const c = await creaChiamata(s.tenantId ?? null, {
    ...d,
    ricevutaAt: d.ricevutaAt ?? undefined,
    registrataDa: s.nome,
  });
  await scriviAudit({
    azione: "CREATE",
    entita: "chiamate",
    entitaId: c.id,
    dettagli: dettagliCreazione(d),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok(c, 201);
});
