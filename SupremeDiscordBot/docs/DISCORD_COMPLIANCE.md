# Discord Developer Terms & Policy — карта на съответствието (v3.4)

**Източници (сверени 27.12.2026 през help-center API-то на Discord — без промяна от предишната сверка):**
- Discord Developer Terms of Service — Effective July 8, 2024 · Last updated June 6, 2024 (статия 8562894815383, edited 2025-03-17)
- Discord Developer Policy — Effective July 8, 2024 · Last updated June 6, 2024 (статия 8563934450327, edited 2024-08-02). Сверявай на живо преди промяна на правилата
- Monetization: `docs/DISCORD_MONETIZATION.md` (Premium Apps FAQ, Monetization Terms, Paid Services Terms)

Този документ е **гейтван**: `backend/src/__tests__/discordCompliance.test.js` проверява,
че всяка автоматизируема точка по-долу е реално в кода/документите. Правните
изводи не са правен съвет — при съмнение сверявай първоизточника.

## A. Developer Terms §5 — User Privacy and Security

| Изискване (цитат) | Как го покриваме | Къде |
|---|---|---|
| §5(a) „provide and adhere to a privacy policy … clearly … what data you collect, how you use and share … and how users can request deletion" | Политика за поверителност на сайта с таблица на данните, подпроцесорите и правата; линкове в App Directory (Developer Portal → General Information → Terms/Privacy URL — **ръчно, собственикът**) | `frontend/src/pages/PrivacyPage.jsx` (`/privacy`), `/terms`, `index.html` footer |
| §5(b) „give users an easily accessible way to ask for their API Data to be modified and deleted" + „promptly delete … when the applicable user requests" | Три пътя: **`/privacy delete`** в Discord за ВСЕКИ потребител (без табло, потвърждение с бутон, обхват identity, охлаждане 10 min); таблото → Privacy settings (Art. 15/17 самообслужване); админ конзола → Compliance (обработка на заявка по имейл, обхват identity/full, одит `DSR_ERASED`). И в двата обхвата **транскриптите се регенерират** от анонимизираните съобщения — готовият HTML не пази стария подпис/текст; full маха и `reviewNote` | `bot/src/commands/privacy.js`, `backend/src/lib/dsr.js`, `backend/src/routes/gdpr.js`, `backend/src/routes/adminOps.js` |
| §5(b) „promptly delete the API Data when retaining it is no longer necessary" | Автоматична ретенция: срокът на транскриптите и текста на тикетите е избор на оператора — Free 7, 14 или 30 дни след затваряне (30 по подразбиране), платен план до 365 дни или без срок (покупката на Premium не сменя срока; „без срок“ се избира в Settings); нощната метла `archiveCleanup.js` изчаква 30-дневния прозорец за експорт след края на платения план; сървър без бота → лични данни след 30 дни; OAuth сесии по срок; snapshot на роли 180 дни; временна роля — до махането ѝ, най-много 30 дни след края ѝ; **опити за верификация 90 дни** | `backend/src/lib/archiveCleanup.js`, `backend/src/lib/premium.js` (`EXPORT_GRACE_DAYS`), `backend/src/jobs/dataRetention.js`, `services/scheduler.js` (`archive-cleanup`, `gdpr-retention`, `retention-weekly`, `session-cleanup`) |
| §5(b) „not share API Data with any third party" освен Service Provider / закон / изрично указание | Подпроцесори само с DPA/SCC: netcup (хостинг), Discord (доставка), Stripe (само заварени картови абонаменти), Sentry, Brevo (служебни имейли — само ако собственикът я включи); изходящите webhook-и са конфигурирани от самия оператор на сървъра | `legal/DPA.md` §4.2, `legal/ROPA.md`, `PrivacyPage` §5 |
| §5(c) „encryption of the data at rest" | Токени на бранд ботове, OAuth токени, TOTP тайни (вкл. чакащата в сесията), webhook тайни И **транскриптите на тикетите** (`archiveHtml`) и останалият текст от хора — съобщения в тикетите, коментар за обратна връзка, причина за затваряне, отговори и бележка по кандидатура (`lib/textAtRest.js`, формат `enc1:`), както и URL-ът на изходящия webhook (шифрован) — AES-256-GCM на ниво приложение (`lib/transcriptAtRest.js`; заварените редове ги запечатва нощна задача, `lib/atRestBackfill.js`, 04:30 — от 3.24.1 и преписите). Служебните бележки на екипа ни (`adminNote`, `blacklistReason`, `VerificationAttempt.answer`) не се шифроват — решение на собственика; шифроването на тома на базата при хостинга **не е потвърдено** (проверява собственикът; виж ROPA 1.11 — изразът „encrypted database volume“ е махнат) | `backend/src/lib/crypto.js`, `backend/src/lib/transcriptAtRest.js`, `backend/src/lib/textAtRest.js` |
| §5(c) „administrative, physical, and technical safeguards" | Втори фактор задължителен за staff + step-up на ВСЯКО пишещо админ действие; незадължителен IP allowlist за конзолата; известия до собственика при инциденти; стълба срещу налучкване; rate limits; сесии в Postgres с httpOnly/secure/sameSite; CSP; контейнери с `cap_drop: ALL`; секрети само на сървъра | `middleware/mfa.js`, `middleware/adminIpAllowlist.js`, `lib/securityAlerts.js`, `lib/bruteForce.js`, `index.js`, `frontend/nginx.conf`, `docker-compose.yml`, `SECURITY.md` |
| §5(c) „promptly notify us [Discord] … about any incidents of unauthorized access or use of any API Data" | Процедурата за пробив има изрична стъпка **„Уведоми Discord"** (Developer Support / dis.gd/contact) успоредно с КЗЛД (72 ч) и засегнатите | `legal/breach-procedure.md` Phase 3 |
| §3(b) developer credentials „solely with your Application … will not permit or enable any other Application to use them" + §12(a) Service Providers | White-label: клиентът е developer на СВОЕТО приложение, ние сме негов **Service Provider** — работим само по негово указание, пазим токена шифриран, спираме и изтриваме при край: нощната метла `jobs/whitelabelToken.js` унищожава шифрования токен, името и аватара до 28 дни след края на правото (3.19.0: докато правото е активно, махането на бота не трие токена; 28-дневен таван; `WHITELABEL_TOKEN_RETENTION_DAYS`, затиснат в 1–30); при изтриване на акаунт токенът се трие веднага (К16.2); EULA §8.6 го казва изрично | `frontend/src/pages/EulaPage.jsx` §8, `services/clientManager.js`, `backend/src/jobs/whitelabelToken.js` |
| §3(e) API limits | discord.js рate-limit опашка; entitlement реконсилиация на 6 ч и веднъж след отнето право (не на минута); DM само транзакционни и само с разрешена цел — вж. К11 по-долу | `bot/src/index.js` |

