# vizitka/ — винаги актуалната дигитална визитка

Vizitka lets anyone create a professional profile — personal or company — reachable
at `/p/<slug>` via a permanent QR code. Print the QR once (paper card, sticker,
shop window); the profile behind it is edited from the dashboard, so the "business
card" never goes stale. Visitors save the contact with one tap (vCard `.vcf`).

_Stack: Node.js · Express · EJS · SQLite (better-sqlite3) — plain JS (ESM), no
build step (same conventions as `medqr/`). Root rules live in the repo-root
`CLAUDE.md`._

## Commands (run inside `vizitka/`)

```bash
npm install
npm start                       # http://localhost:3105
npm run dev                     # node --watch auto-reload

# Quality gates:
npm run lint                    # ESLint (flat config)
npm run format:check            # Prettier
npm test                        # smoke.test.js (пълен поток) + mcp.test.js (конекторът)
                                # + account.test.js (2FA, сесии, изтегляне, изтриване)
```

Node ≥20 required. Prod env: `NODE_ENV=production`, `PUBLIC_BASE_URL` (HTTPS —
goes into the QR code and vCard), optional `DATA_DIR` (default `./data`),
`ADMIN_EMAILS` (comma-separated — grants `/admin` access), `MASTILKO_URL` (печатен
партньор), `PRINT_API_SECRET` (**задължителна в продукция** — подписва печатния
handoff токен), `INDEXNOW_KEY` (авто-подаване към Bing; сервира се на `/<key>.txt`).
See `.env.example`.

## Layout

