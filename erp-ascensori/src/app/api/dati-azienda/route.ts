// Фискалната самоличност на издаващата фирма — един запис на инсталация.
//
// Не минава през CRUD фабриката, защото не е списък: това е singleton по
// фирма. `upsert` по `tenantId`, за да е безразлично дали редът вече съществува.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { haPermesso } from "@/lib/roles";
import { scriviAudit } from "@/lib/audit";
import { dettagliModifica } from "@/lib/audit-dettagli";

const str = (max = 200) => z.string().trim().max(max).nullish();

const schema = z.object({
  ragioneSociale: z.string().trim().min(1).max(200),
  partitaIva: str(20),
  codiceFiscale: str(20),
  indirizzo: str(300),
  cap: str(10),
  citta: str(100),
  provincia: str(4),
  telefono: str(50),
  email: str(200),
  pec: str(200),
  codiceSdi: str(10),
  // Данъчният режим е задължителен реквизит на `CedentePrestatore` в XML-а за
  // SDI: без него документът се отхвърля още на входа.
  regimeFiscale: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^RF\d{2}$/, "Regime fiscale non valido (es. RF01)")
    // `nullish`, не `optional`: формата праща празното поле като `null`, а
    // полето е нужно за файла за SDI, не за печата — без него „Salva" падаше.
    .nullish(),
  iban: str(40),
  /// Кодът SIA за Ri.Ba. (5 знака, дава го банката).
  codiceSia: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{5}$/, "Codice SIA non valido (5 caratteri)")
    .nullish()
    .or(z.literal("").transform(() => null)),
  rea: str(50),
  capitaleSociale: str(50),
  notePiePagina: str(500),
  sitoWeb: str(200),
  /// Получателите на известията за срокове. Списък, разделен със запетая.
  ///
  /// Не се валидира като ЕДИН адрес: полето носи няколко. Всеки адрес минава
  /// през `indirizzoValido` в момента на изпращане — там е и единственото
  /// място, където сгрешен адрес има последствие.
  emailAvvisi: str(500),
  avvisiAttivi: z.boolean().optional(),
});

export const GET = gestito(async () => {
  // Всеки вижда данните: те са на самите документи, които и без това чете.
  const s = await richiedeRuolo("OPERATORE");
  const riga = await prisma.datiAzienda.findFirst({
    where: { tenantId: s.tenantId ?? null },
    // Логото и шаблонът имат свои маршрути: байтовете в JSON са безсмислени.
    omit: { logo: true, modelloDocumenti: true },
  });
  if (!riga) return ok({});
  const d = { ...riga, haLogo: riga.logoTipo !== null };
  // С ИЗКЛЮЧЕНИЕ на получателите на известията. Те НЕ са на документите —
  // това са вътрешни адреси на хора, а опашката, която ги носи, вече е ADMIN+
  // (`/api/notifiche`). Същото правило, приложено на второто място, където
  // стои същото поле.
  if (!haPermesso(s.ruolo, "ADMIN")) {
    const pubblici: Partial<typeof d> = { ...d };
    delete pubblici.emailAvvisi;
    delete pubblici.avvisiAttivi;
    return ok(pubblici);
  }
  return ok(d);
});

export const PUT = gestito(async (req) => {
  // Данните определят как изглежда всеки издаден документ → ADMIN+.
  const s = await richiedeRuolo("ADMIN");
  const { regimeFiscale, ...resto } = await corpoValidato(req, schema);
  // Празен режим = „не се сменя" (колоната има стойност по подразбиране RF01).
  const data = { ...resto, ...(regimeFiscale ? { regimeFiscale } : {}) };
  const tenantId = s.tenantId ?? null;

  const prima = await prisma.datiAzienda.findFirst({ where: { tenantId } });
  const dopo = prima
    ? await prisma.datiAzienda.update({
        where: { id: prima.id },
        data,
        omit: { logo: true, modelloDocumenti: true },
      })
    : await prisma.datiAzienda.create({
        data: { ...data, tenantId },
        omit: { logo: true, modelloDocumenti: true },
      });

  await scriviAudit({
    azione: "UPDATE",
    entita: "dati_azienda",
    entitaId: dopo.id,
    dettagli: prima
      ? dettagliModifica(
          { ...prima, logo: undefined, modelloDocumenti: undefined },
          { ...prima, ...data, logo: undefined, modelloDocumenti: undefined },
        )
      : { creazione: true },
    utenteId: s.sub,
    tenantId,
  });
  return ok(dopo);
});
