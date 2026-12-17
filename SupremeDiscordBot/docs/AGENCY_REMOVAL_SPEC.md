# Спец 3.18.0 — Agency се маха изцяло, местата стават White-label

**Искане на собственика (17.12.2026):** „I want us to totally remove the agency seats, the servers
that have agency seat now should be moved to white label premium.“

**Решения на собственика (17.12.2026, дословно от въпросите):**

| # | Въпрос | Отговор |
|---|---|---|
| а | Кой плаща за преместените сървъри и докога | „Free 30+ days, then Discord (Recommended)“ — White-label безплатно до по-късното от: края на платеното от агенцията или 30 дни след деплоя; после White-label през Discord (€9.99/мес) или Free с обичайните 30 дни за експорт |
| б | Кой спира подновяването на Agency абонаментите в Stripe | „Code does it on deploy (Recommended)“ — еднократна стъпка, cancel at period end, одит, грешка спира деплоя; кодът никога не връща пари и никога не таксува |
| в | Старите Agency данни | „Delete all of it on deploy“ — таблицата `agencies` и редовете в `payment_logs` с `agencyId` се трият (фактурите остават в Stripe) |
| г | Ръчно създадени (подарени) агенции | „Same rule as paid seats“ — безплатно 30 дни след деплоя, после Discord или Free |

Карта на всички засегнати места: workflow `agency-removal-map` (5 агента: Кодаджията, Продавача,
Дискорджията, Качествения, Правния Разбирач), 17.12.2026. Ядро по `tools/agents/core-map.mjs`:
пари + схема → тестове първо, собственикът чете тестовете преди сливането.

## Дизайн в едно изречение

Всеки сървър с място в жива агенция получава **отделен** безплатен White-label грант
(`grantPlan`, `grantUntil`) — независим от собствения му абонамент, — след което агенциите, връзката
и агенционните плащания изчезват от схемата и кода.

**Защо отделни колони, а не `plan`/`accessUntil`** (трима агенти стигнаха до това независимо):
- `plan='whitelabel'` + `planSource='manual'` се презаписва от покупка през Discord
  (`discordEntitlements.js:149-156`), а при край на тази покупка `revokeServer` пише `plan='free'`
  (`:254-256`) — подаръкът изчезва тихо.
- `accessUntil`/`gracePlan` се зануляват или презаписват от отмяна, refund, dispute, checkout и
  админ действия (`stripe.js:676-677, 1031-1032, 1351, 1443`; `admin.js:815-816, 945-946`). Сървър,
  който освен мястото има и собствен абонамент, би загубил гранта.
- Агенцията и днес е **втори, независим** източник на права (`premium.js:458-461`). Грантът е
  неговият точен наследник — само с крайна дата и без таблица.

## Критерии за приемане

### А. Деплой: спиране на Stripe абонаментите (преди миграцията)

`backend/scripts/agency-sunset.mjs` се пуска от `docker-entrypoint.sh` **преди**
`npx prisma migrate deploy`. Експортира `runAgencySunset({ prisma, stripe, log })` за тестове.
Работи със суров SQL (`$queryRaw`/`$executeRaw`), защото новият Prisma клиент вече няма модел `Agency`.

- **А1** Таблица `agencies` няма (`to_regclass('public.agencies') IS NULL`) → нищо не прави, изход 0.
  Така всеки следващ рестарт на контейнера е празен ход.
- **А2** Избира агенциите с `planSource='stripe'` и `stripeSubscriptionId IS NOT NULL`. Няма такива →
  изход 0, без Stripe.
- **А3** Има такива, но липсва `STRIPE_SECRET_KEY` → изход ≠ 0 и нищо не е пипнато. Съобщението
  казва колко абонамента не могат да бъдат спрени и че миграцията нарочно не тръгва.
- **А4** За всеки абонамент: `subscriptions.retrieve`.
  - статус `canceled` или `incomplete_expired` → без update;
  - `cancel_at_period_end` вече е `true` → без update;
  - иначе `subscriptions.update(id, { cancel_at_period_end: true }, { idempotencyKey: "agency-sunset-<id>" })`.
    Параметрите са константни между пусканията (Stripe връща грешка при същия ключ с други параметри).
- **А5** Платено-до = `paidThroughFromSubscription(абонамента след update)`. Функцията се изнася от
  `routes/stripe.js` в `lib/stripePaidThrough.js` без промяна в логиката; `stripe.js` я внася оттам.
  `agencies."accessUntil" = GREATEST(COALESCE("accessUntil", '-infinity'), платено-до)`. По-ранна дата
  никога не замества по-късна. При статус `past_due`, `unpaid` или `incomplete` текущият период
  **не е платен** → платено-до = сега (миграцията пак дава поне 30 дни).
- **А6** Одит ред за всеки абонамент: `action='AGENCY_SUNSET_SCHEDULED'`, `actorTag='SYSTEM_AGENCY_SUNSET'`,
  `targetId=<agencyId>`, `metadata={ agencyId, subscriptionId, status, paidThrough, alreadyEnding }`.
- **А7** Грешка за един абонамент не спира останалите. Накрая: има ли поне една грешка → изход ≠ 0,
  списък на неуспешните абонаменти, миграцията не тръгва (`set -e` в entrypoint-а).
- **А8** Повторно пускане е безопасно: вече насрочен абонамент не се пипа второ, одит редът казва
  `alreadyEnding: true`.
- **А9** Кодът **никога** не прави refund, не таксува и не отменя веднага в тази стъпка.

### Б. Миграция `v65_agency_removal` (една транзакция)

- **Б1** Нови nullable колони в `servers`: `grantPlan TEXT`, `grantUntil TIMESTAMP(3)`,
  `grantReason TEXT`, `grantRef TEXT` (`ADD COLUMN IF NOT EXISTS`).
- **Б2** За всеки сървър с `agencyId` към **жива** агенция (`active = true` ИЛИ `"accessUntil" > NOW()`):
  - `grantPlan = 'whitelabel'`;
  - `grantUntil = GREATEST(COALESCE(a."accessUntil", NOW()), NOW() + INTERVAL '30 days')`. Ръчната
    (подарена) агенция няма платено-до → 30 дни (решение г);
  - `grantReason = 'agency_ended'`;
  - `grantRef = a."stripeSubscriptionId"`. NULL при ръчна. Нужен е за спор или refund след деплоя:
    таблицата вече я няма, а собственикът трябва да знае кои сървъри е покривал абонаментът;
  - `isPremium = true` изрично. Покрити редове може да са с `false` след тих провал на синхрона
    (`premiumSync.test.js:164-168`). Без него метлата анонимизира тикетите им (`dataRetention.js:59-75`).