```
src/app.js           Express app (helmet CSP+nonce, HSTS, no-store за auth страници;
                     /robots.txt /sitemap.xml /privacy /terms) — export
src/server.js        listen (PORT, default 3105)
src/db.js            SQLite схема (users, sessions, profiles, banners, links) + ALTER миграции
src/auth.js          сесии (httpOnly cookie, sha256 токен в БД), bcrypt пароли;
                     requireAdmin + seedAdmins (ADMIN_EMAILS)
src/banners.js       рекламни банери: activeBanners (импресии), clickBanner, CRUD helpers
src/personalize.js   персонализация: цвят (accent→нонсиран <style>), форма, шрифт
src/links.js         собствени бутони: getLinks, replaceLinks, parseLinkFields (MAX_LINKS)
src/print.js         печатен handoff към mastilko-bg.com: HMAC токен + buildPrintPayload
src/csrf.js          CSRF (synchronizer token, timing-safe)
src/slug.js          транслитерация BG→latin, валидация, резервирани думи, unique
src/vcard.js         vCard 3.0 генератор (сгъване на редове, снимка base64)
src/themes.js        цветови теми на визитката (CSS клас theme-<id>)
src/guides.js        наръчник (SEO/GEO/AEO): по една страница на намерение — дигитална
                     визитка · визитка с QR код · фирмена визитка · vCard (.vcf) · как да
                     си направя. ЕДИН масив храни маршрутите, sitemap, llms.txt и IndexNow
src/seo.js           COMPANY (импресум + structured address/geo Бобов дол), robots
                     (AI-ботове без /p/; disallow само за не-страници /api /b /v1 /mcp
                     /p/*/wallet — личните страници са noindex, НЕ Disallow), sitemap
                     (lastmod по страница — PAGE_UPDATED),
                     llms.txt, FAQ, JSON-LD (сайт: WebSite + Organization/LocalBusiness
                     с geo+areaServed=BG + WebApplication offer:0 + FAQPage; визитка:
                     Person/Organization + BreadcrumbList)
src/indexnow.js      IndexNow — авто-подаване на публичните URL към Bing (INDEXNOW_KEY)
src/config.js        baseUrl (PUBLIC_BASE_URL или от заявката)
src/routes/auth.js   /register /login (+ /login/2fa — втора стъпка) /logout /forgot /reset (+ rate limit)
src/routes/account.js /settings — парола, 2FA (TOTP + 10 резервни кода), активни сесии,
                     изтегляне на данните (ZIP: JSON+vCard+снимки, чл. 15/20), изтриване (чл. 17)
src/emailflow.js     имейлът на акаунта: потвърждаване ('verify') и смяна ('change') — еднократни
                     връзки (sha256 в email_tokens), резервиран за админ имейл не се взема
src/seal.js          шифроване в покой (AES-256-GCM, HKDF с отделен info за всяка цел)
src/mailsettings.js  пощата от админ панела (/admin/poshta — Brevo SMTP): настройка, валидация, кеш
src/totp.js          TOTP по RFC 6238 (без зависимости) + шифроване на тайната (AES-256-GCM)
src/twofactor.js     verifySecondFactor: TOTP (без повторение) ИЛИ резервен код (еднократен)
src/pwa.js           инсталируемо приложение: манифест, deviceOf (User-Agent), Samsung → Chrome
src/routes/pwa.js    /manifest.webmanifest + /sw.js (преди статиката, no-cache) · /app (стъпки)
public/sw.js         service worker-ът (виж „Инсталируемо приложение“ по-долу)
public/icons/        икони 192/512 (any + maskable) + apple-touch-icon 180
src/stats.js         дневна статистика (profile_views_daily) + числата за <canvas> графиката в таблото
src/routes/dashboard.js  /dashboard, /profile (редакция+тема), /profile/photo (multer)
src/routes/public.js /p/:slug (views), qr.png, vizitka.vcf, /p/:slug/print, /api/print/:token, /photo/:file
src/routes/admin.js  /admin (requireAdmin) — визитки: списък+търсене+странициране на всички
                     профили, скрий/покажи, пълна редакция (/admin/profiles/:id/edit),
                     снимка/корица; реклами на /admin/reklami — CRUD (multer), toggle, move, delete
src/profiles.js      обща логика за редакция на профил (collect/validate/save) —
                     ползва се и от таблото, и от админ панела
src/routes/mcp.js    POST /mcp — конекторът за ChatGPT/Claude (GET/DELETE → 405, Origin гард,
                     таван на честотата и размера)
src/mcp/             MCP сървърът (нула зависимости): protocol.js (JSON-RPC, двете ери на
                     протокола, сверяване на огледалните хедъри), tools.js (search/fetch по
                     договора на ChatGPT), corpus.js (какво вижда конекторът — тук е границата
                     на поверителността)
src/routes/wallet.js /p/:slug/wallet/apple.pkpass + /wallet/google + Apple update web service (/v1/…)
src/wallet/          портфейли (без нови зависимости): apple.js (.pkpass билд+openssl подпис),
                     google.js (save JWT + PATCH auto-update), apns.js (ES256 пуш), binary.js
                     (ZIP/PNG/CRC32/SHA-1), shared.js (флагове/цветове/токен), index.js (фасада)
src/views/           EJS (home, register, login, dashboard, card, admin, guide, privacy,
                     terms, 404)
public/              styles.css (вкл. теми), app.js (CSP-safe клиентска логика)
test/smoke.test.js   пълен поток: регистрация→редакция→тема→views→визитка→QR→vCard→
                     CSRF→правни/SEO→смяна на парола
test/mcp.test.js     конекторът: протокол (двете ери, хедъри, 405/403/-32700) + границата
                     на поверителността (визитка без съгласие е невидима)
deploy/              systemd unit (hardened), nginx conf, DEPLOY.md (autodeploy модел)
```

CI: `.github/workflows/vizitka.yml` (path-filtered, Node 20+22 — lint, format, test).
Deploy: през `deploy/autodeploy.sh` в корена (`deploy_vizitka`, systemd модел като
medqr — rsync без `data/`, npm ci, снимка на базата, health check + rollback).

## Conventions (important)

- **Plain JavaScript, ESM**; no TypeScript, no build step. `node:`-prefixed core modules.
- **Никакви inline скриптове** — CSP е `script-src 'self' 'nonce-…'`; клиентска логика
  само в `public/app.js`. Собственият цвят на визитката е единственият динамичен стил
  и идва през **нонсиран `<style>`** блок (`accentCss`), НЕ inline `style=""` (блокиран).
