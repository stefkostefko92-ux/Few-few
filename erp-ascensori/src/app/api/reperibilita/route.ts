// Дежурства: кой е дежурен сега + смените в един прозорец; запис —
// RESPONSABILE+ (правило 3: без застъпване, най-много 14 дни).

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import { validaTurno, turnoSovrapposto } from "@/lib/chiamate";
import { reperibileOra } from "@/lib/chiamate-db";

const schema = z.object({
  dipendenteId: z.string().uuid(),
  inizio: z.coerce.date(),
  fine: z.coerce.date(),
  note: z.string().trim().max(300).nullish(),
});

const GIORNO = 86_400_000;

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const url = new URL(req.url);
  const ora = new Date();
  // По подразбиране: от вчера до след четири седмици — това, което се планира.
  const da = new Date(url.searchParams.get("da") ?? ora.getTime() - GIORNO);
  const a = new Date(url.searchParams.get("a") ?? ora.getTime() + 28 * GIORNO);
  if (Number.isNaN(da.getTime()) || Number.isNaN(a.getTime()))
    throw new ErroreHttp(400, "Intervallo di date non valido");
  const [turni, attuale] = await Promise.all([
    prisma.turnoReperibilita.findMany({
      where: { ...filtroTenant(s), fine: { gt: da }, inizio: { lt: a } },
      include: {
        dipendente: {
          select: { id: true, nome: true, cognome: true, telefono: true },
        },
      },
      orderBy: { inizio: "asc" },
      take: 500,
    }),
    reperibileOra(s.tenantId ?? null, ora),
  ]);
  return ok({ righe: turni, ora: attuale });
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const d = await corpoValidato(req, schema);
  await verificaRiferimenti(s, d);
  const errore = validaTurno(d);
  if (errore) throw new ErroreHttp(422, errore);

  const creato = await prisma
    .$transaction(
      async (tx) => {
        // Само смените, които могат да се застъпят — проверката е в чистата
        // функция, заявката я храни.
        const vicini = await tx.turnoReperibilita.findMany({
          where: {
            ...filtroTenant(s),
            inizio: { lt: d.fine },
            fine: { gt: d.inizio },
          },
          include: { dipendente: { select: { nome: true, cognome: true } } },
        });
        const conflitto = turnoSovrapposto(d, vicini);
        if (conflitto)
          throw new ErroreHttp(
            422,
            `Il turno si sovrappone a quello di ${conflitto.dipendente.nome} ${conflitto.dipendente.cognome}`,
          );
        return tx.turnoReperibilita.create({
          data: { ...d, note: d.note ?? undefined, ...tenantDiCreazione(s) },
        });
      },
      // Две едновременни смени в един прозорец: сериализуемата транзакция
      // отказва втората, вместо да запише застъпване.
      { isolationLevel: "Serializable" },
    )
    .catch((e: unknown) => {
      // Отказът на сериализацията (P2034) е 409 „опитай пак", не 500 —
      // преглед на Кодаджията, PR #570.
      if ((e as { code?: string }).code === "P2034")
        throw new ErroreHttp(
          409,
          "Turni modificati contemporaneamente da un'altra operazione: riprovare",
        );
      throw e;
    });
  await scriviAudit({
    azione: "CREATE",
    entita: "turni_reperibilita",
    entitaId: creato.id,
    dettagli: { campi: ["dipendenteId", "inizio", "fine"] },
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok(creato, 201);
});