## B. Developer Policy — правила 1–21

| # | Правило | Покритие |
|---|---|---|
| 1–2 | Не променяй акаунт / не стартирай процеси без изрично разрешение | Всяко действие е потребителско (slash команда/бутон) или на оператора на сървъра (табло с ManageGuild); авто-роли/welcomer се включват от оператора |
| 3 | Не заобикаляй privacy/safety; уважавай премахване от сървър | Напуснал сървър → данни се чистят след 30 дни (`gdpr-retention`); блокирал бота потребител не получава DM (dmUser връща `{ok:false}`) |
| 4 | Никакви пароли/токени от потребители | Единственият токен, който приемаме, е **bot token на приложение, притежавано от клиента** (white-label, §3(b)/§12(a)) — никога потребителски login данни |
| 5–7 | Без нежелани DM/маркетинг/контакт извън Discord | Всяко ЛС следва действие на получателя, идва от тикет, който екипът е отворил от името на члена (същите изборни ЛС на панела — при отваряне, затваряне и оценка), или е служебно известие към екипа/собственика (вкл. SLA). **3.17.0:** нула ЛС при влизане — приветствието в канала носи бутон „Send me the rules“ и текстът тръгва само към натисналия (`bot/src/utils/welcomeRules.js`, дросел 60 s); ЛС на капана за спам ботове е изборно и **изключено по подразбиране** (v64, `honeypot_configs.dmUser DEFAULT false`, `backend/src/lib/honeypot.js`). Пълният списък с причина за всяко място — гейт Р4.4 (`bot/src/__tests__/reviewReadiness317.test.js`, `DM_ALLOWED`); ново ЛС без запис → червено. Имейлът от OAuth е само за договорни известия (ROPA); **нула маркетинг** — гейт `marketingTruth` пази текста |
| 8–14 | Забранени дейности, възраст 13+, Community Guidelines, без импресонация | Terms §7 (забранена употреба) и Terms §7.1 (сигнал по имейл, мотиви, обжалване); в таблото и `POST /api/gdpr/report-abuse` — Policy изисква „way to report issues" |
| 15–16 | API Data само за обявената функционалност; без профилиране/чувствителни данни | Ticket/forms/verification данни само за тикет системата; аналитиката е агрегирана (`daily_metrics`); никакви здравни/финансови полета (плащанията са при Discord) |
| 17–18 | Без брокери/реклами; без продажба на API Data | Няма рекламни SDK, няма трети страни за данни — `marketingTruth` гейт + DPA списък |
| 19–20 | Без де-анонимизация / scraping | Четем само gateway събития за сървъри, в които ботът е поканен |
| 21 | „Do not use message content … to train ML/AI models" | Продуктът няма изкуствен интелект и не праща съдържание към доставчик на модели (махнат в 3.16.0, решение на собственика). Гейт срещу връщане: `aiRemoved.test.js` | 