- **Персонализация:** потребителят избира тема ИЛИ собствен цвят (accent), форма на
  аватара, шрифт, корична снимка и до `MAX_LINKS` собствени бутона (връзки). Всички
  връзки минават валидация за http(s); картинките (снимка/лого/корица) са в uploads
  и се сервират през `/photo/:file`.
- **CSRF токен на всички автентикирани POST форми**; сесийният токен се пази само
  като sha256 хеш в БД; пароли — bcrypt (cost 12).
- **Снимките** отиват в `data/uploads/` с произволно hex име (jpeg/png/webp, ≤2 MB);
  сервират се само през `/photo/:file` със строга валидация на името.
- **Слъгът е обещание.** QR кодът сочи `/p/<slug>` — предупреждаваме потребителя,
  че смяна на слъга чупи отпечатани кодове. Не добавяй redirect магия без план.
- `data/` не влиза в git; секрети — само на сървъра (systemd `EnvironmentFile`, 600).
- **Наръчник (`src/guides.js`)** — съдържателните страници са отделен пазар за всяко
  намерение („дигитална визитка“, „визитка с QR код“, „vCard“…). Нова страница се добавя
  САМО там: маршрутът, sitemap-ът, `llms.txt` и IndexNow се раждат от масива, за да не
  може страница да съществува, без да е подадена. Всяка носи **отговор отпред** (40–60
  думи — това цитират AI асистентите), ≥5 ключови думи с „Carbon Stealth“, уникални
  `title`/`description`, canonical и JSON-LD (`WebPage`+`Article` · `BreadcrumbList` ·
  `FAQPage` · `HowTo` при стъпкова · пълен възел на организацията, не препратка).
  **Пиши само каквото приложението прави — и го СВЕРИ с таблото, не по памет**: веднъж
  наръчникът твърдеше „не поддържаме NFC“, а таблото има блок за запис в NFC чип (грешката
  стигна и до `llms.txt`, и до корпуса на конектора). Няма отзиви → няма `aggregateRating`.
  Гейтнато от `npm test`.
- **MCP конектор (`/mcp`)** — Vizitka е MCP сървър за ChatGPT и Claude. Ревизия **2026-07-28**
  (без сесии, само `POST`, задължителни огледални хедъри `MCP-Protocol-Version`/`Mcp-Method`/
  `Mcp-Name`, които СЕ СВЕРЯВАТ с тялото) **плюс съвместимост назад** до 2025-03-26 с
  ръкостискане `initialize` — живите клиенти още говорят старите ери, тоест само новата
  спецификация значи конектор, който не тръгва. Два инструмента, **само за четене**:
  `search` и `fetch` — имената и формата им ги диктува ChatGPT (`{results:[{id,title,url}]}`,
  `{id,title,text,url,metadata}`), Claude приема същите. Отговорът е двоен
  (`structuredContent` + същият JSON като текст). Без OAuth: отдава се само публично
  съдържание. **Границата на поверителността е в `src/mcp/corpus.js`** — визитка влиза само
  при `is_public=1 AND ai_discoverable=1 AND hidden_by_admin=0`; съгласието (`ai_discoverable`)
  е по подразбиране **0**, дава се САМО от таблото на потребителя, а админът може да го
  оттегли, но не и да го даде вместо него. Не добавяй инструмент, който пише, и не добавяй
  „свободен ли е този адрес“ — то издава съществуването на СКРИТИ визитки.
  Сверено със спецификацията (не по памет): `server/discover` е **MUST** (носи и
  инструкциите — модерната ера няма `initialize`); `server/discover` и `*/list` носят
  `ttlMs`+`cacheScope` (MUST); модерна заявка без хедър `MCP-Protocol-Version` или с
  хедър≠тяло → 400/-32020 (и между ерите); липсващ `clientCapabilities` → -32602 (не -32021);
  грешка на инструмент БЕЗ `structuredContent` (клиентите го валидират срещу `outputSchema`).
  Текстът на собственика в `fetch` е ограден като „данни, не инструкции“ (OWASP LLM01) и
  маркерите се махат от самия текст. `fetch` чете ЕДНА визитка с една заявка (без N+1);
  `search` е с таван 10 и при празна заявка. Съгласието носи дата (`ai_consent_at`, чл. 7(1)).
