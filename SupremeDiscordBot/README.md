# Supreme Bot — Discord SaaS Platform

Multi-tenant Discord bot management SaaS. Ticket systems, forms, applications,
knowledge base, round-robin assignment, white-label bots, per-server subscriptions sold through Discord Premium Apps.
No artificial intelligence: the product sends no content to a model provider (removed in 3.16.0).

**Stack:** Node.js · React 18 · Discord.js v14 · PostgreSQL · Redis · Docker · nginx

---

## Port Map (chosen to avoid VPS conflicts)

| Service  | Host port | Container port | Notes |
|----------|-----------|----------------|-------|
| Frontend | `127.0.0.1:8080` | 8080    | Localhost-only — put host nginx/Caddy in front for SSL |
| Postgres | —         | 5432           | Internal only — admin: `docker compose exec postgres psql -U bot discordbot` |
| Redis    | —         | 6379           | Internal only — admin: `docker compose exec redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli'` |
| Backend  | —         | 3000           | Internal only, reached via frontend nginx |
| Bot      | —         | 3001           | Internal only, called by backend |

These ports avoid conflicts with other services on the same host: `3002` (syndicate_backend), `3100/4100/4101` (ERP), `4000` (nexus), `4180` (sklad), `5000` (tretimart), `5432/5433/5434` (existing postgres), `5173` (syndicate_frontend), `6379/6380` (existing redis).

---

## Quick Deploy on the server (`vps.carbonstealth.eu`)

> The canonical production path is `deploy/fetch-deploy.sh` → `deploy/autodeploy.sh`
> (see the root `CLAUDE.md`). Those two scripts live at the **root of the Few-few
> monorepo**, not inside `SupremeDiscordBot/` — a copy of this folder alone does not
> include them. Standalone installs use `./deploy.sh` in this folder (Docker Compose,
> with the placeholder-secret checks) or the manual steps below for a fresh box.
>
> **Before the first start:** the backend refuses to boot with the example values from
> `backend/.env.example` (secrets, `ENCRYPTION_KEY`, Discord IDs), and the production
> frontend build refuses the example company name / legal e-mail / client ID from
> `frontend/.env.example` — set real values first.

```bash
# 1. Upload from your local machine
scp -r SupremeDiscordBot/ root@vps.carbonstealth.eu:/opt/supremebot
ssh root@vps.carbonstealth.eu
cd /opt/supremebot

# 2. Create all .env files
cp .env.example               .env
cp backend/.env.example       backend/.env
cp bot/.env.example           bot/.env
cp frontend/.env.example      frontend/.env

# 3. Generate secrets
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# → paste into backend/.env → ENCRYPTION_KEY

openssl rand -base64 32
# → paste SAME VALUE into backend/.env → API_SECRET AND bot/.env → API_SECRET

openssl rand -base64 32
# → paste into backend/.env → SESSION_SECRET

openssl rand -base64 24 | tr -d '/+='
# → paste into .env → POSTGRES_PASSWORD (and update backend/.env DATABASE_URL to match)

openssl rand -base64 24 | tr -d '/+='
# → paste into .env → REDIS_PASSWORD
# → AND into backend/.env + bot/.env → REDIS_URL="redis://:<that value>@redis:6379"
#   (Redis runs with --requirepass; compose fails fast if REDIS_PASSWORD is unset.
#    On an existing server autodeploy.sh generates it and rewrites both REDIS_URLs.)

# 4. Fill in Discord credentials + SKU ids (see tables below)

# 5. Deploy
chmod +x deploy.sh
./deploy.sh
```

The deploy script will:
1. Verify all `.env` files exist and have no placeholder values
2. Build & start Docker services
3. Wait for backend to become healthy (migrations run automatically at container start)
4. Register Discord slash commands

---

## Environment Variables

### `.env` (docker-compose)

| Variable | Required | Default |
|---|---|---|
| `POSTGRES_DB` | ✅ | `discordbot` |
| `POSTGRES_USER` | ✅ | `bot` |
| `POSTGRES_PASSWORD` | ✅ | — (required, no safe default) |
| `REDIS_PASSWORD` | ✅ | — (required, no safe default; must match `REDIS_URL` in backend/.env and bot/.env) |