- **Б3** Собствените колони на сървъра **не се пипат**: `plan`, `planSource`, `billingInterval`,
  `stripe*`, `discord*`, `accessUntil`, `gracePlan`, `archiveRetentionDays`.
- **Б4** Сървър, вързан за мъртва агенция (неактивна, `accessUntil` в миналото или NULL), не получава
  грант. Губи само връзката.
- **Б5** Остатъчни низове: `plan` или `gracePlan` в (`'agency5'`, `'agency10'`) → `'whitelabel'`
  (същият ранг на правата). Не трябва да ги има, но не е доказано, че липсват. Така никой не пада
  тихо на Free (`planConfig` праща непознат план във Free).
- **Б6** Одит ред за всеки преместен сървър: `action='AGENCY_SEAT_MOVED'`, `actorTag='SYSTEM_MIGRATION'`,
  `serverId`, `targetId=<serverId>`, `metadata={ agencyId, agencyPlan, agencySource, grantUntil }`.
- **Б7** `DELETE FROM payment_logs WHERE "agencyId" IS NOT NULL` (решение в). После се махат FK,
  индексът и колоната `payment_logs."agencyId"`.
- **Б8** Махат се FK, индексът и колоната `servers."agencyId"`, после `DROP TABLE agencies`.
- **Б9** `audit_logs` **не се трият**, включително `WITHDRAWAL_CONSENT` от агенционния checkout
  (доказателство за съгласие на потребителя, `agency.js:100-108`).
- **Б10** Миграцията е съвместима с `IF EXISTS`/`IF NOT EXISTS`, за да може интеграционният тест да
  изгради състоянието преди v65 и да я пусне върху него. След нея `prisma migrate diff` срещу
  `schema.prisma` е празен (проверката в entrypoint-а).

### В. Права (`lib/premium.js` и всички четци)

Грантът е **активен** ⇔ `grantPlan IS NOT NULL` И `grantUntil > now`.

- **В1** `getServerTier`: активен грант → `paidPlan = higherPlan(paidPlan, grantPlan)`. Сървър с
  `plan='free'` и активен грант → `whitelabel`, `hasWhiteLabel: true`. Изтекъл грант → нищо.
  Собствен `premium` + грант → `whitelabel`.
- **В2** `effectivePremiumWhere` включва активния грант. `effectiveFreeWhere` го изключва.
- **В3** `syncServerPaidFlag`: активен грант ⇒ `isPremium = true`, а ретенцията не се реже на 30.
- **В4** `routes/servers.js` (списъкът на сървърите): `effectivePremium` отчита гранта.
- **В5** Нищо от агенцията не остава в четците: `getServerTier`, `syncServerPaidFlag`,
  `effective*Where`, `servers.js`, `billing.js`, `admin.js`, `dsr.js`, `gdpr.js` не споменават
  `agency`/`agencyId`.
- **В6** Покупка, отмяна, refund, dispute по собствения абонамент (Discord или Stripe) и админските
  `/premium` и `/plan` **не пипат** `grant*`. **Изключение:** админско „отнеми Premium“
  (`PATCH /api/admin/servers/:id/premium`, `enabled:false`) изрично чисти и гранта — отнемането е
  по-силно от подаръка. Одитът казва `grantCleared: true`.
- **В7** Белият бот на преместен сървър работи без прекъсване: `GET /bot/server/:id/token` и
  `GET /bot/servers/with-custom-tokens` минават през `getServerTier().hasWhiteLabel`, а той е `true`
  през гранта.

### Г. Изтичане на гранта (`jobs/dunning.js`)

- **Г1** Сървърите с `grantPlan IS NOT NULL` и `grantUntil <= startedAt` (до 500 на пускане):
  `grantPlan/grantReason/grantRef = NULL`. `grantUntil` остава като история, по примера на `accessUntil`.
  `paidAccessEndedAt = GREATEST(paidAccessEndedAt, grantUntil)` — това е котвата на 30-дневния прозорец
  за експорт (`exportAnchor`). След това `syncServerPaidFlag` в същата транзакция.
- **Г2** Одит `WHITELABEL_GRANT_EXPIRED` (`actorTag='SYSTEM_DUNNING_JOB'`,
  `metadata={ grantUntil, grantReason, grantRef }`).
- **Г3** `result.grantExpired` брои изтеклите. Ако е > 0, `reconcileWhitelabel()` се вика веднъж и
  белите ботове на сървърите без друг White-label спират.
- **Г4** Сървър със собствен White-label (Discord) остава White-label след изтичането. Сървър без
  собствен план пада на Free и `inExportWindow` е `true` още 30 дни.
- **Г5** Агенционните части на dunning изчезват: past_due деактивация и изтичане на агенционен гратис.

### Д. Stripe webhook след махането (`lib/legacyAgency.js` + `routes/stripe.js`)

Агенционните клонове в `stripe.js` се махат. На тяхно място има тесен **легаси пазач**, който не
дава и не отнема права, а само спира таксуване, записва и алармира.

- **Д1** Разпознаване:
  - `isLegacyAgencySubscription(sub)`: `sub.metadata.kind === "agency"`;
  - `isLegacyAgencyInvoice(invoice)`: `invoice.parent.subscription_details.metadata.kind === "agency"`;
  - `isLegacyAgencyCustomer(customer)`: `customer.metadata.agencyId` е непразен низ.
  - Агенционните абонаменти и клиенти са създавани само от агенционния checkout с тези метаданни
    (`agency.js:110-118, 128, 137`).
- **Д2** `invoice.paid` за агенционен абонамент:
  - `runOnce` с одит;
  - **никакъв** запис в `servers` или `payment_logs`;
  - `cancelSubscriptionNow(subId)`.
  - Покрито плащане: има одит ред `AGENCY_SUNSET_SCHEDULED` за този абонамент и
    `min(lines[].period.start) < paidThrough`. Резултат: одит `AGENCY_LEGACY_PAYMENT_COVERED`, без аларма.
  - Иначе: одит `AGENCY_LEGACY_PAYMENT_UNCOVERED` + `alertOwner`. Текстът казва, че има плащане без
    права и че refund-ът е в Stripe Dashboard. Кодът не връща пари (решение б).
- **Д3** `customer.subscription.updated|deleted`, `invoice.payment_failed`,
  `invoice.payment_action_required` за агенционен абонамент → само одит `AGENCY_LEGACY_EVENT`
  (`metadata={ type, subscriptionId, status }`), 200. Без ЛС към клиента, без права.
