// Черновите за издаване (docs/spec/canoni-istat.md, част 1): какво липсва за
// SDI — същият валидатор като експорта. DIREZIONE+ (икономически данни).
// `?soloCanoni=1` — само родените от договорите.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { fatturaPerSdi } from "@/lib/sdi/carica";
import { controllaPerSdi } from "@/lib/sdi/fatturapa";
import { motiviBloccanti } from "@/lib/emissione-regole";

const MASSIMO = 500;

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const soloCanoni = new URL(req.url).searchParams.get("soloCanoni") === "1";
  const t = filtroTenant(s);
  const bozze = await prisma.fattura.findMany({
    where: {
      ...t,
      stato: "BOZZA",
      tipo: "EMESSA",
      ...(soloCanoni ? { contrattoId: { not: null } } : {}),
    },
    orderBy: [{ data: "asc" }, { numero: "asc" }],
    take: MASSIMO,
    select: {
      id: true,
      numero: true,
      data: true,
      oggetto: true,
      totaleLordo: true,
      condominioId: true,
      contrattoId: true,
      contratto: { select: { numero: true, condominioId: true } },
      condominio: { select: { nome: true } },
      amministratore: {
        select: { ragioneSociale: true, nome: true, cognome: true },
      },
    },
  });
  // Данните на фирмата — веднъж за целия списък, не по фактура.
  const azienda = await prisma.datiAzienda.findFirst({ where: t });
  const righe = [];
  for (const f of bozze) {
    const sdi = await fatturaPerSdi(f.id, t.tenantId, azienda);
    const a = f.amministratore;
    righe.push({
      id: f.id,
      numero: f.numero,
      data: f.data,
      oggetto: f.oggetto,
      totaleLordo: f.totaleLordo,
      contratto: f.contratto?.numero ?? null,
      cliente:
        f.condominio?.nome ??
        a?.ragioneSociale ??
        (`${a?.nome ?? ""} ${a?.cognome ?? ""}`.trim() || null),
      problemi: [
        ...motiviBloccanti(f),
        ...(sdi ? controllaPerSdi(sdi).problemi : []),
      ],
    });
  }
  return ok({ righe, troncato: bozze.length === MASSIMO });
});
