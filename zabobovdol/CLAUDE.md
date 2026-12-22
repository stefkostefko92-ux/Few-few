# zabobovdol/ — граждански портал за Бобов дол

Digital assistant for an aging population: local services directory, 500+
step-by-step „Как да…“ (how-to) guides for e-government, listings, events, news,
mutual aid, spending transparency, and accessibility tooling.

_Stack: Next.js 15 (App Router) · React 19 · TypeScript · Prisma · PostgreSQL ·
Tailwind. Root rules (Bulgarian, one-project-per-change, GDPR-first) live in the
repo-root `CLAUDE.md`._

## Commands (run inside `zabobovdol/`)

```bash
npm install
cp .env.example .env            # fill DATABASE_URL + secrets
npx prisma migrate dev          # apply/create versioned migrations (schema changes need a migration file)
npm run db:seed:all             # seed content + admin user
npm run dev                     # http://localhost:3000

# Quality gates — must all pass; same as CI (.github/workflows/zabobovdol.yml):
npm run lint                    # ESLint (next/core-web-vitals + typescript)
npm run typecheck               # tsc --noEmit
npm test                        # unit tests: tsx --test src/lib/__tests__/*.test.ts
npm run build                   # prisma generate && next build
```

Admin login: `/admin/login` with `.env` creds (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).

## Layout

```
src/app/            App Router — public pages + /admin + /api + robots/sitemap/llms
src/components/      shared React components (UI + admin/)
src/lib/             non-UI logic: auth, prisma, seo, markdown, settings, search, chat, …
src/lib/admin/       config-driven CRUD: resources.ts + server actions
src/lib/__tests__/   unit tests (node:test via tsx, no external deps)
src/middleware.ts    guards /admin/* (JWT cookie check)
prisma/              schema.prisma + many seed-*.ts scripts
scripts/             deploy, HTTPS (Let's Encrypt), encrypted backup helpers
android/             Android TWA wrapper (Bubblewrap) — wraps the live site
print/, public/      print assets and static files
```

## Conventions (important)

- **TypeScript, avoid unjustified `any`.** Validate external/user input with **Zod**.
- **Path alias `@/*` → `src/*`** (`tsconfig.json`). Import db via `@/lib/prisma`,
  settings via `@/lib/settings`, JSON-LD via `@/lib/seo`.
- **Prisma client is a singleton** (`src/lib/prisma.ts`) — never `new PrismaClient()`
  elsewhere (dev hot-reload would exhaust connections).
- **Pages that read the DB must be `force-dynamic`** so the production build never
  touches a real DB (CI builds with a dummy `DATABASE_URL`).
- **Auth**: signed JWT sessions (`jose`, HS256) in an `HttpOnly`, `SameSite=strict`
  cookie `zbd_session`; passwords bcrypt. `auth.ts` is `server-only`. `AUTH_SECRET`
  must be ≥32 chars and not a placeholder (the code throws otherwise).
- **Admin panel is config-driven.** To add/change a managed content type, edit the
  `RESOURCES` array in `src/lib/admin/resources.ts` (each `Resource` declares its
  fields once; lists/forms/actions are generated). Roles: `ADMIN`, `EDITOR`;
  `adminOnly` and `moderated` flags gate behavior.
- **AI chat assistant** (`src/lib/ai-config.ts`, `chat.ts`): provider resolves
  admin-panel settings → `.env` → default. Providers: `rules` (no AI, answers from
  site content), `gemini`, `anthropic`. Falls back to `rules` if the selected
  provider has no API key. Default Anthropic model is `claude-opus-4-8`.
- **SEO/GEO/AEO** is first-class: structured JSON-LD graph in `@/lib/seo`, plus
  `robots.txt`, `sitemap.xml`, `llms.txt`, IndexNow.
  Главната фраза на раздел е в title и H1 (`page-seo.test.ts`: title ≤60, описание 90–158, ≥6 думи с „Carbon
  Stealth“); Google не чете meta keywords. Дълго заглавие отпада името на сайта (`fitTitle`), кратък отговор се
  допълва със стъпките (`guideDescription`). Справочникът (`seo-directory.ts`): заглавие/описание с телефона отпред,
  градът идва от адреса, работното време е `OpeningHoursSpecification`. Публикувана чернова без телефон се скрива при
  деплой (`prisma/unpublish-drafts.ts`). Менюто не е в HTML-а преди отваряне → всеки раздел е и във футъра
  (`FOOTER_MORE`). Ключовите думи, изворите им и темите, които липсват: `docs/seo-klyuchovi-dumi.md`.