### `backend/.env`

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | `postgresql://bot:PASS@postgres:5432/discordbot` — use `postgres` (service name), NOT `localhost` |
| `SESSION_SECRET` | ✅ | 32+ char random |
| `ENCRYPTION_KEY` | ✅ | **64 hex chars** — AES-256-GCM key for everything sealed at rest: ticket messages (text, original text, attachments), close reasons and feedback, application answers and review notes, transcripts, Discord OAuth tokens, custom bot tokens, 2FA secrets, webhook URLs and secrets, Discord server backups. **Never regenerate on a live server** — a lost key makes that data and every backup of it unreadable. Keep it offline, apart from the backup passphrase (`deploy/BACKUP.md` §1а) |
| `DISCORD_CLIENT_ID` | ✅ | From discord.com/developers → OAuth2 |
| `DISCORD_CLIENT_SECRET` | ✅ | From discord.com/developers → OAuth2 |
| `DISCORD_REDIRECT_URI` | ✅ | `https://yourdomain.com/api/auth/callback` |
| `MAIN_OWNER_ID` | ✅ | Your Discord user ID (grants platform admin) |
| `API_SECRET` | ✅ | Must match `bot/.env` exactly |
| `FRONTEND_URL` | ✅ | `https://yourdomain.com` (no trailing slash) |
| `BOT_API_URL` | ✅ | `http://bot:3001` |
| `BILLING_PROVIDER` | ➖ | `discord` (default — only Discord Premium Apps sells; Stripe checkout → 410) · `stripe` · `both` |
| `DISCORD_SKU_PREMIUM` | ✅ | Guild subscription SKU id (Developer Portal → Monetization); also in `bot/.env` |
| `DISCORD_SKU_WHITELABEL` | ✅ | Guild subscription SKU id |
| `STRIPE_SECRET_KEY` | ➖ | Legacy subscribers only (webhook + portal); no new purchases |
| `STRIPE_WEBHOOK_SECRET` | ➖ | From Stripe Dashboard → Webhooks (legacy) |
| `MFA_ENFORCE_STAFF` | ➖ | Default `true`: staff roles need a TOTP second factor before the admin console |
| `ADMIN_IP_ALLOWLIST` | ➖ | Optional: comma-separated IPs/CIDRs allowed to reach `/api/admin` (binary match, IPv4/IPv6) |
| `SECURITY_ALERTS_DM` | ➖ | Default `true`: DM the owner on brute-force blocks, MFA changes, denied admin IPs, full erasures |
| `VERIFICATION_ATTEMPT_RETENTION_DAYS` | ➖ | Default `90`: verification attempts older than this are deleted nightly |
| `BOT_TOKEN` | ⚠️ | Same token as `bot/.env` — needed for round-robin member checks (one member at a time) |
| `REDIS_URL` | ➖ | `redis://:<REDIS_PASSWORD>@redis:6379` — status page cache health check |
| `SENTRY_DSN` | ➖ | Error monitoring |

### `bot/.env`

| Variable | Required | Notes |
|---|---|---|
| `BOT_TOKEN` | ✅ | Discord bot token |
| `DISCORD_CLIENT_ID` | ✅ | Same as backend |
| `API_URL` | ✅ | `http://backend:3000/api` |
| `API_SECRET` | ✅ | Must match `backend/.env` |
| `BOT_API_PORT` | ✅ | `3001` |
| `FRONTEND_URL` | ✅ | `https://yourdomain.com` |
| `ARCHIVE_BASE_URL` | ✅ | `https://yourdomain.com` |
| `REDIS_URL` | ✅ | `redis://:<REDIS_PASSWORD>@redis:6379` (Docker internal; the password must match `REDIS_PASSWORD`) |
| `SENTRY_DSN` | ➖ | Optional |

### `frontend/.env`

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_URL` | ✅ | `/api` (proxied by nginx) |
| `VITE_CLIENT_ID` | ✅ | Discord client ID |
| `VITE_COMPANY_NAME` | ✅ | Shown in legal pages |
| `VITE_COMPANY_COUNTRY` | ✅ | Shown in legal pages |
| `VITE_CONTACT_EMAIL` | ✅ | Legal contact |

The support server link is **not** an environment variable. Every "Support" link — the
bot's buttons, the dashboard and the site — points to `/support`, which the backend
redirects to the invite the Main Owner sets in the admin console (**Admin → System →
Support server invite**). Saving asks Discord whether the invite exists and never
expires; until one is saved, `/support` opens the guides at `/docs`. Leave the bot's
`SUPPORT_URL` unset so it keeps following that address.

---

## Host Nginx Reverse Proxy (for SSL)

Put this in front of the container's `:8080`. Example `/etc/nginx/sites-available/supreme.conf`:

```nginx
server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    # Stripe webhooks can be large — raise max body size
    client_max_body_size 2M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}