- **Д4** `checkout.session.completed` с `metadata.kind === "agency"` → одит + `alertOwner`, без права.
  Не може да се случи (checkout-ът е 410 от 3.3), но ако се случи, собственикът трябва да знае.
- **Д5** `charge.refunded` (пълен) и `charge.dispute.created`, когато нито един сървър няма този
  `stripeCustomerId`, а клиентът е агенционен:
  - всеки неотменен абонамент на клиента → `cancelSubscriptionNow`;
  - одит `AGENCY_LEGACY_REFUND` или `AGENCY_LEGACY_DISPUTE`
    (`metadata={ customerId, subscriptionIds, serversWithGrant: [...] }` — по `grantRef`);
  - `alertOwner`. Грантовете **не се пипат автоматично**; собственикът решава през админа (В6).
- **Д6** Сървърен абонамент (не агенционен) с цена от `STRIPE_PRICE_AGENCY*` (смяна през портала)
  → план `whitelabel`, не тихият резервен `premium` (`stripe.js:801`). Тези env остават само като
  легаси маркери в ценовата карта. Никога не дават `agency5`/`agency10`.
- **Д7** Нито един агенционен клон не прави `prisma.agency.*` (моделът го няма).

### Е. API, табло, бот, админ

- **Е1** `routes/agency.js` се трие. `/api/agency/*` не е монтиран (404).
- **Е2** `PLANS` и `AGENCY_PLANS`: няма `agency5`/`agency10`. `discordSkuMap` и `missingStripePrices`
  ги нямат. `DISCORD_SKU_AGENCY*` изчезва от кода и от `.env.example`.
- **Е3** Админ: `VALID_PLANS`/`MANUAL_PLANS` са само `free|premium|whitelabel`. Клонът, който създава
  ръчни агенции, е махнат. `activePaidSubscription` е без агенция.
  - Приход/MRR: без агенции и без `PLAN_PRICES_EUR.agency*`. Сървърите с активен грант са извън MRR в
    отделна кофа `excluded.transition` (брой + листова стойност по цената на White-label).
  - `/api/admin/billing` е без `agencies`; `fleet` и `fleet/bots` са без `agencyId`.
- **Е4** `GET /api/servers/:id` е без `agencyCovered/agencyPlan/agencySeatLimit/agencySeatsUsed`.
  `tier.plan` за преместен сървър е `whitelabel`.
- **Е5** `GET /api/billing/:serverId`:
  - без `agencyCovered/agencyOwnedByMe`;
  - ново поле `grant: { plan, until, reason } | null`, само при активен грант;
  - `source = "grant"`, когато няма друг собствен източник (discord/stripe/manual) и грантът е активен.
- **Е6** `GET /bot/server/:id` връща `grantPlan`, `grantUntil`, `grantReason`.
- **Е7** Бот `/premium status`: без „Agency seat“. При активен грант показва ред
  „Free White-label until <дата> — the Agency plan has ended“ на 8-те езика на бота.
- **Е8** Табло:
  - `PremiumPage` е без `AgencyManageCard` и без `PLAN_LABEL.agency*`. При `billing.grant` има ясен
    ред на 8-те езика „Free White-label until <дата> (your Agency plan has ended). After that, buy
    White-label in Discord to keep your bot.“ — без натиск, с честна дата;
  - `ServerCrest` е без агенционни етикети и брояч на местата;
  - `AdminPage` и `AdminOpsTabs` са без агенционни опции и без таблица „Legacy agencies“;
  - `api/index.js` е без агенционните функции.
- **Е9** i18n: ключовете `agency.*`, `crest.plan.agency5/10` и `crest.seats` изчезват от 8-те езика
  наведнъж (гейтът за паритет). FAQ `premium.faq.multiServerA` казва, че Agency е приключил и
  местата са станали White-label.
- **Е10** Публичният API (`publicApi.js`, `v1.js`) връща `plan: "whitelabel"` за преместените.
  Записва се в CHANGELOG като промяна в API-то.

### Ж. Текстове и документи

- **Ж1** Terms §5.3: Agency плановете са приключили на датата на релийза. Сървърите в тях получават
  White-label безплатно до по-късното от платеното и 30 дни след известието. После всеки сървър
  поотделно — през Discord. Абонаментите в Stripe са спрени в края на периода, без нови такси.
  Новият „Last updated“.
- **Ж2** EULA: дефиницията, 7.1, §8 и 8.4 са без „or Agency“.
  **18.7 „No Agency“ (правен термин) и „Carbon Stealth Agency“ в `index.html` остават.**
- **Ж3** Политиката, ROPA и DPA се проверяват за агенционни данни (картата: няма). Правни изводи —
  от Правния Разбирач, не правен съвет.
- **Ж4** Документи:
  - `docs/PRICING.md`, `docs/DISCORD_MONETIZATION.md`, `docs/PRODUCT_ROADMAP.md` (ред 62),
    `SupremeDiscordBot/CLAUDE.md`;
  - `.env.example`: `STRIPE_PRICE_AGENCY*` остават само като легаси маркери с обяснение,
    `DISCORD_SKU_AGENCY*` изчезват;
  - `scripts/stripe-setup.sh`: не създава агенционни продукти и не ги слага в портала;
  - `backend/scripts/backfill-paid-flag.mjs` е без агенция;
  - `frontend/scripts/prerender.mjs:338` и `mobile-proof.mjs` (фикстура с грант вместо `agency10`).
  - Историческите CHANGELOG записи и старите миграции не се пипат.
- **Ж5** `docs/NOTICE_3.18.0.md` е чернова за собственика:
  - заявка само за четене **преди** деплоя (кои агенции, места, собственици, Stripe клиенти, платено
    до), защото след деплоя данните ги няма;
  - имейл (EN) по очертанието на Правния Разбирач: какво свършва и кога, какво остава, кога свършва
    безплатният период, цени честно, право на прекратяване и refund за потребители, контакт;
  - юристът одобрява окончателния текст.
- **Ж6** `CHANGELOG.md` 3.18.0; версии backend/bot/frontend `3.18.0`.

### З. Гейтове (тестове)

- **З1** `agencyRemoved.test.js` (backend) гарантира, че в кода няма:
  - `agency5|agency10` като план;
  - `prisma.agency`, `tx.agency`, `agencyId` извън `lib/legacyAgency.js`, `scripts/agency-sunset.mjs`
    и миграциите;
  - `routes/agency.js` и `/api/agency`;
  - `model Agency` и `agencyId` в `schema.prisma`.
  - Същото за `bot/src` и `frontend/src`: без `AgencyManageCard`, `getMyAgency` и ключове `agency.`.
    Изключения: `EulaPage` 18.7 „No Agency“ и `index.html` (марката).
