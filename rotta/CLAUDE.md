# CLAUDE.md — Rotta

TMS в облака за италиански превозвачи (conto terzi) с Android приложение за шофьорите. Офисът планира курсове,
шофьорът ги изпълнява спирка по спирка и връща доказателства: статус, снимки, сканове, подпис и GPS по време на
курса. Многофирмен. Домейн rotta.carbonstealth.eu, порт **4390** (`HTTP_PORT`). Самостоятелен продукт —
`cd rotta/` за всичко. Договорът е **`SPEC.md`** (38 инварианта; приложението — `android/SPEC.md`); всяко правило там има тест.

Етапи: **1 — сървърът (готов)**, **2 — Android (в работа)** (Kotlin + Jetpack Compose, `android/`), 3 — уеб за офиса (React 18
+ Vite + Tailwind, `web/`). Езици: шофьорът — it, bg, en, ro, es-419; офисът — it, en, bg.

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
npm run worker            # износ, самозатваряне на сесии, срокове
npm run sbom              # CycloneDX SBOM (CRA)
```

Преди интеграционните тестове: `DATABASE_URL=…/rotta_test npx prisma migrate deploy`.

## Подредба

```
src/
  config.ts            zod на средата (процесът не тръгва с полуготова конфигурация)
  logger.ts            pino + redact (координати, имейли, токени), safeIssues за zod
  domain/              чиста логика с unit тестове: roles · tracking (правилата на Garante) · money · public-view
  auth/                crypto (AES-256-GCM, HKDF по фирма, токени id.secret) · totp · tokens (JWT) · password · lockout
  media/image.ts       вид по байтове, таван на байтовете и пикселите, WebP без метаданни
  services/            audit · devices (активиране, refresh с откриване на кражба) · tracking · sync ·
                       attachments (шифровани файлове) · pod (PDF) · export (Data Act) · maintenance
  jobs/                queue (SKIP LOCKED) · runner
  export/tar.ts        ustar + gzip без зависимост
  http/                app (редът на middleware-ите) · guards (сесия, роля от базата при всяка заявка) · errors
    routes/            auth · members (+ поддръжка, одит) · registry · trips · positions · files ·
                       compliance · exports · driver (API на телефона) · public (/t/:token, security.txt)
  index.ts · worker.ts · cli/create-owner.ts
prisma/                schema.prisma + migrations (тригерът за одита и CHECK ограниченията са в миграцията)
tests/                 unit · integration/{harness,office,driver,data}.test.ts
deploy/                deploy.sh · setup-env.sh · nginx/rotta.carbonstealth.eu.conf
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
- **Без SVG** (правило на собственика за всички продукти): в етап 3 иконите са растерни, графиките на canvas.
- Деплой: `deploy/deploy.sh` (бекъп преди миграция, `migrate deploy`, сонда `/health` с `"app":"rotta"`).
  Вписването в `deploy/autodeploy.sh` — само по команда на собственика и след merge в `main`.