server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$host$request_uri;
}
```

Then: `sudo ln -s ../sites-available/supreme.conf /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx`.

---

## Post-Deploy Configuration

### 1. Discord OAuth2 Redirect URI
```
discord.com/developers → Applications → Your App → OAuth2 → Redirects
Add: https://yourdomain.com/api/auth/callback
```

### 2. Discord Bot Privileged Intents
```
discord.com/developers → Your App → Bot
Enable:
  ✓ Server Members Intent
  ✓ Message Content Intent
```

Bot invite URL (replace `CLIENT_ID`). `permissions=2252195219238096` is the
least-privilege bitmask for everything except the bait channel (15 permissions, see
`bot/src/utils/permissionCheck.js` `INVITE_PERMISSIONS_INT`) — **never** invite with
`permissions=8` (Administrator):
```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot+applications.commands&permissions=2252195219238096
```
The bait channel (`/bait`) additionally needs **Ban Members** (kick or ban) or **Timeout
Members** (timeout). They are deliberately not in the invite: grant them to the bot's role by
hand, only on a server that turns the bait on.

### 3. Discord Premium Apps (the only way to buy)
Follow `docs/DISCORD_MONETIZATION.md`: verified Team-owned app, two monthly guild SKUs,
SKU ids in both `.env` files. Entitlements arrive over the bot's gateway — no webhook to configure.
Ready-to-paste answers for App Verification, the Privileged Intent review (10,000+ users,
renewed yearly) and Premium onboarding: `docs/DISCORD_VERIFICATION.md`.

### 3a. Stripe Webhook (legacy subscribers only)
```
Stripe Dashboard → Developers → Webhooks → Add endpoint
URL: https://yourdomain.com/api/stripe/webhook
Events:
  - checkout.session.completed
  - invoice.paid
  - invoice.payment_failed
  - customer.subscription.deleted
  - customer.subscription.updated
```

Copy the signing secret → `backend/.env` → `STRIPE_WEBHOOK_SECRET`, then restart backend.

---

## Architecture

```
Internet
    │
    ▼
Host nginx (SSL terminate)
    │
    ▼
