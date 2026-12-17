# CLAUDE.md — Rotta

TMS в облака за италиански превозвачи (conto terzi) с Android приложение за шофьорите. Офисът планира курсове,
шофьорът ги изпълнява спирка по спирка и връща доказателства: статус, снимки, сканове, подпис и GPS по време на
курса. Многофирмен. Домейн rotta.carbonstealth.eu, порт **4390** (`HTTP_PORT`). Самостоятелен продукт —
`cd rotta/` за всичко. Договорът е **`SPEC.md`** (110 инварианта; приложението — `android/SPEC.md`); всяко правило там има тест.

Етапи: **1 — сървърът (готов)**, **2 — Android (готов)** (Kotlin + Jetpack Compose, `android/`), **3 — уебът за офиса
(в работа)** (React 18 + Vite + Tailwind, `web/`). Езици: шофьорът — it, bg, en, ro, es-419; офисът — it, en, bg.

## Стек

Node ≥22 · TypeScript strict (ESM, `NodeNext`) · Express 5 · Prisma 6 + PostgreSQL 16 · zod на всеки вход ·
pino без лични данни · argon2id · TOTP (RFC 6238, собствен) · JWT през jose (офис: бисквитка `aud=office`;
устройство: Bearer `aud=device`, различни тайни) · sharp (WebP без EXIF) · pdfkit + DejaVu (POD) · опашка в
PostgreSQL със `SKIP LOCKED` (без Redis — YAGNI, виж плана).

## Команди (гейтът)

```bash
npm ci
npm run gate              # prisma generate, prettier, typecheck, unit, build — преди всеки push
npm test                  # unit (node:test през tsx) — без база
TEST_DATABASE_URL=postgresql://rotta:rotta@127.0.0.1:5432/rotta_test \
  npm run test:integration  # реален PostgreSQL; името завършва на _test (таблиците се трият)
npm run dev               # локално на :4390, чете .env (.env.example)
npm run worker            # износ, самозатваряне на сесии, срокове, сверка с Revolut
npm run sbom              # CycloneDX SBOM (CRA)
npm run legal:md          # копието на договора за юриста в legale/it (същият източник като PDF-а)
ROTTA_DEMO=yes npm run demo:seed   # демо фирма, шофьор, курс за днес, код за активиране и имейл + временна парола (JSON)
```

Преди интеграционните тестове: `DATABASE_URL=…/rotta_test npx prisma migrate deploy`.

Уебът за офиса (`web/`, собствени зависимости; билдът отива в `dist/web` и се сервира от сървъра на същия адрес):

```bash
npm --prefix web ci
npm run web:gate           # prettier, типове, Vitest + Testing Library, билд в dist/web
npm --prefix web run dev   # :5173, /api → локалния сървър на :4390
```

Смоук в истински Chromium (не е в гейта: иска пуснат сървър с уеба и OWNER в база за проба, никога
продукционната). Входът е с парола и TOTP като човек. Всяка от 26-те страници се проверява на телефон и на
десктоп, в светла и тъмна тема: грешки в конзолата, 4xx/5xx, хоризонтален скрол, един h1 и CLS < 0,1. Пише
снимки и `report.json`. Без `E2E_TILES=yes` липсващите плочки на картата са бележка, не грешка.

```bash
E2E_BASE=http://127.0.0.1:4390 E2E_EMAIL=… E2E_PASSWORD=… [E2E_TOTP_SECRET=…] node tests/e2e/office-smoke.mjs
```

Android (`android/`, собствен Gradle toolchain, JDK 17+, SDK платформа 37.1):

