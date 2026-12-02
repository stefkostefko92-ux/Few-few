// Row-Level Security: изолацията по фирма СЛИЗА под приложението.
//
// Приложният филтър (`filtroTenant`) остава първата линия — той е по-бърз и
// дава по-добри съобщения. RLS е втората: код, който утре забрави филтъра,
// вече не вижда чужди редове, защото самият Postgres не му ги дава.
//
// Механиката: заявката задава `app.tenant_id` за своята ТРАНЗАКЦИЯ, а
// политиките сравняват с него. `SET LOCAL` е задължителен — обикновеното `SET`
// би останало върху връзката и следващият потребител, взел я от пула, би
// наследил чужд обхват.
//
// ЧЕСТНО ЗА ОБХВАТА. Prisma не връзва връзка за цялата заявка на приложението,
// затова стойността не може да се зададе „веднъж на HTTP заявка" — само в
// транзакция. Затова политиките са ПРОПУСКЛИВИ, когато обхват изобщо не е
// зададен: иначе всяка заявка извън `conRls` би връщала нула редове и
// приложението просто не би работило. Тоест RLS тук пази пътищата, които
// заявяват обхват (`conRls`), а не замества приложния филтър.

import { prisma } from "@/lib/prisma";
import type { Sessione } from "@/lib/auth";
import type { Prisma } from "@prisma/client";

/** Таблиците с `tenantId`, върху които важат политиките. */
export const TABELLE_CON_TENANT = [
  "dati_azienda",
  "users",
  "audit_log",
  "impianti",
  "allegati",
  "verifiche_impianti",
  "scadenze_impianti",
  "assegnazioni_tecnici",
  "condomini",
  "amministratori",
  "dipendenti",
  "automezzi",
  "cottimisti",
  "squadre",
  "articoli_magazzino",
  "movimenti_magazzino",
  "preventivi",
  "contratti",
  "ordini_lavoro",
  "rapportini",
  "materiali_rapportino",
  "fatture",
  "pagamenti",
  "solleciti",
  "notifiche_sdi",
  "contatori_sdi",
  "ddt",
  "documenti",
  "api_keys",
  "webhooks",
  "webhook_consegne",
  "notifiche",
  "chiamate",
  "turni_reperibilita",
  "analisi_rischi",
  "fornitori",
  "ordini_fornitore",
  "righe_ordine_fornitore",
  "distinte_riba",
  "effetti_riba",
  "giacenze_automezzo",
  "integrazioni_rilievi",
] as const;

/** Обхватът на MASTER: вижда всички фирми на инсталацията. */
export const OBHVAT_TUTTI = "*";
/** Обхватът на еднофирмената инсталация (`tenantId IS NULL`). */
export const OBHVAT_NULLO = "-";

/**
 * Стойността на `app.tenant_id` за дадена сесия.
 *
 * MASTER е върхът на администрацията — за него се задава `*`. Това е СЪЗНАТЕЛНА
 * вратичка, без която управлението на цялата инсталация е невъзможно; и точно затова
 * действията на MASTER си остават в одита като всички останали.
 */
export function obhvatRls(s: Sessione): string {
  if (s.ruolo === "MASTER") return OBHVAT_TUTTI;
  return s.tenantId ?? OBHVAT_NULLO;
}