## C. Monetization (Premium Apps) — виж `docs/DISCORD_MONETIZATION.md`

Паритет: новите покупки минават само през един канал (Discord), така че няма втора цена за сравнение. Изключение — наследените Stripe абонаменти: те остават, докато не се отменят, а порталът им е само за управление (К14, `lib/stripePortal.js`), без смяна на план и без нова цена. Само месечни guild SKU, правата от entitlement-и,
Discord = препродавач в ЕС. Terms §5–6, EULA §7.

## D. Какво остава на собственика (не може да се автоматизира)

1. **Developer Portal**: Privacy Policy URL + Terms of Service URL попълнени (App → General Information); верификация на приложението; Team-owned; 2FA на Team. Готовите отговори за App Verification, Privileged Intent review (10 000+ потребители, годишно) и Premium onboarding → `docs/DISCORD_VERIFICATION.md` (гейтван срещу intents/правата в кода).
2. **Диск при покой**: потвърди шифриран том за Postgres на VPS-а (Terms §5(c)(i)).
3. **Заявки по имейл** (`info@carbonstealth.eu`): обработвай от Admin → Compliance с бележка за референция; срок „promptly" — целта е ≤72 ч.
4. **Инцидент**: следвай `legal/breach-procedure.md` — Discord се уведомява наред с КЗЛД.

## E. К11 — ЛС само с цел (3.18.0)

`dmUser` не приема произволен получател и съдържание. Единственият списък с разрешени цели е
`backend/src/lib/dmPurposes.js`; ботът приема точно същите ключове (`bot/src/utils/dmPurposes.js`,
паритетен тест). Целта определя и **единствения възможен получател**. Нова цел = нов ред в двата
файла, в `ALLOWED` на гейта `dmPurposes.test.js` и тук.

| Цел | Получател (`recipient`) |
|---|---|
| `PAYMENT_FAILED` | `server_owner` — собственикът на сървъра |
| `PREMIUM_OFF_DUNNING` | `server_owner` |
| `PREMIUM_ENDED` | `server_owner` — Discord абонаментът е свършил: какво ще се изтрие и докога може да се свали (3.24.1) |
| `SCA_REQUIRED` | `server_owner` |
| `SLA_BREACH` | `ticket_assignee_or_owner` — назначеният на тикета, а без назначен — собственикът на сървъра |
| `SECURITY_ALERT` | `main_owner` — `MAIN_OWNER_ID` (собственикът на продукта) |

Известията до засегнати потребители при пробив **не** минават по ЛС (вж. `legal/breach-procedure.md`).