```bash
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug assembleRelease   # гейтът на приложението
./gradlew recordRoborazziDebug     # екраните на 5-те езика → app/build/outputs/roborazzi/
./gradlew assembleDebug -Protta.debugApiBaseUrl=http://10.0.2.2:4390/   # debug срещу локалния сървър
./gradlew assembleDemo             # APK за показване: „Prova la demo“ без сървър (android/SPEC.md §5a)
./gradlew bundlePlay               # AAB за Google Play: без собствения ъпдейтър и без REQUEST_INSTALL_PACKAGES (android/SPEC.md инв. 41)
./gradlew testDebugUnitTest --tests '*LiveServerTest*' -Protta.liveUrl=http://127.0.0.1:4390/ -Protta.liveCode=rotta1:… \
  -Protta.liveEmail=mario.rossi+…@rotta.invalid -Protta.livePassword=xxxx-xxxx-xxxx-xxxx   # входът с имейл
```

## Подредба

```
src/
  config.ts            zod на средата (процесът не тръгва с полуготова конфигурация)
  logger.ts            pino + redact (координати, имейли, токени), safeIssues за zod
  domain/              чиста логика с unit тестове: roles · tracking (правилата на Garante) · money · public-view ·
                       margin (марж по курс, CSV) · portal-view (порталът на клиента) · csv-import (вносът) ·
                       registry-import · registry-fields · registry-match · registry-schemas (пренасянето от
                       друг софтуер, инв. 82) · commessa (състоянието на commessa, инв. 84) · plan (краят на курса,
                       курсът на деня, предложението за фактурата, инв. 85) · worktime/ (работното време за
                       заплатите, инв. 91: дни в Рим, празници, отметки, лимити по D.Lgs. 234/2007, снимка с SHA-256) ·
                       maintenance (сервизът, инв. 94: видовете, прагът по километри) · payments (плащанията и
                       подизпълнителите, инв. 95: дължимото, падежът по условията, етапите по чл. 83-bis, проверките) · tariff
                       (тарифите, инв. 98: първото съвпадащо правило, km в метри, цели центове, без float) ·
                       stop-order (редът на спирките, инв. 99: товарене преди разтоварване, прозорци, or-opt и 2-opt) ·
                       pallets (палетите и ваучерите, инв. 100: падеж +6 месеца, етапите по чл. 17-bis, липсващите
                       данни, ориентировъчна стойност) · adr (ориентировъчната проверка на превозвача, инв. 101) ·
                       vehicle-tx + vehicle-tx-fields + vehicle-tx-values (вносът от картите за гориво и пътните такси, инв. 103:
                       колоните по заглавие, мл и центове, десетичният знак на файла, отпечатък, само 4 цифри от картата, без шофьор) ·
                       excise (ориентировъчната справка за акциза върху дизела: ≥ 7,5 t, Евро 5+, таван 1 l/km,
                       подпериодите на ADM, BigInt, причината вместо гадаене) · eta (ETA от приетите позиции и
                       пристигането в зоната, инв. 107: свежест, верига от спирки, закръгляне до 15 мин за клиента) ·
                       telematics (инв. 109: разборът на отговорите на Webfleet и Geotab — само уред, координати и
                       час; кога е ред на фирмата)
  auth/                crypto (AES-256-GCM, HKDF по фирма, токени id.secret) · totp · tokens (JWT) · password · lockout
  media/image.ts       вид по байтове, таван на байтовете и пикселите, WebP без метаданни
  services/            audit · devices (активиране, вход с парола, refresh с откриване на кражба) ·
                       accounts (акаунти на шофьорите, временна парола) · tracking · sync · chat ·
                       pod-email (POD до клиента през Brevo) · delay (сигнал „закъснение“) · checklist · brand ·
                       attachments (шифровани файлове) · pod (PDF) · export (Data Act) + export-files (файловете в архива) ·
                       maintenance (задачите на worker-а) ·
                       maintenance-records (сервизът: изгледът, снимките под заключване, триенето с файловете) ·
                       closure (край на договора, 60 дни) · expiry (изтекъл абонамент: 12 месеца, после закриване) ·
                       deadlines (напомняне за сроковете) · pallets (ваучерите под заключване, номерата, „da regolare“) ·
                       contract-notice (известието за нова версия до титулярите и доказателството, инв. 110) ·
                       adr (предупрежденията и отметките на курса) · stop-gps (ETA и пристигането под заключване:
                       курс → модул → профил; само в `StopGps`, никога в `Stop`) · export-snapshot (снимката за износа) ·
                       position-ingest (едно приемане за телефона и за камиона, сесията под заключване, инв. 109)
  telematics/          позициите от уреда на камиона (инв. 109): http (без пренасочване, 10 s, 5 MB) · webfleet ·
                       geotab (само изброените операции за четене) · account (шифрованият вход и сесията на Geotab) ·
                       worker (кога пита, спиране при отказан вход, 5 мин при лимит)
  net/                 read-capped (тялото на отговора до таван — SdI, телематиката)
  jobs/                queue (SKIP LOCKED) · runner
  webhooks/            уебхуците (инв. 105): transport (DNS само към публични адреси, връзка към проверения адрес,
                       без пренасочване, 10 s) · deliver (подпис HMAC-SHA256, опити 1 min…24 h, спиране след 5)
  mail/                smtp (Brevo през nodemailer, само шифровано: STARTTLS или TLS) · send (от настройките на панела)
  settings/            мастър панел (SPEC инв. 63): шифровани настройки в базата, кеш 15 s, env като резерва, „Prova“
  billing/             Revolut (SPEC инв. 66): revolut (клиент, версия 2026-09-22) · signature · vies · quote (ДДС режим,
                       цели центове) · config (шифрован ключ, условия) · checkout · reconcile (правата само след GET на
                       поръчката) · cap (лимитът на шофьорите — на периода, който тече) · notify (писма: платено, спор)
  contract/            договорът (SPEC инв. 67): supplier (Carbon Stealth VCC) · conditions · dpa (Приложение A) ·
                       document (блокове, данните на клиента) · pdf (pdfkit + DejaVu) · markdown (копието в legale/it) ·
                       retention (срокът на дневника на грешките) · archive (приетите по-стари версии) ·
                       changes (какво се променя във всяка версия, it/en/bg) · notice-mail (писмото по т. 8.2, инв. 110)
  payroll/             Presenze (SPEC инв. 91–93): config (CCNL, кодовете, ставките на командировките) · disciplinary
                       (заключването на дисциплинарната употреба) · data (входът на сметката, заключването на месеца и
                       шофьора) · snapshot (схемата на снимката) · close (затваряне, ред на отметките) · absences ·
                       trasferte (входът на командировките: спирки, смени, поправки, седалище — никога GPS) ·
                       export/{csv,xlsx,pdf,pdf-labels,pdf-trasferte} (за консултанта; XLSX без зависимост през
                       export/zip.ts)
  tacho/               тахографът (SPEC инв. 69): card (файлът от картата, TLV) · hos (Рег. 561/2006, ориентировъчно) ·
                       store (внос, шифрован оригинал, срокове)
  documents/           товарителницата/CMR (SPEC инв. 70): consignment (данните по CMR чл. 6, чисто) · pdf (3 оригинала) ·
                       pallet-pdf (издаденият ваучер, инв. 100)
  invoicing/           фактурите (SPEC инв. 71): fatturapa (XML по XSD v1.2.2, чисто) · vat (режимите по дата) ·
                       create (черновата от курсовете) · store (промяна, издаване с брояч) · payments (плащанията под
                       заключване на фактурата, инв. 95) · pdf (копие за удобство); XSD-то за тестовете е в
                       tests/fixtures/fatturapa
  sdi/                 SdI през Invoicetronic с ключа на фирмата (SPEC инв. 106): invoicetronic (клиентът — само
                       изброените операции, адресът е константа) · account (шифрованият ключ) · worker (изпращане,
                       повтори, резултат) · inbox (получените: само данните от списъка, 24 месеца); чистото — domain/sdi
  landing/             публичната страница (SPEC инв. 76): content.{it,en,bg} · render (HTML + JSON-LD); файловете
                       ѝ са в web/public/landing (стил, canvas анимация, снимки)
  export/              tar.ts (ustar + gzip) · zip.ts (ZIP за XLSX) — без зависимости
  http/                app (редът на middleware-ите) · guards (сесия, роля от базата при всяка заявка) · errors
    routes/            auth · members (+ поддръжка, одит) · drivers (+ акаунт, нулиране, QR код) · registry ·
                       trips · positions · files · compliance · exports · driver-auth (вход на телефона) ·
                       driver (API на телефона) · public (/t/:token, security.txt) · chat · pod-email ·
                       checklist · brand (лого и цвят) · events (SSE) · board · master-settings · master-releases ·
                       master-companies · master-billing (мастър панел) · invite (поканата на собственика, без сесия) ·
                       billing (абонаментът на фирмата) · revolut-webhook (без сесия, суровото тяло) ·
                       master-contracts (готовият договор) · master-terms (условията и известието по т. 8.2, инв. 110) · legal (общите текстове, публични) · deadlines · tacho · documents · invoices · costs ·
                       portal (линкът на клиента, /c/:token) · trip-import (CSV) · landing (/, robots, sitemap) ·
                       assignments (камионите по шофьори, с история) · driver-reports (сигналите, инв. 81) ·
                       registry-import (пренасянето от друг софтуер, инв. 82) · commesse · commesse-import ·
                       trip-commesse (commesse и курсът, инв. 84) · planning (commessa върху шофьор и час, инв. 85) ·
                       payroll · payroll-months · payroll-close · payroll-edit · payroll-export · payroll-absences ·
                       payroll-trasferte (Presenze, инв. 91–93; ролята PAYROLL
                       минава само през `payrollScope` в guards) · driver-hours (часовете на телефона) ·
                       maintenance (сервизът, инв. 94) · receivables (плащанията, условията на клиента, вземанията
                       и задълженията, инв. 95) · carriers (подизпълнителите и фактурите им, инв. 95) · tariffs ·
                       commesse-price (тарифите и „Applica tariffa“, инв. 98; сметката — services/tariffs) ·
                       trip-optimize („Ottimizza l’ordine“ без запис, инв. 99; services/stop-order + routing/osrm-table) ·
                       pallets · pallet-vouchers (палетите, ваучерите, стойностите, инв. 100) · trip-adr (ADR, инв. 101) ·
                       modules (модулите с приемане на версията на договора, инв. 102; пазачът — services/modules.ts) ·
                       vehicle-tx (вносът, списъкът и отмяната, инв. 103) · excise (справката, JSON и CSV) ·
                       master-excise (сумите на ADM в мастър панела, с парола и TOTP) · api-keys · webhooks ·
                       webhook-deliveries (ключовете и уебхуците, инв. 104–105) · public-api (`/api/public/v1`:
                       ключ, обхвати, налучкване и таван; `http/public-api/` — входът, изгледите, OpenAPI) ·
                       sdi (ключът, номерацията, изпращането и опитите) · sdi-inbox (получените, файлът при поискване;
                       инв. 106, модулът SDI) · telematics (акаунтът на доставчика, уредите при поискване, връзката
                       камион ↔ уред, инв. 109; модулът TELEMATICS)
    subscription.ts    изтекъл абонамент = само четене (402), освен износа и края на договора
  index.ts · worker.ts · cli/create-owner.ts
prisma/                schema.prisma + migrations (тригерът за одита и CHECK ограниченията са в миграцията)
tests/                 unit · integration/{harness,office,driver,data}.test.ts
deploy/                deploy.sh · setup-env.sh · nginx/rotta.carbonstealth.eu.conf · logrotate.conf (дневникът на
                       грешките, обещан в договора) · tiles/setup.sh (картата) ·
                       osrm/setup.sh (маршрутите за Италия, профил osrm в compose)
web/                   уебът за офиса: React 18 · react-router 7 · TanStack Query · zod на всеки отговор · Tailwind 4
  src/api/             client (fetch, бисквитката е httpOnly) · schemas (zod) · queries (кеш + промени)
  src/i18n/            it (ключовете) · en · bg — компилаторът пази еднаквите ключове; billing.{it,en,bg} — плащанията
  src/map/             картата (SPEC инв. 75): MapLibre + PMTiles, само на „Mappa“, без SVG
  src/board/           таблото „Oggi“: курсът е лента, спирките — възли по линията на маршрута
  src/billing/         избор на план, форма за плащане (сумата е от сървъра, изходът — само към Revolut), отметка за условията
  src/import/          пренасянето от друг софтуер: диалогът с колоните, шаблоните (инв. 82)
  src/reports/         сигналите на шофьорите: изскачащият прозорец и звукът (инв. 81)
  src/planning/        „Piano“ по часове (инв. 85): лентата на седмицата, шофьори × 00–23, панелът с commesse,
                       влаченето и диалогът „Pianifica“
  src/commesse/        редакторът на commessa (инв. 84)
  src/editor/          редакторът на курса: спирките, „Rientro in sede“ (инв. 89), „Ottimizza l’ordine“ (инв. 99)
  src/maintenance/     сервизът (инв. 94): диалогът на намесата и снимките
  src/margin/          маржът по превозно средство със сервиза (инв. 94)
  src/tariffs/         ценовите листи, правилата и цената от тарифата в редактора на commessa (инв. 98)
  src/pallets/         ваучерите, действията, стойностите, „Pallet da regolare“, падежите в Scadenze (инв. 100)
  src/trip/            детайлът на курса: StopPallets (върнатите на място) · AdrPanel (инв. 101)
  src/fueltoll/        „Carburante e pedaggi“ (инв. 103): вносът с колоните, транзакциите по месец, вносовете и
                       отмяната, справката за акциза; включването е модулът FUEL_TOLL
  src/settings/        Impostazioni: Gps (правилата на профила, повторна парола + TOTP) · GpsEta (модулът
                       „Arrivi stimati“, двата флага, клаузата и радиусът, инв. 107) · GpsTelematics (позициите от
                       камиона и клаузата, инв. 109) · ModuleSwitch
  src/integrations/    „Integrazioni“ (инв. 104–105): ключовете (токенът — веднъж), уебхуците (тайната — веднъж,
                       нов адрес иска парола), доставките и повторният опит; включването е модулът API
  src/telematics/      „Telematica del veicolo“ в „Integrazioni“ (инв. 109): модулът, входът при доставчика (само
                       OWNER, не се връща), уредите при поискване и връзката с камионите (ADMIN+)
  src/master/          мастър панелът: фирми · плащания (Revolut, планове, „Da fatturare“, спорове) · интеграции · издания
  src/pages/           Login (+TOTP) · Board · Planning · Trips · TripDetail · TripEditor · Drivers · Fleet ·
                       Customers · Pallets · Settings · Subscription („Abbonamento“) · Master · Invite
  public/fonts/        Golos Text и Material Symbols като woff2 (tools/build_fonts.py) — никога SVG
android/               приложението за шофьора (Kotlin · Compose · AGP 9.5 · compileSdk 37.1 · target 36)
  app/src/main/java/eu/carbonstealth/rotta/
    core/              чиста логика: ActivationCode · Money (центове) · ServerClock · Times
    net/               OkHttp клиент · AuthSession (един refresh) · DTO-та на /api/driver/v1
    security/          Keystore шифър за refresh токена
    data/              Room · TripRepository · ActionRepository (outbox) · ProofRepository · ChatRepository ·
                       BrandRepository (логото по SHA-256) · DeviceSession
    sync/              BatchSender (дели при 400) · SyncEngine · SyncWorker (WorkManager)
    notify/            NotificationPlanner (какво е ново спрямо снимката преди синхронизацията) · AndroidNotifier
    push/              PushChannel · FcmChannel: Firebase тръгва само с данните от сървъра (мастър панела), без нов APK
    tracking/          UplinkPlanner/Policy (редът) · TrackingRepository · TrackingService (FGS location)
    ui/                liquid glass: theme (Glass · RouteMap на Canvas · Golos Text · икони-шрифт) · екраните ·
                       home/PrivacyRules (правилата за позициите в Opzioni, вкл. ETA и зоната, инв. 52)
  app/src/test/        JVM + Robolectric + MockWebServer + Roborazzi (снимките на екраните)
  tools/               subset_symbols.py · make_launcher_icon.py — растерни активи, никога SVG
```

