// Законовите проверки на уредбата — чл. 13 и 14 D.P.R. 162/1999 (действащият текст).
//
// Вписването НЕ е просто запис: от изхода зависи дали уредбата може да работи.
// Затова тук се случват три неща наведнъж и в ЕДНА транзакция — записът,
// следващият срок и (при отрицателен изход) административното спиране. Ако се
// разделят, съществува състояние, в което проверката е вписана като
// отрицателна, а уредбата още е „ATTIVO“.

import { prisma } from "@/lib/prisma";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { dettagliCreazione } from "@/lib/audit-dettagli";
import { verificaImpiantoSchema } from "@/lib/entities";
import {
  prossimaVerifica,
  richiedeDataProssima,
  statoDopoVerifica,
} from "@/lib/normativa/verifiche";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { esitoSuperate, generaOrdinePrescrizioni } from "@/lib/prescrizioni";
import { chiudiSuperate, creaOrdinePrescrizioni } from "@/lib/prescrizioni-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const i = await prisma.impianto.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true },
  });
  if (!i) throw new ErroreHttp(404, "Impianto non trovato");
  const righe = await prisma.verificaImpianto.findMany({
    where: { impiantoId: id },
    orderBy: { data: "desc" },
    include: {
      documento: { select: { id: true, titolo: true, fileUrl: true } },
      ordinePrescrizioni: { select: { id: true, numero: true, stato: true } },
    },
  });
  return ok({ righe });
});

export const POST = gestito(async (req, ctx) => {
  // Вписването мени правния статус на уредбата — не е работа на техника.
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const data = await corpoValidato(req, verificaImpiantoSchema);
  await verificaRiferimenti(s, data);

  // Предписанията раждат ордин (docs/spec/prescrizioni.md, т. 2) — в СЪЩАТА
  // транзакция: проверка с предписания без ордин е точно забравената работа,
  // заради която тази функция съществува. Номерът иска повторение при сблъсък,
  // затова цялата транзакция минава през `conNumero`.
  const conOrdine = generaOrdinePrescrizioni(data.esito, data.prescrizioni);
  const registra = (numero: string | null) =>
    prisma.$transaction(async (tx) => {
      const i = await tx.impianto.findFirst({
        where: { id, ...filtroTenant(s) },
        select: { id: true, matricola: true, stato: true },
      });
      if (!i) throw new ErroreHttp(404, "Impianto non trovato");

      // Чл. 14, ал. 1: извънредната проверка, която пуска спряната уредба, носи
      // датата на следващата периодична от протокола — иначе уредбата изпада от
      // списъка с проверките. Датата я дава органът, не я смятаме.
      const tipo = data.tipo ?? "PERIODICA";
      const sblocca =
        i.stato !== "DISMESSO" &&
        richiedeDataProssima(data.esito, i.stato, tipo);
      if (sblocca && !data.prossimaVerifica)
        throw new ErroreHttp(
          422,
          "Indicare la data della prossima verifica periodica riportata nel verbale: la verifica straordinaria rimette in servizio l'impianto (art. 14 c.1 D.P.R. 162/1999).",
        );

      // Т. 6: вече вписана ПО-НОВА проверка покрива тази (архивът се въвежда
      // отзад напред) — без ордин за работа отпреди години.
      const piuRecente = conOrdine
        ? await tx.verificaImpianto.findFirst({
            where: { impiantoId: id, data: { gt: data.data } },
            orderBy: { data: "asc" },
            select: { data: true },
          })
        : null;
      const ordine =
        numero && !piuRecente
          ? await creaOrdinePrescrizioni(
              tx,
              s,
              {
                impiantoId: id,
                data: data.data,
                esito: data.esito,
                numeroVerbale: data.numeroVerbale,
                prescrizioni: data.prescrizioni ?? "",
                scadenzaPrescrizioni: data.scadenzaPrescrizioni,
              },
              numero,
            )
          : null;
      const superate = await chiudiSuperate(tx, id, data.data);

      // Срокът се извежда от правилото, но подаденият изрично има предимство:
      // органът може да определи по-кратък срок от законовия.
      const prossima =
        data.prossimaVerifica ?? prossimaVerifica(data.data, data.esito, tipo);

      const verifica = await tx.verificaImpianto.create({
        data: {
          impiantoId: id,
          tipo,
          data: data.data,
          esito: data.esito,
          organismo: data.organismo ?? undefined,
          numeroVerbale: data.numeroVerbale ?? undefined,
          prescrizioni: data.prescrizioni ?? undefined,
          scadenzaPrescrizioni: data.scadenzaPrescrizioni ?? undefined,
          prossimaVerifica: prossima ?? undefined,
          documentoId: data.documentoId ?? undefined,
          note: data.note ?? undefined,
          ordinePrescrizioniId: ordine?.id,
          ...(piuRecente
            ? {
                prescrizioniRisolteAt: piuRecente.data,
                prescrizioniEsito: esitoSuperate(piuRecente.data),
              }
            : {}),
          utenteId: s.sub,
          ...tenantDiCreazione(s),
        },
      });

      // Изведената от служба уредба не се пипа: тя вече не е в служба, а
      // презаписването би скрило истинската ѝ съдба.
      const nuovoStato =
        i.stato === "DISMESSO"
          ? null
          : statoDopoVerifica(data.esito, i.stato, tipo);
      // Двугодишният часовник се мести при ПЕРИОДИЧНА и при извънредната, която
      // пуска спряната уредба (с датата от протокола); другата извънредна — не.
      const spostaScadenza = tipo === "PERIODICA" || sblocca;
      await tx.impianto.update({
        where: { id },
        data: {
          ...(tipo === "PERIODICA"
            ? {
                ultimaRevisione: data.data,
                prossimaRevisione: prossima ?? null,
              }
            : sblocca
              ? { prossimaRevisione: prossima }
              : {}),
          ...(nuovoStato ? { stato: nuovoStato } : {}),
        },
      });

      // Срокът в списъка със законовите дати върви заедно с уредбата: иначе
      // напомнянето продължава да сочи старата дата.
      if (prossima && spostaScadenza) {
        const esistente = await tx.scadenzaImpianto.findFirst({
          where: { impiantoId: id, tipo: "revisione" },
          orderBy: { dataScadenza: "desc" },
        });
        if (esistente)
          await tx.scadenzaImpianto.update({
            where: { id: esistente.id },
            data: {
              dataScadenza: prossima,
              // Праговете се вдигат наново за НОВИЯ срок; иначе известията за
              // изтеклия остават вдигнати и следващите 90/60/30 дни минават мълчешком.
              notificato90: false,
              notificato60: false,
              notificato30: false,
            },
          });
        else
          await tx.scadenzaImpianto.create({
            data: {
              impiantoId: id,
              tipo: "revisione",
              dataScadenza: prossima,
              ...tenantDiCreazione(s),
            },
          });
      }

      return {
        verifica,
        nuovoStato,
        matricola: i.matricola,
        ordine: ordine?.numero ?? null,
        superate,
      };
    });
  const esito = conOrdine
    ? await conNumero(
        "ordineLavoro",
        PREFISSI.ordineLavoro,
        s.tenantId ?? null,
        registra,
      )
    : await registra(null);

  await scriviAudit({
    azione: "CREATE",
    entita: "verifiche_impianti",
    entitaId: esito.verifica.id,
    dettagli: dettagliCreazione({
      ...data,
      impiantoId: id,
      statoImpianto: esito.nuovoStato,
      ordinePrescrizioni: esito.ordine,
      prescrizioniSuperate: esito.superate,
    }),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok(esito.verifica, 201);
});