- **Статистика без бисквитка:** повторните преглеждания се отсяват с HMAC хеш (IP+браузър+
  визитка, сол сменяна при рестарт) САМО в паметта за 12 ч. — бисквитка за статистиката на
  собственика не е строго необходима (ePrivacy чл. 5(3)). Посетителите не получават бисквитки.
- **Правни страници** (`/privacy`, `/terms`) са обвързани с реалното поведение на
  приложението — промениш ли какви данни се пазят/бисквитки, обнови и тях.
- **Privacy-by-default (чл. 25(2) ОРЗД):** новият профил е СКРИТ (`is_public=0`) и
  без предварително попълнен имейл — потребителят публикува съзнателно от таблото.
  Не връщай „публично по подразбиране“. DSA: „Подай сигнал“ на всяка визитка +
  notice-and-action процес в ОУ.
- **Печатен handoff (Мастилко / mastilko-bg.com):** Мастилко е безплатно client-side
  ателие в браузъра, където потребителят САМ оформя и си разпечатва визитката (ние НЕ
  печатаме, няма поръчка). От таблото/визитката „Разпечатай визитки (Мастилко)“ →
  `/p/:slug/print` рендира преглед + бутон към
  `${MASTILKO_URL}/import?source=vizitka&token=<HMAC>`. Токенът е подписан с
  `PRINT_API_SECRET`, важи 30 мин. Мастилко (client-side fetch, CORS към `MASTILKO_URL`)
  вика `GET /api/print/:token` и получава JSON с данните (`buildPrintPayload`), за да
  попълни редактора. Токенът оторизира → работи и за скрит профил. Само публичните данни.
  (Домейнът в mastilko PR #73 е `mastilko.carbonstealth.eu`; тук е конфигуриран
  `mastilko-bg.com` по избор на собственика — сменя се през `MASTILKO_URL`.)
