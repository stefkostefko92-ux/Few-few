// Следата на автоматизмите в `automatismi_run` — едно място, не пет копия.
//
// Всеки автоматизъм (scadenze, contratti, retention, webhook, notifiche) пише
// ред при старт и го затваря с OK или ERRORE. Този ред е ЕДИНСТВЕНИЯТ източник
// за dead-man проверката (`/api/healthz/automatismi`) и за гейджа
// `erp_automatismo_eta_secondi`: без него спрян cron остава невидим — срокът
// минава, опашката расте, а таблото изглежда наред.
//
// ФОРМАТЪТ Е ДОГОВОР. Имената, полетата и `errore: "<тип>:<код>"` се четат от
// метриките и алармите; обединяването в една функция не бива да ги мени.

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { log, descriviErrore } from "@/lib/log";
import { richiedeRuolo, ErroreHttp, type Sessione } from "@/lib/auth";

export interface OpzioniTracciato {
  /**
   * Дневник при успех. По подразбиране — нищо (грешката се пише винаги):
   *   • `"breve"`    — само изход и продължителност;
   *   • `"completo"` — и броячите от резултата.
   * Различно е по автоматизъм нарочно и се пази такова: webhook-ите вървят на
   * 5 минути и ред при всеки успех би удавил дневника.
   */
  logSuccesso?: "breve" | "completo";
}

/**
 * Пуска `fn` и записва следа в `automatismi_run`.
 *
 * Резултатът влиза в `dettagli` — затова е само агрегатни броячи, никога лични
 * данни. Грешката се записва като тип и код, без съобщение (то може да носи
 * адрес или стойност), и се хвърля нататък непроменена.
 */
export async function eseguiTracciato<T extends object>(
  nome: string,
  fn: () => Promise<T>,
  opz: OpzioniTracciato = {},
): Promise<T> {
  // ЕДИН ПУСК НАВЕДНЪЖ ЗА ЕДНО ИМЕ. Договорите (и не само те) проверяват
  // „има ли вече документ за периода" и после го създават; два застъпени пуска
  // (cron в полунощ + ръчно „Esegui") виждаха „няма" и раждаха по един —
  // двойни посещения и двойни фактури.
  //
  // Ключалката е на ТРАНЗАКЦИЯ (пада сама при край или срив — няма висяща
  // след рестарт) и се държи от ЕДНА връзка, докато работата тече по другите.
  // Чакащият НЕ чака вътре в транзакция: първата версия правеше точно това,
  // и пет чакащи пуска държаха пет връзки от пула — работещият оставаше без
  // връзки за собствените си заявки и спираше по средата. Затова: опит без
  // чакане (`pg_try_`), при „заето" връзката се връща веднага и се опитва пак.
  const chiave = `automatismo:${nome}`;
  const limite = Date.now() + ATTESA_MAX_TURNO_MS;
  for (;;) {
    const esito = await prisma.$transaction(
      async (tx) => {
        const [r] = await tx.$queryRaw<{ preso: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtextextended(${chiave}, 0)) AS preso`;
        if (!r?.preso) return { preso: false as const };
        return {
          preso: true as const,
          valore: await eseguiTracciatoSerializzato(nome, fn, opz),
        };
      },
      // Прочистването и импортът могат да траят минути; 5-те секунди по
      // подразбиране на Prisma биха прекъснали законен пуск.
      { timeout: 30 * 60_000, maxWait: 30_000 },
    );
    if (esito.preso) return esito.valore;
    if (Date.now() > limite)
      throw new Error(`Automatismo ${nome} già in esecuzione`);
    await new Promise((r) => setTimeout(r, 200 + Math.random() * 300));
  }
}

/** Колко чака втори пуск, докато първият работи — после се отказва с грешка. */
const ATTESA_MAX_TURNO_MS = 15 * 60_000;

async function eseguiTracciatoSerializzato<T extends object>(
  nome: string,
  fn: () => Promise<T>,
  opz: OpzioniTracciato,
): Promise<T> {
  const run = await prisma.automatismoRun.create({ data: { nome } });
  const inizio = Date.now();
  try {
    const esito = await fn();
    await prisma.automatismoRun.update({
      where: { id: run.id },
      data: {
        terminatoAt: new Date(),
        esito: "OK",
        durataMs: Date.now() - inizio,
        dettagli: { ...esito } as Prisma.InputJsonObject,
      },
    });
    if (opz.logSuccesso)
      log.info(`automatismo ${nome}`, {
        esito: "OK",
        durata_ms: Date.now() - inizio,
        ...(opz.logSuccesso === "completo" ? esito : {}),
      });
    return esito;
  } catch (e) {
    const err = descriviErrore(e);
    await prisma.automatismoRun.update({
      where: { id: run.id },
      data: {
        terminatoAt: new Date(),
        esito: "ERRORE",
        durataMs: Date.now() - inizio,
        errore: `${err.err_tipo}:${err.err_codice}`,
      },
    });
    log.error(`automatismo ${nome} fallito`, { ...err, esito: "ERRORE" });
    throw e;
  }
}

/**
 * Кой може да пусне автоматизъм РЪЧНО.
 *
 * Автоматизмите минават през ВСИЧКИ фирми на инсталацията (така ги пуска и
 * cron-ът). В еднофирмената инсталация — нашия модел — потребителите са без
 * фирма и бутонът е работа на RESPONSABILE. Потребител, който ПРИНАДЛЕЖИ на
 * фирма, би обработил и чуждите и би видял общите им броячи: за него — само
 * MASTER (върхът на администрацията, вижда цялата инсталация). Правилото е по сесията, не по броя фирми в
 * базата: второто зависи от данните и се мени между две заявки.
 */
export async function richiedeAvvioManuale(): Promise<Sessione> {
  const s = await richiedeRuolo("RESPONSABILE");
  if (s.ruolo !== "MASTER" && s.tenantId !== null)
    throw new ErroreHttp(
      403,
      "Con più aziende l'avvio manuale è riservato al livello MASTER",
    );
  return s;
}