/** Изпълнява `fn` в транзакция с наложен обхват по фирма. */
export async function conRls<T>(
  s: Sessione,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // Параметризирано: стойността идва от подписан токен, но правилото „никога
    // конкатенация в SQL" не се нарушава заради това.
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${obhvatRls(s)}, true)`;
    return fn(tx);
  });
}

/**
 * Ролята на приложението не бива да е суперпотребител.
 *
 * Суперпотребителят (както и `BYPASSRLS`) заобикаля политиките БЕЗУСЛОВНО —
 * дори при `FORCE ROW LEVEL SECURITY`. Тоест целият слой би бил украса, без
 * нищо в лога да го подскаже. Затова проверката е явна и се вижда в здравния
 * маршрут.
 */
export interface EsitoRls {
  attiva: boolean;
  motivo?: string;
}

/**
 * Кеш на проверката за RLS.
 *
 * ДВЕ ЗАЯВКИ, ДВЕ ПОВИКВАЩИ, ВСЕКИ 30 s. `/api/metrics` (scrape на 30 s) и
 * `/api/readyz` (probe на 60 s) питаха базата ВСЕКИ ПЪТ — а отговорът се мени
 * само при миграция или при смяна на ролята, тоест веднъж на разгръщане.
 * Заедно с останалите показатели скрейпът държеше 6 от 10 връзки в пула и се
 * състезаваше с истинския трафик точно когато системата е натоварена.
 *
 * Пет минути: смяна на ролята изплува най-късно за пет минути, а това е
 * състояние, което се проверява при разгръщане, не в реално време.
 */
let cacheRls: { esito: EsitoRls; scadenza: number } | null = null;
const TTL_RLS_MS = 5 * 60_000;

/** Само за тестовете: следващото повикване пак пита базата. */
export function azzeraCacheRls(): void {
  cacheRls = null;
}

export async function rlsAttiva(): Promise<EsitoRls> {
  const ora = Date.now();
  if (cacheRls && cacheRls.scadenza > ora) return cacheRls.esito;
  const esito = await misuraRls();
  cacheRls = { esito, scadenza: ora + TTL_RLS_MS };
  return esito;
}

async function misuraRls(): Promise<EsitoRls> {
  const [r] = await prisma.$queryRaw<{ super: boolean; bypass: boolean }[]>`
    SELECT
      r.rolsuper       AS "super",
      r.rolbypassrls   AS "bypass"
    FROM pg_roles r
    WHERE r.rolname = current_user
  `;
  if (!r) return { attiva: false, motivo: "ruolo applicativo non trovato" };
  // ПОКРИТИЕТО СЕ СВЕРЯВА СРЕЩУ СПИСЪКА, не срещу нула. `count(*) > 0` не
  // доказва нищо: една нова таблица, пусната без политика, минава незабелязано
  // — а точно тя е дупката в изолацията между фирмите. Тук се пита кои от
  // ИЗРИЧНО изброените таблици нямат политика, и те се назовават.
  const scoperte = await prisma.$queryRaw<{ t: string }[]>`
    SELECT x.tabella AS t
    FROM unnest(${[...TABELLE_CON_TENANT]}::text[]) AS x(tabella)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.policyname = 'tenant_isolation'
        AND p.tablename = x.tabella
        -- СХЕМАТА Е ЧАСТ ОТ ТЪЖДЕСТВОТО. Без този ред съименник в друга схема
        -- (altro.fatture с политика tenant_isolation) маскира ЛИПСВАЩАТА
        -- политика в public — тоест гардът, добавен точно за да лови таблица
        -- без политика, рапортува „активна“ за незащитена таблица.
        AND p.schemaname = 'public'
    )
  `;
  if (scoperte.length)
    return {
      attiva: false,
      motivo: `policy tenant_isolation assente su: ${scoperte.map((x) => x.t).join(", ")}`,
    };
  if (r.super)
    return { attiva: false, motivo: "il ruolo applicativo è superuser" };
  if (r.bypass)
    return { attiva: false, motivo: "il ruolo applicativo ha BYPASSRLS" };
  return { attiva: true };
}

/**
 * Уникалните индекси, които трябва да отказват дубликат и при `tenantId` NULL.
 *
 * ЗАЩО Е ТУК, ДО RLS. И двете са структурни гаранции на базата, които Prisma
 * не вижда: схемата не може да изрази `NULLS NOT DISTINCT`, а `prisma db push`
 * вдига индекса без него — и тогава `conNumero` мълчаливо дава един и същ
 * номер на фактура на две едновременни заявки (миграция
 * `20260925090000_unici_nulls_not_distinct`). Затова, както при политиките,
 * гейтът на изданието проверява, че защитата е РЕАЛНО налице.
 */
export const INDICI_UNICI_PER_AZIENDA = [
  "articoli_magazzino_tenantId_codice_key",
  "automezzi_tenantId_targa_key",
  "chiamate_tenantId_numero_key",
  "contatori_sdi_tenantId_key",
  "contratti_tenantId_numero_key",
  "dati_azienda_tenantId_key",
  "ddt_tenantId_numero_key",
  "distinte_riba_tenantId_numero_key",
  "fatture_tenantId_numero_key",
  "integrazioni_rilievi_tenantId_key",
  "impianti_tenantId_matricola_key",
  "notifiche_tenantId_chiave_destinatario_key",
  "ordini_fornitore_tenantId_numero_key",
  "ordini_lavoro_tenantId_numero_key",
  "preventivi_tenantId_numero_key",
  "preventivi_tenantId_rilieviId_key",
  "rapportini_tenantId_numero_key",
] as const;

let cacheUnicita: { esito: EsitoRls; scadenza: number } | null = null;

/** Само за тестовете: следващото повикване пак пита базата. */
export function azzeraCacheUnicita(): void {
  cacheUnicita = null;
}

/**
 * Налице ли е `NULLS NOT DISTINCT` на всеки от изброените индекси.
 *
 * Кешира се като RLS — отговорът се мени само при миграция.
 */
export async function unicitaAttiva(): Promise<EsitoRls> {
  const ora = Date.now();
  if (cacheUnicita && cacheUnicita.scadenza > ora) return cacheUnicita.esito;
  // Сверява се СРЕЩУ СПИСЪКА, както покритието на RLS: липсващ индекс или
  // индекс без защитата се назовава по име, не се брои.
  const mancanti = await prisma.$queryRaw<{ i: string }[]>`
    SELECT x.indice AS i
    FROM unnest(${[...INDICI_UNICI_PER_AZIENDA]}::text[]) AS x(indice)
    WHERE NOT EXISTS (
      SELECT 1
      FROM pg_index ix
      JOIN pg_class c ON c.oid = ix.indexrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = x.indice
        AND n.nspname = 'public'
        AND ix.indisunique
        AND ix.indnullsnotdistinct
    )
  `;
  const esito: EsitoRls = mancanti.length
    ? {
        attiva: false,
        motivo: `NULLS NOT DISTINCT assente su: ${mancanti.map((x) => x.i).join(", ")}`,
      }
    : { attiva: true };
  cacheUnicita = { esito, scadenza: ora + TTL_RLS_MS };
  return esito;
}

/** SQL-ът, който включва политиките. Ползва се и от миграцията, и от теста. */
export function sqlAbilitaRls(): string {
  const parti: string[] = [];
  for (const t of TABELLE_CON_TENANT) {
    parti.push(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY;`);
    parti.push(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY;`);
    parti.push(`DROP POLICY IF EXISTS tenant_isolation ON "${t}";`);
    // Три неща в едно условие:
    //
    //  • празно/незададено ('') — обхват не е поискан, политиката пропуска;
    //    приложният филтър остава единствената линия (виж бележката горе);
    //  • '*' — MASTER, цялата инсталация;
    //  • иначе се сравнява с `tenantId`, като '-' означава NULL обхват.
    //
    // `IS NOT DISTINCT FROM` вместо `=`: NULL = NULL е NULL в SQL, а точно
    // NULL е обхватът на еднофирмената инсталация — с обикновено равенство
    // политиката би скрила всичко при най-честия случай.
    //
    // ДВЕТЕ НЕЩА, КОИТО ПРАВЯТ ПОЛИТИКАТА БЕЗВРЕДНА ЗА ПРОИЗВОДИТЕЛНОСТТА.
    //
    // 1. ОБВИВАНЕ В ПОДЗАЯВКА. `current_setting()` е STABLE, но планировчикът
    //    не знае стойността ѝ при планиране и слага селективност по
    //    подразбиране. Обвита в `(SELECT …)`, тя става InitPlan: смята се
    //    ВЕДНЪЖ и се третира като константа при оценката.
    //
    //    Измерено на 50 000 фактури: при филтър по статус планировчикът
    //    очакваше 80 реда, а имаше 10 000 — и заради това избираше
    //    ПОСЛЕДОВАТЕЛНО СКАНИРАНЕ пред индекса. Тоест политиката за СИГУРНОСТ
    //    мълчаливо разваляше плана на всяка заявка по таблиците с изолация.
    //    С подзаявката: 24,3 ms → 0,15 ms и оценка 4042 срещу 4000 реални.
    //
    // 2. ПРИВЕЖДА СЕ НАСТРОЙКАТА, НЕ КОЛОНАТА — и това не е стилистика.
    //
    //    Привеждането на КОЛОНАТА изхвърля статистиката ѝ: Postgres пази
    //    хистограма за `tenantId` като uuid, не като текст. Сега привеждаме
    //    стойността на настройката и колоната запазва статистиката си.
    //
    // Трите `nullif` махат сентинелите ПРЕДИ привеждането:
    // SQL не гарантира че `OR` къса отляво, тоест втората страна може да бъде
    // сметната и когато първата е истина — а `''::uuid` би хвърлило грешка.
    //
    // Таблицата на истинност е ДОСЛОВНО същата. При обхват `''`/`'*'` втората
    // страна вече дава NULL вместо винаги-лъжа, но първата страна и без това е
    // истина, тоест изходът на `OR` не се мени. При `'-'` и при истински uuid
    // поведението е непроменено.
    const conditione = `(
    coalesce((SELECT current_setting('app.tenant_id', true)), '') IN ('', '${OBHVAT_TUTTI}')
    OR "tenantId" IS NOT DISTINCT FROM (SELECT nullif(nullif(nullif(current_setting('app.tenant_id', true), '${OBHVAT_NULLO}'), ''), '${OBHVAT_TUTTI}')::uuid)
  )`;
    parti.push(
      `CREATE POLICY tenant_isolation ON "${t}"\n  USING ${conditione}\n  WITH CHECK ${conditione};`,
    );
  }
  return parti.join("\n");
}