## Важни конвенции

- **Обхватът по фирма идва само от сесията или от устройството** (`companyOf(res)`, `deviceOf(res)`); всяка
  заявка към базата носи `companyId`. Чужд ресурс → **404**. Входът е `z.strictObject` — непознато поле → 400.
- **Ролята се чете от базата при всяка заявка** (`officeSession`). Платформеният админ е флаг `User.platformAdmin`,
  не роля; до фирма стига само със `SupportGrant` (само четене; позиции и файлове — само ако OWNER ги включи).
- **GPS:** сесията се отваря и затваря само от устройството; правилата са в `domain/tracking.ts` (един източник).
  Профилът сменя само OWNER с повторна парола + TOTP. Срокът за изтриване се пише в пробата.
- **Одитът е само за добавяне** (тригер в базата). Всяко четене на позиции и всеки износ пишат ред по шофьор.
- **Пари** — цели евроцентове (`centsSchema`, таван 50 000 €, CHECK в базата). Офисът пише `expectedCents`,
  шофьорът — `collectedCents`.
- **Файлове** — само изображения; на диска шифровани (ключ по фирма, AAD = id). PDF генерираме ние.
- **Логове** — без координати, имейли, токени и стойности от невалиден вход (`safeIssues`).
- **Без SVG** (правило на собственика за всички продукти): в Android иконите са шрифт (Material Symbols, отрязан),
  картата е Canvas, иконата на приложението е PNG; в уеба иконите са същият шрифт (woff2), QR кодовете — canvas.
