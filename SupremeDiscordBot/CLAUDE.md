# SupremeDiscordBot/ — Supreme Bot (Discord SaaS)

Multi-tenant Discord bot management SaaS: ticket systems, forms, applications,
knowledge base, round-robin assignment, white-label custom bots, per-server
subscriptions sold **only through Discord Premium Apps** (v3.3; Stripe = legacy). Root rules live in the repo-root `CLAUDE.md`.

_Stack: Node.js **plain JS (ESM)** · Express · discord.js v14 · React 18 + Vite ·
Prisma + PostgreSQL · Redis · Docker · nginx. Three packages under `SupremeDiscordBot/`:
`backend/` (API), `bot/` (Discord gateway), `frontend/` (React SPA)._

## Commands (each package has its own; `cd` into it)

```bash
# backend/ — Express API + Prisma
npm run dev            # nodemon src/index.js
npm run db:migrate     # prisma migrate dev   (db:deploy in prod)
npm test               # vitest run

# bot/ — discord.js gateway worker
npm run dev

# frontend/ — React + Vite  (serves 127.0.0.1:8080, host nginx/Caddy in front for TLS)
npm run dev
```

Full stack + Postgres + Redis come up via `docker-compose.yml`. See `README.md`
(port map) and `SECURITY.md`.

## Conventions (important)

- **Plain JavaScript, ESM** everywhere; validate input with **Zod**.
- **Payments are Discord-only (v3.3, owner decision 12.09.2026).** `lib/billing.js` is the
  single definition: `BILLING_PROVIDER=discord` (default) → Stripe checkout routes return
  410; only monthly Premium/White-label guild SKUs are sold; **no trial, no annual**
  (Discord supports neither). **Agency was removed in 3.18.0** — former seats got a free,
  dated White-label grant (`grantPlan`/`grantUntil`, `docs/AGENCY_REMOVAL_SPEC.md`). Grants come **only** from verified
  Discord entitlement events (`routes/discordEntitlements.js`); `SUBSCRIPTION_*` events
  store state only, never rights. Subscription status is mapped by the **live docs**
  (`0 active · 1 inactive · 2 ending`, `lib/discordSubscription.js`), not by
  `discord-api-types`. Verified facts + setup → `docs/DISCORD_MONETIZATION.md`.
- **Stripe is legacy but still money-critical.** Webhooks are **signature-verified on
  the raw body** and **idempotent by `event.id`**; grants are provisioned only through a
  verified webhook, never from a client redirect or client-supplied amount. The webhook
  route sits **outside** the rate limiter.
- **Privileged access = second factor (v3.4).** Staff roles need an enrolled + session-verified
  TOTP (`middleware/mfa.js`, own RFC 6238 impl in `lib/totp.js`) before `/api/admin`; destructive
  admin routes add `stepUp` (fresh ≤10 min, MAIN_OWNER). New admin routes go through the same
  chain — never mount an admin endpoint without `requireMfa`. Discord Developer Terms/Policy are
  requirements: clause→code map in `docs/DISCORD_COMPLIANCE.md`, gated by
  `discordCompliance.test.js` (DSR via `/privacy` + `lib/dsr.js`). **No AI (3.16.0, owner decision
  16.12.2026):** nothing is sent to a model provider; `aiRemoved.test.js` gates any comeback. Transcripts (`archiveHtml`) are written through
  `lib/transcriptAtRest.js` (`sealTranscript`/`openTranscript`) — never raw. Security events
  reach the owner via `lib/securityAlerts.js` (throttled DM), optional `ADMIN_IP_ALLOWLIST`.
- **Multi-tenant isolation.** Every query/mutation is scoped by `serverId` — never
  trust a client-supplied id (guard against cross-tenant IDOR on forms, verification,
  schedules, spawn).
- **Discord (discord.js v14):** least-privilege gateway intents; ready via
  `Events.ClientReady`; ephemeral replies via `MessageFlags`; `defer` long
  interactions; authorize privileged commands (`/ticket`, `/premium`, custom-bot).
  Harden any user-supplied regex (length cap + nested-quantifier guard) against ReDoS.
- **Secrets at rest:** Discord OAuth tokens are encrypted; fail-fast on placeholder
  secrets (never ship `POSTGRES_PASSWORD=changeme`). Init Sentry before instrumented
  libs (`instrument.js`).
- Legal/compliance artifacts live in `SupremeDiscordBot/legal/` (DPA, RoPA, breach procedure).
- Deployment: Docker Compose; ports bind to `127.0.0.1` only, TLS terminated by a
  host reverse proxy.