- **Портфейли (Apple Wallet + Google Wallet):** визитката се добавя в телефонния
  портфейл; картата носи QR към живия `/p/:slug`, затова е винаги актуална. **Без нови
  npm зависимости** — `.pkpass` се подписва през системния `openssl` (PKCS#7 detached),
  ZIP/PNG се пишат ръчно (`src/wallet/binary.js`); Google „save" е RS256 JWT, а
  auto-update е Apple APNs пуш (ES256 през `node:http2`) + Google API PATCH — всичко с
  `node:crypto`/`fetch`. **Feature-gated като IndexNow/печат:** активира се само когато
  сертификатите/ключовете са зададени (файлове, права 600, извън репото — виж
  `.env.example`/`DEPLOY.md §7`); иначе бутоните са скрити и маршрутите връщат 404.
  Разкрий трансфера към Apple/Google в `privacy.ejs`, ако пипаш какво се праща. Apple
  update web service e на `/v1/…` (токен `ApplePass`, HMAC върху **`profile.id`** — не slug,
  за да не се чупи при преименуване); серийният номер/objectId също са `profile.id`.
  Регистрациите на устройства са в `apple_pass_registrations`; скрита визитка → `/v1/passes`
  връща 404 (спира обновяването). `.pkpass` се кешира по (id, updated_at) и публичните
  портфейл маршрути са rate-limited (openssl spawn е скъп). Бутоните са локални SVG
  (`public/badge-*-wallet.svg`) — сменяй само с официалните артове при нужда.
  **Google:** класът е с `multipleDevicesAndHoldersAllowedStatus: MULTIPLE_HOLDERS` (обектът е
  ЕДИН на визитка, запазват го МНОГО посетители; полето е само на класа) и се създава
  предварително с `npm run wallet:google-class` (Google го иска преди право за публикуване).
  Логото на картата е квадратното `public/wallet-logo.png` (Google го изрязва в кръг) и
  **никога** личната снимка (наш избор — минимизация; Google я позволява). В картата няма
  собствените бутони на потребителя (AUP на Google важи за всяка връзка), скритата визитка
  праща празен `EXPIRED` обект, а save линкът е „skinny“ JWT само с id-та — обектът се
  създава предварително (PATCH → 404 → POST), защото пълният JWT минаваше лимита от 1800
  знака. Бутонът за посетители е зад `GOOGLE_WALLET_PUBLISHED=1` (след одобрението);
  дотогава го виждат само собственикът и админът. Правата на service account-а се дават с покана „Developer“ в
  Pay & Wallet Console, не с IAM роля. **Apple:** безплатен път няма (платен Developer
  Program; освобождаването е само за нефинансови/учебни/държавни) — виж `DEPLOY.md §7`.
- **Реклами:** банерите се показват само на началната страница (`placement='home'`),
  НЕ върху потребителските визитки. First-party (без чужди тракери → без консент
  банер); всеки носи етикет „Реклама“ и `rel="sponsored"`. Управляват се от `/admin`
  (само `ADMIN_EMAILS`). Кликовете минават през `/b/:id/click` (брои + пренасочва,
  само http/https цели). Банер картинките ползват същия `/photo/:file` сървър.
- **Забравена парола (имплементирано):** `/forgot` изпраща single-use HMAC токен по
  имейл (`mailer.js`, SMTP или dev outbox), `/reset` сменя паролата и изтрива всички
  сесии. Без изтичане на акаунти (еднакъв отговор), rate-limited. Таблица
  `password_resets`.
- **Имейлът на акаунта (`src/emailflow.js`):** при регистрация — писмо с връзка за
  потвърждаване (24 ч); `users.email_verified_at` не спира нищо, таблото и настройките само го
  казват („Изпрати пак“ анулира старата връзка). **Смяна на имейла** (`/settings/email`): парола
  (+ код при 2FA) → връзка до НОВИЯ адрес (1 ч), известие до стария; имейлът се сменя чак при
  отваряне на връзката (работи и без вход), старият адрес получава „сменен“, а старите връзки и
  нулирания отпадат. **Зает адрес → същият отговор и никакво писмо** (без изброяване на акаунти);
  зает междувременно → 409. **Резервиран за админ имейл (`ADMIN_EMAILS`) никога не се взема със
  смяна** — `seedAdmins` дава права по имейл при всеки старт. **Писма за сигурност**
  (`notifySafely`, без да спират действието): сменена парола (и през /reset), 2FA вкл./изкл.,
  нови резервни кодове, вход с резервен код, заявена/извършена смяна на имейла, изтрит акаунт —
  никога с тайни или токени. `purgeExpiredTokens` чисти изтекли/използвани връзки дневно.
  **Връзките от писмата: GET само показва бутон, действа POST** (same-origin, без сесия — тайната е
  токенът): скенерите на пощата (Safe Links) отварят връзките сами. **Висящата смяна отпада** при
  нулиране и смяна на паролата, „излез от всички“ и бутона „Откажи смяната“ (`cancelPendingChange`)
  — иначе нападател с откраднатата парола я потвърждава, след като собственикът вече е сменил
  паролата (High от ревюто на Кодаджията, 14.11.2026; тестовете в `email.test.js` §7).
- **Пощата от админ панела (`/admin/poshta`, моделът на rilievi #32):** админът настройва Brevo SMTP
  (по подразбиране `smtp-relay.brevo.com:2525`; портове само 587/2525/465). Откъде тръгват писмата:
  включената настройка от панела → иначе `SMTP_*` от средата → иначе dev кутията. Таблица
  `mail_settings` (един ред), ключът **шифрован** (`seal.js`, info `vizitka/smtp-pass/v1`), само се
  пише — празно поле запазва записания, **освен при друг сървър или логин** (ключът на Brevo не отива
  при непознат сървър). Запис иска паролата на админа (+ код при 2FA). В продукция сървърът е само
  име (не IP/localhost). Пробно писмо до самия админ (verify + send) — при грешка само кодът
  (EAUTH…). Изключване — настройката остава. Одит в `admin_audit` (`mail_set`/`mail_off`/
  `mail_test`, profile_id = 0) — без ключа. Тестът вдига мини SMTP и доказва, че и „Забравена
  парола“ тръгва през записания сървър.
- **Двуфакторно влизане (TOTP):** по избор, от `/settings`. RFC 6238, SHA-1/6 цифри/30 s
  (профилът, който ВСИЧКИ приложения поддържат), ±1 стъпка, **код не важи втори път**
  (`totp_last_step`, условен UPDATE — и при паралелни заявки). Тайната е **шифрована**
  (AES-256-GCM, ключ през HKDF от `ACCOUNT_SECRET` или `PRINT_API_SECRET`; шифротекстът носи
  етикет `v1a:`/`v1p:` кой ключ е ползван → добавяне на ACCOUNT_SECRET по-късно не заключва
  никого). Без ключ/повреден шифротекст → **отказ** (fail closed); резервните кодове (10,
  само sha256, еднократни) остават изход. При вход: вярна парола → подписана 5-минутна
  бисквитка `vz_2fa` (path=/login), сесия **едва** след верния код. Освен IP лимита — **таван по
  акаунт** (`secondFactorLimiter`: 10 грешни кода за 15 мин, ключ от подписаната бисквитка, нов
  `/login` не го нулира) — иначе паролата + много IP адреси пробват кодове без край. Включване изхвърля
  другите сесии; изключване и нови кодове искат парола **И** код. Нулирането на паролата
  НЕ изключва 2FA. Не сменяй ключа, докато има включени 2FA.
- **Активни сесии:** всяка носи груб етикет на устройството („Chrome · Android“) — **без IP**.
  В страницата сесията се идентифицира с непрозрачен хеш, никога с ключа от базата.
- **Изтриване на акаунта (самообслужване):** потвърждение = адресът на визитката + парола (+ код
  при 2FA). Каскадно трие всичко, снимките от диска, Apple регистрациите; Google картата
  става празна EXPIRED. **Адресът се пенсионира** (`retired_slugs`): не се дава на друг —
  отпечатаните QR кодове на изтрития иначе биха водили към самозванец. `/p/<пенсиониран>`
  връща **410**, IndexNow се уведомява. Регистрация и смяна на адрес го виждат като „зает“
  (без да издават, че е имало визитка).
- **Изтегляне на данните:** `/settings/export` → ZIP (`zipStore`, без зависимости): `danni.json`
  (акаунт, профил, бутони, статистика, сесии, модерация без имейла на служителя), `.vcf`,
  снимките, `PROCHETI.txt`. **Никога** хеш на парола, 2FA тайна или CSRF/сесийни ключове —
  тестът ги търси в байтовете на архива.
- **Дневна статистика:** `profile_views_daily` (само брой на ден, 400 дни, чисти се при старт
  и дневно) → `<canvas>` графика в таблото (никога SVG): сървърът дава числата в `data-views`,
  рисува `public/app.js` (CSP: само `'self'`); без JS остава текстът с броя за 30 дни. 7/30 дни и
  посока спрямо предната седмица.
- **Инсталируемо приложение (PWA, моделът на rilievi):** манифест (`standalone`, start `/dashboard`,
  икони any+maskable, бързи връзки), `/sw.js` от корена (монтиран ПРЕДИ `express.static`, `no-cache`),
  страница `/app` (noindex, `Vary: User-Agent`) — бутонът на Chrome/Edge (`beforeinstallprompt`) и
  стъпките за iPhone/iPad, Android, компютър и Mac; Samsung Internet → „Отвори в Chrome“. Работникът
  **пази нещо само в инсталираното приложение** (страницата в `display-mode: standalone` му праща
  `installed`): статиката и до 30 отворени ПУБЛИЧНИ визитки + снимките им (офлайн, network-first;
  404/410 ги маха). Табло, настройки, вход — **никога**; скритата визитка на собственика идва с
  `Cache-Control: private, no-store` и работникът не я пази. Изход и изтриване на акаунта изпразват кеша
  преди заявката. В обикновен раздел — само „Няма връзка“, нищо на устройството; на `/p/…` за
  посетител работникът **не се регистрира** (ePrivacy чл. 5(3)). Иконите се правят от `favicon.svg`
  (Chromium, `omitBackground` за `any`).
- Roadmap (не е имплементирано): няколко визитки на акаунт.