- **Уеб:** предпочитанията (език, тема) са в базата (`PATCH /me`), никога в `localStorage` (SPEC инв. 50). Събитията
  на живо (SSE) са само сигнал „опресни“ — данните се четат през API-то с проверката на ролята (инв. 47).
- **Android — тема:** светла по подразбиране, тъмна и „както телефона“ в Opzioni → „Aspetto“ (`android/SPEC.md`
  инв. 32). Цветовете идват само от `Palette` (`LightColors`/`DarkColors`, еднакви ключове); твърди `Color(0x…)` в
  екраните няма. `ThemeContrastTest` пази WCAG AA и в двете теми.
- **Android — известия:** телефонът сам решава какво да покаже след синхронизация (нов или променен курс, ново
  съобщение) — сървърът праща само сигнал без съдържание (`android/SPEC.md` инв. 33–35). На заключен екран се вижда
  само „Nuovo messaggio“. Нов курс се известява за всяка дата и при отворено приложение (канал „Nuovi viaggi“, висок
  приоритет); съобщения и промени при отворено приложение — не.
- **Android:** стъклото е `Modifier.glass` (Haze blur на API 31+, плътна плочка под 31); екраните са без състояние
  (`*Content`) и се снимат с Roborazzi; всеки низ е в 5 езика с еднакви ключове (`StringsParityTest`); групите
  бутони са `ResponsiveGroup` — на тесен екран и голям текст се подреждат един под друг.
- Деплой: `deploy/deploy.sh` (бекъп преди миграция, `migrate deploy`, сонда `/health` с `"app":"rotta"`).
  Вписването в `deploy/autodeploy.sh` — само по команда на собственика и след merge в `main`.