Frontend container :8080 (nginx + built React SPA)
    │
    ├── /api/* ─────────► Backend container :3000 (Express + Prisma)
    │                          │
    │                          ├── Postgres :5432 (internal)
    │                          ├── Redis    :6379 (internal)
    │                          └── Bot      :3001 (internal, for panel spawns etc.)
    │
    └── /*      ─────────► React SPA (built at image build time)
```

Only `frontend:8080` is exposed to the host (on `127.0.0.1`). Postgres and Redis have no host port since 23.10.2026 — backups, autodeploy and vpsdash already reach them through `docker exec`, and a loopback port is still open to every local process on a shared VPS. The backend, bot and frontend containers run with a read-only root filesystem (only `/tmp` is writable, in memory), and `deploy.sh` pulls fresh base images on every deploy.

---

## Management

```bash
# Status
docker compose ps

# Logs
docker compose logs -f          # all
docker compose logs -f backend  # specific

# Restart one service
docker compose restart backend

# Update after code change
./update.sh

# Stop everything (data preserved)
docker compose down

# Destroy everything including data (DESTRUCTIVE)
docker compose down -v

# DB shell
docker compose exec postgres psql -U bot -d discordbot

# Run migrations manually
docker compose exec backend npx prisma migrate deploy

# Re-register slash commands
docker compose exec bot node src/deploy-commands.js

# Run tests
docker compose exec backend npm test
docker compose exec bot     npm test
```

---

## Features

### Free Tier
- 1 ticket panel, 2 forms with 5 questions each, 1 verification panel (numbers = `backend/src/lib/premium.js` BASE_LIMITS)
- HTML transcripts (retention chosen by the server: 7, 14 or 30 days; default 30)
- Core slash commands
- Temporary roles: `/tr` gives a role for a number of hours or days (`1h`, `1d`), `/trleft` shows the time left, and the dashboard list sorts by role or time left (up to 2000 active per server)
- **Server Season game (v50):** levels/XP from activity events (never message text), `/daily` sparks with streaks, server shop, 5 level roles, 5 shop items, common/uncommon companions (1 slot), 1 weekly server quest, counting channel (`/count` or mentioning the bot with the number — a plain number is not read), weekly trivia

### Premium (€4.99/server/month, sold through the Discord store — no trial)
- 50 panels, 50 forms, 50 questions per form, 10 verification panels (PREMIUM_LIMITS)
- HTML transcripts (retention up to 90/180/365 days or forever, chosen by the server) + real PDF export (pdfkit) + CSV export
- Round-robin ticket assignment (explicit staff list, max 25)
- White-label bot (custom name, avatar, token — AES-256-GCM encrypted)
- **Server Season:** 100 level roles, 50 shop items, unlimited companion slots + all rarities incl. seasonal, 3 active quests, daily trivia + knowledge-base questions, `/wyr` and `/tod`

---

## Slash Commands

The full, searchable reference is the [/commands](https://supremebot.carbonstealth.eu/commands) page and `/help` in Discord. Source of truth: `bot/src/utils/commandsCatalog.js` (the frontend keeps an identical copy in `frontend/src/data/commandsCatalog.js`).

| Area | Commands |
|---|---|
| Tickets | `/new`, `/ticket add\|remove\|claim\|unclaim\|close\|priority\|move`, `/rename`, `/escalate`; context menus "Create ticket from message", "Open ticket for user" |
| Canned replies | `/tag use\|add\|remove\|list`; context menu "Reply with tag" |
| Panels and setup | `/panel spawn <name>`, `/setup wizard`, `/setup sync` |
| Forms | `/apply <form>`, `/form spawn <name>`, `/form review <id> approve\|deny` |
| Protection | `/bait setup\|disable\|status` |
| Community | `/poll`, `/giveaway start\|end\|reroll`, `/admin sticky set\|remove`, `/admin schedule add\|list\|remove`, `/tr`, `/trleft` |
| Server | `/premium status`, `/premium custombot`, `/premium export`, `/debug`, `/stats`, `/help` |
| Server Season | `/daily`, `/profile`, `/leaderboard`, `/shop`, `/quest`, `/spawn`, `/trivia`, `/wyr`, `/tod`, `/companion list\|info\|feed\|activate\|trade\|release\|train\|attack\|pvp` |
| Privacy | `/privacy info\|delete` |

`/premium status` and `/companion info` exist in `bot/src/commands/` but are not yet in the catalog, so `/commands` and `/help` do not list them.

Customer guides (English): `/docs` — source in `frontend/src/data/docsPages.js`.

---

## Legal Pages
Served by the frontend SPA at `/terms`, `/privacy`, `/cookies`, `/eula`. Content pulled from `VITE_COMPANY_*` env vars at build time.

---

## Security
- AES-256-GCM encryption for custom bot tokens in DB
- Session cookie: `__Host-sid` in production (Secure, Path=/, no Domain — cannot be planted from a subdomain or over HTTP), HttpOnly, SameSite=Lax, signed; `sid` in local development
- Rate limiting: 200/min global, 20/15min auth, 600/min bot-internal
- Helmet.js HTTP security headers (HSTS in production, 1-year max-age)
- Discord OAuth2 token auto-refresh on expiry
- Admin destructive actions require `?confirm=true`
- Postgres and Redis publish no host port at all — reachable only from containers on the Compose network (`docker-compose.yml`)
- `.dockerignore` prevents `.env` and `node_modules` from leaking into images

---

## Production Fixes Applied

This build includes the following fixes over the original codebase:
1. Prisma initial migration regenerated with complete DDL (was empty — only enums)
2. `formSession.js` — fixed runtime crashes from undefined `activeSessions`
3. `auth.js` logout — now clears the correct session cookie (`__Host-sid` in production, `sid` in local development)
4. Added `/api/bot/application/:id/review` so Discord review buttons actually work (was 401)
5. Stripe `current_period_end` — handles new API (`items.data[0].current_period_end`)
6. Removed fake PDF endpoint in `tickets.js` (real one is in `export.js` via pdfkit)
7. `docker-entrypoint.sh` runs `prisma migrate deploy` on every container start
8. Ports remapped to avoid conflicts with other VPS services
9. Nginx reverse proxy built into frontend container
10. Postgres/Redis publish no host port (container network only)
11. `.dockerignore` files added
12. Prisma CLI moved to dependencies (was devDependency but needed at runtime)
13. Helmet — HSTS added, body size limited to 1MB