- **З2** `marketingTruth` хваща и „Agency“ като план в сайта, не само `Agency 5|10`.

## Интерфейси (договорът между тестовете и кода)

- `lib/premium.js`: `export function grantActive(server, now = new Date())`. `getServerTier` чете
  `grantPlan`, `grantUntil`.
- `lib/stripePaidThrough.js`: `export function paidThroughFromSubscription(sub)` — изнесена без
  промяна от `routes/stripe.js`.
- `scripts/agency-sunset.mjs`: `export async function runAgencySunset({ prisma, stripe, log = console, now = new Date() })`.
  - Връща `{ ok, tableMissing, results: [{ agencyId, subscriptionId, status, action, paidThrough }], errors: [{ agencyId, subscriptionId, message }] }`,
    където `action` е едно от `"scheduled" | "already-ending" | "ended"`.
  - `stripe === null` при агенции със Stripe абонамент → `ok:false`, грешката съдържа
    `STRIPE_SECRET_KEY`, нищо не е записано.
  - CLI частта се пуска само при пряко изпълнение (`import.meta.url`), с `process.exitCode = ok ? 0 : 1`.
- `lib/legacyAgency.js`: `isLegacyAgencySubscription(sub)`, `isLegacyAgencyInvoice(invoice)`,
  `isLegacyAgencyCustomer(customer)`.
- `jobs/dunning.js`: резултатът на `runDunningJob()` има `grantExpired`.
- `GET /api/billing/:serverId`: `grant: { plan, until, reason } | null`, `source: "grant"`.
- `GET /api/bot/server/:serverId` (монтиран на `/api/bot`): `grantPlan`, `grantUntil`, `grantReason`.

### Уточнения след тестовете (17.12.2026)

Тестовете заковаха форми, които спецът не казваше. Те са част от договора; кодът ги следва точно.

- **В2.** `effectivePremiumWhere` добавя в `OR` `{ grantPlan: { not: null }, grantUntil: { gt: now } }`.
  `effectiveFreeWhere` добавя в `AND` `{ OR: [{ grantPlan: null }, { grantUntil: null }, { grantUntil: { lte: now } }] }`.
- **Г1.** Метлата избира `where: { grantPlan: { not: null }, grantUntil: { lte: startedAt } }`, `take: 500`,
  `select` с `id, grantPlan, grantUntil, grantReason, grantRef, paidAccessEndedAt`. По една транзакция на
  сървър: `tx.server.update` → `tx.auditLog.create` → `syncServerPaidFlag(id, tx)`. Новият
  `paidAccessEndedAt` се смята в JS (по-късната от двете дати) и се подава готов.
- **Г2.** `metadata.grantUntil` е ISO низ. `grantRef` е `null` при ръчна агенция, не липсващ ключ.
  Актьорът е `SYSTEM_DUNNING_JOB`.
- **В6.** Админското отнемане зачиства и четирите колони на гранта (`grantUntil` също — тук не е
  изтичане, а отнемане). `grantCleared: true` в одита само когато е имало грант.
- **Е3.** `PATCH /api/admin/servers/:id/premium` и `/plan` с `agency5`/`agency10` → 400 (без тихо
  сваляне до premium). `excluded.transition = { count, listValue }` присъства винаги (и при 0).
  Сървър с активен грант И собствен активен Stripe абонамент се брои в MRR, не в `transition`.
- **А.** `to_regclass('public.agencies')` се чете през алиас (`AS`). Одитът се пише с `$executeRaw`
  и metadata като JSON низ с `::jsonb` (или обект). `paidThrough` в резултата и в одита е ISO низ или
  `Date`; при `canceled`/`incomplete_expired` е `null`, `accessUntil` не се пише, одит редът се пише.
  Абонамент, чийто `retrieve`/`update` гръмне, няма одит и няма запис на `accessUntil`. Скриптът не
  ползва `$transaction`.
- **Д1.** Предикатите връщат строго `true`/`false`. **Д4** одитът е `AGENCY_LEGACY_CHECKOUT`.
  **Д5** търси сървърите с `prisma.server.findMany({ where: { grantRef: { in: [...] } } })`, а
  абонаментите — със `stripe.subscriptions.list({ customer, status: "all" })`; `serversWithGrant` е
  масив от id-та на сървъри; `subscriptionIds` са всички абонаменти на клиента.
- **Б10.** Втори пуск на миграцията не пада, пази гранта и не дублира `AGENCY_SEAT_MOVED`.
  **Б2** — агенция с `active = false` и `accessUntil` в бъдещето също дава грант (буквата на Б2).
- **Е2.** В `.env.example` името `DISCORD_SKU_AGENCY` го няма никъде, и в коментар.
- **Е7/Е8.** Ключът е `premium.grantFreeUntil` и в бота (`{{date}}`, 8 езика, по `interaction.locale`),
  и в таблото (`{date}`, 8 езика). Английски в бота: „Free White-label until {{date}} — the Agency
  plan has ended.“ Таблото казва и „After that, buy White-label in Discord to keep your bot.“
  Датата в бота е Discord timestamp `<t:unix:D>`. Ботът сам не показва реда при изтекъл `grantUntil`.
- **З2.** `marketingTruth.test.js` се обновява заедно с кода: коментарът, че „Agency 5“ е легитимен в
  таблото, отпада. Редът „Multi-server / agency plan — No bundle“ в `growthContent.js` е верен и остава.

## К. Съответствие с Discord и GDPR (същият релийз 3.18.0)

Източник: одитът „напълно ли сме изрядни“ и картата на поправките (5 области, 33 проверени точки).

**Решения на собственика (17.12.2026):**
- имейлът от Discord остава и **започва да се ползва** за служебни известия (вариант Б), през доставчик в ЕС;
- Redis става само кеш, а старите му файлове се трият веднъж при деплоя;
- деплоят изхвърля веднъж всички входове в таблото;
- линковете към транскриптите се оповестяват **и** изтичат след 30 дни.

**Подразбирания (без въпрос, собственикът може да ги смени):**
- белият токен се трие 28 дни след края на правото;
- текстът на тикетите и отговорите се шифрова, бележките на нашия екип не;
- изходът трие нашето копие на Discord токените, без отмяна при Discord (поведението на отмяната не е проверено);
- round-robin дава тикети само на хора с поддръжна роля;
- логовете пазят IP, но не браузъра и препращача;
- доставчикът на имейл е Brevo (Sendinblue SAS, Франция), както в linketto, liftcon и FiveM.

### К1. Белият токен (C1)