- **Escape all user-generated content** (see `markdown.ts`, `linkify.ts`).
- **Mail (Brevo SMTP) from the admin panel** — `/admin/poshta` (ADMIN only), modelled on rilievi #32:
  `src/lib/mail-config-core.ts` (pure: strict form — hostname only in production, ports 587/2525/465,
  no control chars/header injection; AES-256-GCM key sealed with an HKDF key from `AUTH_SECRET`;
  resolution panel → `SMTP_*` env → off), `mail-config.ts` (SiteSetting `mail_*`, 20 s cache),
  `admin/mail-actions.ts` (save needs the admin's own password; key write-only, never shown/audited;
  test mail to the admin, only the error code). Rotating `AUTH_SECRET` makes the stored key unreadable →
  mail falls back to `.env` and the page asks for the key again. Tests: `mail-config.test.ts`.
- **Admin navigation** is task-oriented and lives in `src/lib/admin/nav.ts` (groups: Входящи,
  Публикации от хората, Справочник, Новини и известия, Анализ, Сайт и настройки). A new admin page or
  resource must be added there — `admin-nav.test.ts` fails if a resource is missing or a page doesn't exist.
- **Forwarding from the panel** („Изпрати сега“): `src/lib/forward-core.ts` builds the mail from the DB
  record (same text as the public auto-forward); complaints include the sender's contacts, dump reports
  never do (reporter data is internal only). Actions: `admin/forward-actions.ts`.
- **Sessions carry a password stamp** (`pv` = HMAC(`AUTH_SECRET`, passwordHash), `account-core.ts`):
  any password change revokes every other session at once. `/admin/profil` — own email/password with the
  current password. Seed never creates a second ADMIN from `.env` once an admin exists
  (`prisma/admin-seed-core.ts`); `ADMIN_PASSWORD` is needed only for the very first admin.
- **Празнична украса (сезон)**: `src/lib/season-core.ts` (чисто: прозорец 1.12–7.01 по софийско време,
  режим `auto|on|off`, пожеланието за деня) + `season.ts` (SiteSetting `seasonal_theme`, `/admin/nastroyki`).
  `layout.tsx` вика `connection()` — всяка страница се рисува при заявка, затова украсата изчезва сама след
  7 януари без деплой; `<html data-season="christmas">`. Компоненти в `src/components/festive/`, стилове
  `.xmas-*` в `globals.css` (без SVG; 3D топките са растер от `scripts/brand/gen-festive.js`). Снегът не
  тръгва при `prefers-reduced-motion`; „Без движение“ в лентата за четене (клас `still`, WCAG 2.2.2);
  при висок контраст и печат украсата я няма. Тестове: `season.test.ts`.
- **Раздел „Изкуствен интелект“ (`/ai`)**: 12 урока = ръководства от темата „Изкуствен интелект (AI)“.
  Текст: `prisma/seed-ai-data.ts` → `npm run db:seed:ai` (създава само липсващите; `--overwrite` е за
  разработка). **Деплоят го пуска сам**: `scripts/deploy.sh` → `npm run db:content` (= уроците с `--once`, с
  белег `content_ai_lessons` в SiteSetting — кои уроци са добавяни: новите влизат, изтритите не се връщат, +
  `db:fix:texts`). Ново
  съдържание за заварена база се закача там — не като отделна ръчна команда. Редът и групите: `src/lib/ai-guides.ts`. Ред „> …“ в текста е готово изречение, „>> …“ под него — примерен отговор, а
  „**Кажете в аптеката:**“ над него — на кого се казва (`splitPrompts` → `PromptList`). Файлове в `prisma/`
  не внасят от `src/` (в продукционния образ го няма). Всяко твърдение за Gemini/ChatGPT/BgGPT се
  преглежда на 3 месеца; `reviewedAt` слага човек от админа, след проба на истински телефон. Памятка: `/pechat/ai`.
  Тестове: `ai-guides.test.ts`, `deploy-content.test.ts`.
- **React #418 patch:** `npm run build`/`dev` first run `scripts/patch-react-replay.mjs`
  (React 19.3 hydration-replay fix inserted into Next's bundled react-dom; fails the build
  if the spot is missing). Remove it once Next ships React ≥ 19.3.

## Deployment

Docker Compose on a VPS behind Nginx; `scripts/setup-env.sh`, `scripts/deploy.sh`,
`scripts/init-letsencrypt.sh`. Scheduled data ingestion (news, transparency) via
authenticated `/api/ingest-*` endpoints. See `DEPLOY.md` and `ПРЕДИ-ПУСКАНЕ.md`.