- **К1.1** Нова колона `servers.customBotIdleSince TIMESTAMP(3) NULL` (миграция v66).
- **К1.2** Нова задача `jobs/whitelabelToken.js` → `runWhitelabelTokenSweep({ now })`, в `scheduler.js` на
  `'50 3 * * *'` (след dunning, 45 3) с `jobHeartbeat`/`jobFail`.
  - Срок: `WHITELABEL_TOKEN_RETENTION_DAYS`, подразбиране 28, затиснат в [1, 30].
  - Обхожда сървърите с `customBotToken`, `customBotName` или `customBotAvatar` ≠ null, по 500 по `id`.
- **К1.3** „Без право“ = `!(await getServerTier(id)).hasWhiteLabel || botRemovedAt != null`.
  - Грешка от `getServerTier` → редът не се пипа, брои се в `errors`.
  - Спрян бот с право (`customBotPausedAt`) **не** е без право.
  - Активен грант от К/В (`grantUntil > now`) е право.
- **К1.4** Първо виждане без право → `customBotIdleSince = botRemovedAt ?? now`. Вече записан → остава по-ранният.
  Правото се върне преди срока → `customBotIdleSince = null`, токенът остава.
- **К1.5** Изтекъл срок (`idleSince <= now − дни`):
  - пак `getServerTier` точно преди записа (покупка в последния момент);
  - условен `updateMany` с `where { id, customBotIdleSince: { lte: cutoff } }` → null на `customBotToken`,
    `customBotName`, `customBotAvatar`, `customBotPausedAt`, `customBotIdleSince`;
  - одит `WHITELABEL_TOKEN_DESTROYED` (без токен и шифротекст);
  - след това `reconcileWhitelabel(serverId)`.
  - Втори пуск не променя нищо и не пише одит.
- **К1.6** `PATCH /api/servers/:id` с `customBotToken: ""` или `null` зачиства токена и **без** право на
  White-label (самообслужване). Непразен токен без право → 403 както досега.
- **К1.7** `dataRetention` (метлата за махнат бот) зачиства и петте `customBot*` колони (виж К16).

### К2. Текст на тикетите и кандидатурите в покой (C2)

- **К2.1** Нов `lib/textAtRest.js`:
  - `sealText(s)`:
    - `null`, `undefined` и `""` → без промяна;
    - иначе `"enc1:" + encrypt(String(s))` (`lib/crypto.js`, `ENCRYPTION_KEY`).
  - `openText(v)`:
    - `null`, `undefined` и `""` → без промяна;
    - `/^enc1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i` → `decrypt`; при грешка `null` и един ред в лога;
    - всичко друго е стар открит текст и се връща без промяна (и ако прилича на hex).
  - `isSealed(v)`.
  - `sealAnswers(obj)` → `"enc1:" + encrypt(JSON.stringify(obj))`.
  - `openAnswers(v)`: низ с `enc1:` → обект или `null`; обект (стар ред или маркерът ERASED) → без промяна.
  - Мапъри `openTicketMessages(ticket)`, `openTicket(ticket)`, `openApplication(row)`.
- **К2.2** Шифроват се:
  - `TicketMessage.content`, `originalContent` и всеки елемент на `attachments`;
  - `Application.answers` и `reviewNote`;
  - `Ticket.feedbackComment` и `closeReason`.
  - **Не** се шифроват `User.adminNote`, `blacklistReason` и `VerificationAttempt.answer`.
- **К2.3** Всеки запис минава през `seal*`. При редакция `originalContent` се взима от стария ред: отваря се и пак се
  запечатва. `content` се реже до 4000 знака **преди** запечатване.
- **К2.4** Всяко четене минава през мапъра, преди данните да стигнат до транскрипт, PDF, CSV, JSON отговор,
  публичния API, v1, GDPR износа или бота. Отговорът на `POST` за кандидатура връща подадения обект.
  Ботът не вижда разлика.
- **К2.5** Статичен гейт: в `backend/src` никой `res.json`/генератор не получава `messages`, `answers`,
  `feedbackComment`, `closeReason` или `reviewNote` направо от Prisma ред без мапъра. Записите
  в `ticketMessage.create`/`update` и в `application.create`/`update` минават през `seal*`.
- **К2.6** Грешен или липсващ ключ → текстът е `null`, шифротекстът **никога** не се сервира.
- **К2.7** Догонване на старите редове: `lib/atRestBackfill.js` → `runAtRestBackfill({ prisma, batch = 500 })`.
  - Пуска се като скрипт и като нощна задача `'30 4 * * *'`, докато не върне 0. **Не** е стъпка при старта.
  - Курсор по `id`.
  - Условен запис `where { id, <колона>: <старата стойност> }`, за да не се изгуби паралелна редакция.
  - `updatedAt` на `Ticket` и `Application` остава непроменен.
  - Брои `sealed`/`skipped`/`errors`; не пише текст в лога.
  - Втори пуск запечатва 0.

### К3. Админските отговори (C4)

- **К3.1** `PATCH /api/admin/servers/:id/premium`, `/plan` и `PATCH /api/admin/servers/:id` връщат
  `adminServerView(updated)`.
  - В тялото няма `customBotToken`, `stripeCustomerId`, `stripeSubscriptionId` и `grantRef`.
  - `icon` е във формата на `GET /api/admin/servers/:id`.
- **К3.2** Статичен гейт: в `routes/admin*.js` няма `res.json(<ред от server.update>)` без `adminServerView`.

### К4. Изход от таблото (CC1)

- **К4.1** При вход id-то на новия `Session` ред (OAuth токените) се пази в `req.session.oauthSessionId`.
- **К4.2** `POST /api/auth/logout` трие този ред **преди** `req.session.destroy`. Стара сесия без id → трият
  се всички `Session` редове на потребителя. Отговорът е `{ ok: true }` и при грешка на хранилището
  на express сесиите редът вече е изтрит.
- **К4.3** Текстът в политиката: „изтриват се при изход и при изтриване на акаунта“. Няма „revoked at Discord“.

### К5. Линкове към транскриптите (CC5, решение: оповестяване + 30 дни)

- **К5.1** Нова колона `tickets.archiveTokenExpiresAt TIMESTAMP(3) NULL`. Миграцията v66 дава на всеки
  съществуващ токен `CURRENT_TIMESTAMP + 30 дни`.
- **К5.2** `archiveTokenMatches(ticket, token, now = new Date())`:
  - `false`, когато `archiveTokenExpiresAt` е `null` или `<= now`;
  - същата 404 страница и в `/archive/ticket/:id`, и в `/api/tickets/archives/:id`;
  - двата маршрута четат колоната.
- **К5.3** `ensureArchiveToken(ticketId, existing, client)` при липсващ **или изтекъл** токен прави нов и записва
  `archiveTokenExpiresAt = now + 30 дни`. Валиден токен се връща без запис (той не се удължава).
  Сигнатурата остава. Ако подаденият `existing` е низ, функцията пак проверява срока.
- **К5.4** Списъкът с тикети в таблото (`GET /api/tickets/:serverId`) дава на екипа работещ линк. Изтекъл
  токен на затворен тикет се подменя с нов (ensure) и се връща новият URL. Валидните не се пипат.
- **К5.5** `ARCHIVE_LINK_DAYS = 30` е една константа в `lib/archiveToken.js`.

### К6. Redis само кеш (CC6, решение: кеш + еднократно триене)

- **К6.1** `docker-compose.yml`, услугата `redis`:
  - `--save ""` и `--appendonly no`, без `--appendonly yes`;
  - преди старта трие `/data/appendonlydir`, `/data/appendonly.aof` и `/data/dump.rdb`;
  - пуска сървъра пак през `docker-entrypoint.sh`, за да тръгне като потребителя `redis`;
  - паролата остава в средата, не в argv на compose.
  - Коментарът „appendonly пази състоянието“ се сменя.
- **К6.2** Формите в процес и броячите губят състоянието си при рестарт на Redis. Това е приемливо и се пише в
  политиката.

### К7. Sentry (решение: всички излизат веднъж)

- **К7.1** `backend/src/instrument.js`:
  - `Sentry.init` получава `dataCollection: { userInfo: false, cookies: false,
    httpHeaders: { request: false, response: false }, httpBodies: [], queryParams: false }`;
  - опциите се изнасят като `export function sentryOptions()`.
- **К7.2** `scrubEvent` (общ за `beforeSend` и `beforeSendTransaction`) трие:
  - от `request`: `data`, `cookies`, `query_string` и всички заглавки извън `content-type`,
    `content-length`, `accept`;
  - от `contexts.trace.data` и от всеки `span.data`: ключовете `http.query`, `url.query`,
    `http.user_agent`, `user_agent.original`, `http.request.body.data`, `http.request.header.*`,
    `http.response.header.*`.
- **К7.3** Тест с канарчета: транзакция и грешка с бисквитка, `authorization`, `x-bot-secret`, `x-api-key`, JSON
  тяло и `?q=` минават през опциите. В сериализирания резултат няма нито едно канарче.
- **К7.4** Миграцията v66 трие всички редове на `express_sessions` и на `sessions` (еднократен изход на всички).
  Собственикът трие старите събития в Sentry сам.

### К8. Логове на заявките (CC6)

- **К8.1** Backend в продукция: свой формат на morgan без `:referrer` и `:user-agent`. Пътят минава през
  `redactSecretParams`, както досега.
- **К8.2** `frontend/nginx.conf`: `supreme_noargs` без `$http_user_agent`.
- **К8.3** Политиката и ROPA описват реда: IP, време, метод, път, статус. Пазят се, докато логовете на услугата
  стигнат 30 MB (3 × 10 MB), после се презаписват. Броячите на Redis живеят до края на прозореца си.

### К9. Изходящи уебкуки (CC8)

- **К9.1** `url` се пази шифрован (`encrypt`) при `POST` и `PUT` (при `PUT` само ако е подаден).
  Доставката ползва `decryptSafe(hook.url)`. Стар открит ред пак се доставя.
  Ключова грешка → постоянен провал, шифротекстът никога не се ползва като адрес.
- **К9.2** `publicHook` маха `url` и дава `urlPreview`: произход + път с маскиран последен сегмент, напр.
  `https://discord.com/api/webhooks/123…/••••`.
  - `PUT` без `url` пази стария.
  - Таблото показва `urlPreview`, а полето за редакция започва празно.

### К10. Round-robin само към екипа (C10)

- **К10.1** `pickNextAssignee(serverId, botToken, { supportRoleIds })`. Ролите идват от панела или от
  `normalizeTicketSettings(form.ticketSettings).supportRoleIds`.
- **К10.2** Член без поддръжна роля на този панел или форма се прескача:
  - няма `TICKET_ASSIGNED`;
  - няма ЛС;
  - няма User запис.
  - Без зададени роли поведението е днешното (член и не бот).
  - Счетоводството на индекса (`roundRobin.js:95-105`) не се мени.
- **К10.3** Таблото до списъка казва, че получават тикети само хора с поддръжна роля (8 езика).

### К11. ЛС само с цел (TP6)

- **К11.1** `lib/dmPurposes.js` е замразена карта `{ PAYMENT_FAILED, PREMIUM_OFF_DUNNING, SCA_REQUIRED, SLA_BREACH,
  SECURITY_ALERT }`, всяка с `recipient: 'server_owner' | 'ticket_assignee_or_owner' | 'main_owner'`.
- **К11.2** `dmUser(userId, embed, { purpose, serverId, ticketId })`:
  - без цел или с непозната → `{ ok:false, reason:'dm_purpose_not_allowed' }`, без `notifyBot`;
  - грешен получател → `{ ok:false, reason:'dm_recipient_mismatch' }`;
  - `userId` минава през `/^\d{17,20}$/`.
- **К11.3** Ботът (`/internal/dm-user`) приема само същите пет цели (паритетен тест между пакетите), snowflake и
  размери на embed-а (title ≤ 256, description ≤ 4096, полета ≤ 25). Иначе → 400.
- **К11.4** Статичен гейт в backend: брой `dmUser(` и `notifyBot("DM_USER"` по файл срещу списък с причина.

### К12. Бюджетът от 3 секунди (CC2)

- **К12.1** Едно взаимодействие има **един** бюджет преди първия отговор: ≤ 2000 ms общо за всички стъпки.
  Бутон на панел чака черния списък и панела **заедно** под една граница, а не две по 2 s.
- **К12.2** Проверките за екип (`isStaffMember`) са под граница 1800 ms.
  - При изтичане отговорът е ефимерен „бавно, опитай пак“ (затворено при съмнение).
  - Кешът се попълва във фона.
  - Двете контекстни менюта, които и без това правят ефимерен `deferReply`, го правят **преди** проверката.
- **К12.3** Черният списък остава отворен при изтичане, както досега.

### К13. User-Agent към Discord (CC3)

- **К13.1** `lib/discordHttp.js`:
  - `DISCORD_USER_AGENT = "DiscordBot (<FRONTEND_URL или https://supremebot.carbonstealth.eu>, <версия от package.json>)"`;
  - `discordAxios` (axios инстанция с тази заглавка).
- **К13.2** Всички заявки на backend към `discord.com` минават през `discordAxios`:
  - `discordRest.js`;
  - `middleware/auth.js`;
  - `routes/auth.js`;
  - `supportInvite.js`.
  - Повторенията при 429 не се менят.

### К14. Stripe портал само за управление (C9-MO1)

- **К14.1** `lib/stripePortal.js` е единственото място с `billingPortal.sessions.create`. Всяка сесия носи
  `configuration`, което минава `isManageOnly()`:
  - `subscription_update.enabled === false`;
  - позволени са само `invoice_history`, `payment_method_update`, `subscription_cancel`, `customer_update`;
  - отказ в края на периода;
  - `metadata.marker = "supreme_manage_only_v1"`;
  - активна.
- **К14.2** Конфигурацията се намира или създава от кода и се кешира 15 минути.
  - Не може да се провери → `POST /api/stripe/portal/:serverId` → 503 `PORTAL_UNAVAILABLE`, без сесия, без кеш на грешката.
  - `STRIPE_PORTAL_CONFIGURATION_ID` вече не решава нищо.
- **К14.3** `scripts/stripe-setup.sh` няма `subscription_update][enabled]=true` и деактивира `supreme_v3_portal`.
- **К14.4** Порталът остава достъпен независимо от `BILLING_PROVIDER` (наследените клиенти винаги могат да
  отменят и да сменят карта).

### К15. Двойно плащане Discord + стар Stripe (C9)

- **К15.1** `hasLiveStripeSubscription(server)` в `lib/premium.js` = има `stripeSubscriptionId` и `stripeStatus` е в
  `LIVE_OWN_SUB_STATUSES`. Ползват го checkout пазачът и `grantEntitlement`.
- **К15.2** Мъртъв Stripe (`unpaid`, `paused`, `incomplete_expired`, `canceled`, `refunded`, `disputed`) не спира
  Discord правото. То се дава с `planSource "discord"`.
- **К15.3** Жив Stripe + Discord покупка → правото не се сменя:
  - точно един одит `DISCORD_GRANT_BLOCKED_STRIPE` на право на ден;
  - `alertOwner` само при нов ред;
  - `GET /api/billing/:serverId` връща `conflict` 26 часа;
  - таблото показва предупреждение (8 езика).
- **К15.4** `customer.subscription.updated` с активен статус на сървър, който е на Discord, не връща
  `planSource "stripe"` и вдига същата аларма.

### К16. Метла при махнат бот и изтриване на акаунт (TP3, PL5)

- **К16.1** Чистката на махнат и неплатен сървър (`dataRetention.js`) трие и `apiKey` редовете му и зачиства
  `customBotToken`, `customBotName`, `customBotAvatar`, `roundRobinStaffIds`, `welcomerMessage`,
  `welcomerDmMessage`. Платен, пробен и сървър в прозореца за износ не се пипат.
- **К16.2** Изтриването на акаунт (`eraseDiscordUser`, и двата обхвата) зачиства белия токен, името и аватара на
  сървърите с `ownerId = uid`.
  - Брои се в `counts.ownedCustomBots` в `DSR_ERASED`.
  - Стъпката е в същата транзакция.
  - Сървър на друг собственик си пази токена.
- **К16.3** Отговорът на изтриването не казва „non-identifying“. Казва, че остава Discord ID-то, и какво остава
  за сървърите, които човекът притежава.

### К17. Имейл за служебни известия (C5, решение: вариант Б)

- **К17.1** `lib/mailer.js`:
  - `mailEnabled()` = има `BREVO_API_KEY` и валиден `MAIL_FROM`;
  - `sendMail({ to, subject, text })` → `POST https://api.brevo.com/v3/smtp/email`, заглавка `api-key`,
    таймаут 10 s, връща `{ ok, reason }`;
  - изключен → `{ ok:false, reason:'mail_disabled' }`, без мрежа;
  - не пише адрес, тема или текст в лога.
- **К17.2** `lib/customerNotice.js` → `sendCustomerNotice({ subject, text, audience, dryRun, actorId })`:
  - `audience` е `'paying_owners' | 'all_owners'`;
  - получатели са собствениците (`Server.ownerId`) с потвърден имейл, без дубли;
  - праща последователно;
  - връща `{ recipients, sent, failed, skippedNoEmail }`;
  - одит `CUSTOMER_NOTICE_SENT` с броя и темата, без адреси.
- **К17.3** `POST /api/admin/notices`:
  - пази го `requireMfa` + `stepUp`, само MAIN_OWNER;
  - Zod: `subject` 1–150, `text` 1–5000, `audience`, `dryRun`;
  - изключена поща → 503 `MAIL_DISABLED` (с `dryRun` броят пак се връща).
  - Карта в админ конзолата (таб Ops) с тема, текст, аудитория, „Преброй“ и „Изпрати“.
- **К17.4** Имейлът се пази само потвърден (днешното правило). Целта в кода и в текстовете е една:
  - промени в подизпълнителите (DPA 4.3);
  - инциденти със сигурността, които засягат данните (DPA 7.3, GDPR чл. 34);
  - съществени промени в Terms/EULA/DPA и в плановете.
  - Без маркетинг.
- **К17.5** Brevo влиза в Privacy §5 и DPA 4.2 като **планиран** подизпълнител. Пощата е изключена, докато
  собственикът не сложи ключа след 30-дневното известие по DPA 4.3.

### К18. Текстове (C3, C6, C7, C8, PL6, PL9, PL10, CC5, CC6, MO2, MO5, MO6, N1)

- **К18.1** Никъде в `frontend/src`, `bot/src`, `backend/src` и `legal/` (без CHANGELOG):
  - няма „non-identifying“ и преводите му;
  - няма „no longer linkable“;
  - няма „permitted limitation under Article 17(3)“.
  - Политиката изрежда какво пази Discord ID-то след всеки обхват (по `dsr.js` и схемата).
- **К18.2** Privacy §2 получава редове за:
  - интеграциите на оператора: уебкуки, API, износ; с Discord ID-тата, които носят; получателите не са наши
    подизпълнители и може да са извън ЕС;
  - логовете на заявките и броячите (К8).
- **К18.3** Privacy:
  - описва линка към транскрипта: отваря се без вход, къде го пуска ботът, че изтича след 30 дни, че екипът взима
    нов от таблото;
  - описва шифроването на текста (К2);
  - описва изтриването на токена (К1, 30 дни);
  - описва какво остава от сървъра след чистката (К16).
  - „Server configuration“ и „Custom bot token“ вече не са свързани с изтриване на акаунта, освен където
    `dsr.js` наистина го прави (К16.2).
- **К18.4** EULA:
  - срокът на транскриптите е изборът на оператора (Free 7/14/30, платено и 90/180/365/без срок), без
    „indefinitely“;
  - 7.4/7.7 не наричат нас продавач на Discord абонаментите;
  - 9.5/15.2 сочат таблото и `/privacy delete`.
- **К18.5** Terms §5.2 и EULA §7.1: цените в евро са **ориентировъчни**, а обвързващата цена е тази в Discord, в
  местна валута, с ДДС. Наследените Stripe цени остават точни.
- **К18.6** Каталогът на командите (3 копия + 14 превода) описва двата бутона на `/privacy delete`, без имейл.
  Нито един текст не праща човек към `/api/gdpr/*`. Всяка подсказка „отмени абонамента“ сочи Discord.
- **К18.7** `legal/breach-procedure.md`: известието към Discord важи на всяко ниво, когато са засегнати API данни.
- **К18.8** ROPA:
  - всеки срок цитира кода, който го налага, или казва „без автоматично изтриване“;
  - няма „30 days grace“ и „resolved + 90 days“;
  - нова дейност 22 (логове и броячи);
  - редът за имейла (К17).
- **К18.9** `DISCORD_COMPLIANCE.md`, `DISCORD_MONETIZATION.md`, `PRICING.md` и коментарът в `lib/billing.js`:
  - няма „паритет по конструкция“ без изключението за стария Stripe и К14;
  - датата „11.09.2026“ на Developer Policy е махната (непотвърдена).
- **К18.10** Privacy §13 няма „constitutes acceptance“.
  - Промените в EULA и Terms влизат в известието от `NOTICE_3.18.0.md` с ≥ 14 дни.
  - Промените в DPA (имейл канал, Brevo, срокове) искат 30 дни по DPA 12.3 и 4.3. Те са за юриста.
- **К18.11** Новите текстове в таблото и в бота са на 8 езика (паритет на ключовете).
  - Правните низове ги превежда Преводача.
  - Носител на език ги преглежда (за собственика).

### К19. Миграция `v66_compliance` (след v65)

- `ALTER TABLE "servers" ADD COLUMN IF NOT EXISTS "customBotIdleSince" TIMESTAMP(3)`.
- `ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "archiveTokenExpiresAt" TIMESTAMP(3)`.
- `UPDATE "tickets" SET "archiveTokenExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '30 days'
  WHERE "archiveToken" IS NOT NULL AND "archiveTokenExpiresAt" IS NULL`.
- `DELETE FROM "express_sessions"` и `DELETE FROM "sessions"` (К7.4).
- `prisma migrate diff` след нея е празен. Проверява се и `scripts/schema-drift-extra-only.mjs`.

### К20. Гейтове

- Всяка точка К1–К18 има тест, който пада днес и минава след кода. Текстовете се пазят със статични тестове.
- Съществуващите гейтове остават:
  - `discordCompliance.test.js`;
  - `aiRemoved.test.js`;
  - i18n паритетът;
  - `marketingTruth`;
  - `reviewReadiness317` (`DM_ALLOWED`).

### Интерфейси К

- `lib/textAtRest.js`: `sealText`, `openText`, `isSealed`, `sealAnswers`, `openAnswers`, `openTicketMessages`,
  `openTicket`, `openApplication`.
- `lib/atRestBackfill.js`: `runAtRestBackfill({ prisma, batch })` → `{ sealed, skipped, errors }`.
- `jobs/whitelabelToken.js`: `runWhitelabelTokenSweep({ now })` → `{ marked, cleared, destroyed, errors }`.
- `lib/archiveToken.js`: `ARCHIVE_LINK_DAYS`, `archiveTokenMatches(ticket, token, now)`, `ensureArchiveToken(id, existing, client)`.
- `lib/dmPurposes.js`: `DM_PURPOSES`. `services/botNotifier.js`: `dmUser(userId, embed, { purpose, serverId, ticketId })`.
- `lib/discordHttp.js`: `DISCORD_USER_AGENT`, `discordAxios`.
- `lib/stripePortal.js`: `PORTAL_MARKER`, `isManageOnly(cfg)`, `ensureManageOnlyConfiguration(stripe)`,
  `createPortalSession(stripe, { customer, return_url })`, `PortalUnavailableError`.
- `lib/premium.js`: `hasLiveStripeSubscription(server)`.
- `lib/mailer.js`: `mailEnabled()`, `sendMail({ to, subject, text })`. `lib/customerNotice.js`: `sendCustomerNotice(...)`.
- `instrument.js`: `sentryOptions()`, `scrubEvent(event)`.
- `services/roundRobin.js`: `pickNextAssignee(serverId, botToken, { supportRoleIds })`.

## Ред на деплоя (един релийз)

1. Преди деплоя собственикът пуска заявката от `NOTICE_3.18.0.md` и пази изхода (данните изчезват).
2. `fetch-deploy.sh` → `autodeploy.sh` прави криптирания дъмп преди деплоя (3.17.1).
3. Backend контейнерът:
   - `agency-sunset.mjs` → грешка = контейнерът не тръгва, health пада, кодът се връща;
     миграцията не е пускана, данните са цели;
   - `prisma migrate deploy` (v65 в една транзакция);
   - проверка на схемата;
   - старт.
4. Ботът тръгва след здрав backend (`depends_on: service_healthy`). Белите ботове се вдигат през гранта.
5. Собственикът праща известието в деня на деплоя. Безплатният период е ≥ 30 дни от миграцията.

## Извън обхвата

- Връщане на пари от кода (решение б). Плащане без права води до аларма, а refund-ът се прави в Stripe.
- ЛС напомняне преди края на гранта (нов ЛС път е повече повърхност за прегледа в Discord). Датата се
  вижда в таблото, в `/premium` и в имейла.
- Съществуващи пропуски, които картата намери и не са от тази промяна: тих `break` за несъвпаднал
  Stripe клиент при сървърни събития, частичен refund и dispute won. Записват се, не се поправят тук.

## Остава за собственика / юриста

- Юрист: §10 като основание за край на план, „валиден до отмяна“, B2B и потребители, текстът на
  известието, 14-те дни за промяна на Terms (§16).
- Счетоводител: 7 или 10 години пазене на платежните записи (ЗСч чл. 12). Решение в е изтриване на
  нашите копия; оригиналните фактури остават в Stripe.
- Stripe Dashboard: конфигурацията на портала да няма агенционни продукти (`stripe-setup.sh:168-175`).
