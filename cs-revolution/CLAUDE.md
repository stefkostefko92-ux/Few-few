# CLAUDE.md — Carbon Stealth VCC

Guidance for any agent working on this repo. Read this first.

## What this is
A **static multilingual site** (it/en/bg, ~427 pages) written by Python generators into `public/` and copied by
Vite to `dist/`. Vite bundles only the admin panel (`admin/index.html` → React). PHP-FPM backend in `api/`. There is
no SPA and no 3D engine on the public pages: the scenes are Blender renders moved with the scroll. Look: carbon
`#0A0C0E`, INK `#C9D1D6`, cyan `#00e5ff` as the one accent, chrome, Space Grotesk (Onest for Cyrillic).

## The design — „the thread“ (owner's choice, 2026-12-30)
One cyan thread runs through the whole site: it is woven into the cloth (hero) → becomes the light in the lift shaft
(tower: every floor is a solution, the cabin rides down with the scroll) → the carbon doors open → the device made of
layers, one real project per layer → the thread leaves the cloth (footer / contact form). Inner pages use the same
pieces: a dark photographic head (`k-land`, `k-roof`, floor of the tower or layer of the device, picked by section in
`static-theme.py`), a light body with „heading | text“ rows, the macro of the cloth at the end.

| File | What |
|---|---|
| `scripts/site_shell.py` | shared shell: nav, footer, closing strip, contact form, pictures with `?v=<hash>`, URLs and words per language |
| `scripts/generate-home.py` + `scripts/home/content.py`, `head-*.html` | the three homepages |
| `scripts/static-theme.py` | puts the shell and the layout on every generated page; `--off` takes them back to raw. `OWN` = pages with hand-written markup (404, status, test ×3), only their `<!--cs-*-->` markers are refreshed; `ALONE` = `offline.html` |
| `public/css/cs-site.css` · `cs-page.css` · `cs-home.css` · `cs-tool.css` | shared · inner pages · homepages · test/status/404 |
| `public/js/cs-site.js` · `cs-home.js` | menu, language memory, form, SW · scroll scenes |
| `public/brand/v4/` | the renders; sources and how to re-render → `marketing/blender/README.md` |

Rules that must survive any edit:
- Animate only `transform` / `opacity` / `background-position` / custom properties. The scroll drives the scenes; nothing
  loops (WCAG 2.2.2) and nothing blinks (2.3.1). Pointer effects only on `(hover:hover) and (pointer:fine)`.
- `prefers-reduced-motion`: whole thread, stepped scenes, no transitions. No JS: every project and all text are listed.
  Content never depends on JS and never sits in `<noscript>`.
- The LCP image is a still `<picture>` with a phone crop. Measured on 2026-12-30 with `tools/seo/prelaunch-audit.mjs`:
  100/100 on every page type, homepage ~300 KB on a phone. Do not trade that for an effect.
- No SVG for new assets, no icon fonts, no numbers 01/02/03 as decoration, no monospace labels over headings, text ≥13px.

**The logo is not to be changed (owner, 2026-11-13).** Do not re-render, re-interpret, restyle or replace it anywhere
(hero, nav, footer, icons, OG) unless the owner asks for exactly that. A 3D version was built, shown and **rejected**.

**Cache version.** nginx serves `.js/.css/.webp/.png` with `immutable, max-age=1y`, the service worker is cache-first for
them (`VERSION` in `public/sw.js`), and the names are fixed. So every URL carries `?v=<hash of the contents>`, written by
`site_shell.v()` / `img()`. Never reference such a file without it. After changing one: `bash scripts/regen.sh` (hundreds
of pages change — expected).

## Brand assets — `public/brand/` + root icons
All generated from the three logo renders (never hand-edit the PNGs): `logo.png`/`logo.webp`/`logo-nav*.webp` =
horizontal lockup at 2.35:1 (keep that ratio); `brand/cs-logo-*.webp` = square logo; `brand/cs-scene*.webp`,
`cs-poster.webp` = earlier logo scenes, kept; `og-image*.png`, `icon-*.png`, `apple-touch-icon.png`, `favicon.*` = derived.

## Navigation — one breakpoint for the whole site
At **900px and below** the nav is the menu button (`.nav-toggle`, made by `cs-site.js`); above it, the links. Same nav on
every page (`site_shell.nav`). The open menu scrolls on a short screen; Esc closes it and returns the focus.

## Build & regenerate
```bash
npm install
bash scripts/regen.sh                          # theme off → all post-processors → homepages → theme on (~1 min, idempotent)
bash scripts/regen.sh generate-pricing …       # the same, plus the named generators first
npx vite build                                 # public/ + admin → dist/
```
`regen.sh` is the only right order: the generators and post-processors work on **raw** pages, the theme goes on last. Run a
single script on themed pages and it will not find what it looks for. Changing only the look (CSS, shell, renders) →
`generate-home.py` + `static-theme.py` are enough. What the steps own:
- `seo-titles.py` — title/description/H1/keywords of the pages that sell, SOURCE OF TRUTH (map and evidence:
  `docs/KEYWORDS.md`; prices from `src/pricing.json`); `seo-keywords.py` — `<meta keywords>` where missing (≥5, „Carbon Stealth“).
- `solutions-nav.py` — the „part of“ line on service pages; `related-posts.py` — 3 closest posts + guides;
  `hreflang-xdefault.py` — x-default → EN; `it-accents.py` — Italian accents; `work-images.py` — project screenshots.
- `seo-index-policy.py` — only cities with a real client/office stay indexed; `geo-cases.py` — real projects on them;
  `service-depth.py` — web-development page, FAQ schema = visible FAQ.
- `adsense-inject.py` — consent bar + ads ONLY on blog and glossary; `stats-inject.py` — the cookie-free counter everywhere.
- `generate-blog-revised.py` — the 5 oldest articles, rewritten 2026-12-22 (overrides `generate-blog.py` for them).

`generate-casestudies.py` is safe to re-run. For the other generators prefer an exact replacement in the generator **and**
in the pages: a full re-run touches hundreds of files.
City pages: do NOT add more indexed "<service> <city>" pages — a city is indexable only with a real, verifiable project or
office there (`KEEP_CITIES` in `seo-index-policy.py`, content in `geo-cases.py`).
Homepage title, description and JSON-LD live in `scripts/home/head-{it,en,bg}.html`; the text in `scripts/home/content.py`.
`/` sends a visitor who arrives from outside to the language they chose before, or to `/bg/` from the Sofia time zone.
`/servizi/`, `/en/services/`, `/bg/uslugi/` have no page: nginx 301 → the solutions hubs.
Static generators use Python `.format()` — never inject brace-heavy JS into their templates; post-process the OUTPUT.
`/test/` prints data from the analysed site: everything that comes from it goes through `escapeHtml()`.

## Ads, consent, statistics
- **Ads live only in the blog and the glossary**, never on pages that sell. `public/js/cs-ads.js` asks first; before
  "Accept" and after "Reject" no request goes to Google. The choice is kept 6 months in `localStorage` (`cs_cookie`,
  `cs_cookie_at`); Global Privacy Control counts as "no", also over an older "Accept". Consent is withdrawn with one
  button on the cookie policy. The list of sections lives in two places that must match:
  `scripts/adsense-inject.py` and the `map $uri $cs_csp` at the top of `nginx/carbonstealth.conf` — outside them the
  CSP allows only our own sites.
- **Statistics are ours:** `cs-stats.js` → `api/stats.php` → one file of daily totals per day in `api/logs/`
  (`stats_YYYY-MM-DD.json`): views per page, referring site names, clicks on WhatsApp/phone/email and sent forms. No
  cookie, IP, browser, time or identifier, so there is no "unique visitors" number and there must not be one: adding any
  of these changes what the privacy and cookie policies promise. Totals are kept 13 months. The report (admin panel →
  Посещения) needs the admin session.
- **Retention runs in code:** `api/_retention.php` deletes contact requests (`contacts_YYYY-MM.log`, `leads.log`) after 24
  months and `/test/` results (`scans.log`) after 12, and strips IP/browser from old lines. The first request of the day
  triggers it (marker `retention.json`). Write a log line only through `cs_log_append` — same lock, so nothing is lost while
  a file is being trimmed. Change a period here → change privacy §5 and the `/test/` consent text in the three languages.
  Requests already delivered to the mailbox are not covered: those are deleted by hand.
- **Claims:** publish only what we can prove today. No uptime percentages, partner or certification badges, or project
  counts beyond the portfolio. The numbers of our AI agents and teams on the homepage, the AI page and `llms.txt` are
  counted from `.claude/agents/*.md` and `_teams.json` (37 and 11 on 2026-12-30), the automatic checks from the `guard-*`
  hooks in `.claude/settings.json` (10); a project's stack and size from its own code in this repo, not from an older text.
  When one changes, change it in `generate-solutions.py`, `home/content.py` and `llms.txt` together. Never name where the AI server is — "in the EU" is the whole statement.

## Production server — READ THE RUNBOOK
Deploy, live-patch, and troubleshooting are documented in
**`docs/OPERATIONS-RUNBOOK.md`**. Key facts you will need:
- Webroot `/var/www/carbonstealth.eu`; **PHP-FPM 8.5**, socket `/run/php/php8.5-fpm.sock`
  (NOT the generic `/run/php/php-fpm.sock` symlink — it points at another pool).
- The **`api/*.php` files must be deployed** alongside `dist/` — a static-only deploy
  leaves every `/api/*.php` returning `File not found.`
- **Admin = `/admin/`** (own Vite entry `admin/index.html` → `src/admin-main.jsx` →
  `src/AdminPanel.jsx`; Ctrl+Shift+A on the site just navigates there). Login is email +
  password (Argon2id) + 6-digit TOTP code (or a one-time recovery code) via
  `api/admin-auth.php`; the session is the `__Host-cs_admin` cookie (HttpOnly, Secure,
  SameSite=Strict, 30 min idle / 8 h absolute, stored server-side as sha256 in `api/logs/`).
  Every admin request (GET too) needs `X-CS-Admin: 1` + same Origin — SameSite=Strict does not
  stop sibling `*.carbonstealth.eu` subdomains. No cookie → 401, cookie without header → 403.
  Login attempts are booked before checking (one lock), so parallel guesses get ≤5 tries.
  State (`api/logs/admin_*.json`) is written atomically (tmp + rename, `*.lock`); recovery codes
  only work while the state carries their anchor (written by `cs-admin setup|recovery`) — lost or
  corrupt state stops them instead of reviving used ones. The SSE ticket is bound to the session
  (logout/revoke ends the stream). `/admin/` has its own strict CSP in nginx (`script-src 'self'`,
  `frame-ancestors 'none'`, no ad domains); the panel sends visitor IPs to no third party.
  Library: `api/_admin.php` (denied by nginx). Credentials live **only** on the server in
  `/etc/carbonstealth/admin.json` (root:www-data 0640), written by the root CLI
  `sudo cs-admin setup|password|recovery|revoke|status` (`server/cs-admin.php`, installed by
  `deploy-all.sh`). The password is typed by the owner on the server — never in chat, the
  repo or the archive. The old shared `CS_ADMIN_TOKEN` / `X-CS-Token` is **removed**.
- Quality gate: `php -l api/*.php server/*.php` · `php tests/admin-auth.test.php` (criteria К1–К13 in the header) ·
  `NODE_PATH=$(npm root -g) node tests/mobile-form.mjs` (contact form and closed menu on phones: every field tapped on 6 sizes, real sending; run after any change to the nav, the form or `cs-site.*`) · `php tests/contact.test.php` · `php tests/stats.test.php` (С1–С9) · `php tests/retention.test.php` (Л1–Л9) · `bash scripts/regen.sh` (second run = 0 changes) and `npx vite build` ·
  from the repo root `node tools/security/secret-scan.mjs`.
- SMTP goes through Gmail via `api/smtp-local.php` (git-ignored) + the dependency-free
  `api/smtp-native.php`. Needs a Google **App Password**. Outbound port 25 is not used (many VPS hosts block it) — 587/465 only. The server is at **netcup** (EU), not Hetzner.
- Users often want **no-download live patches**: apply via pasted shell commands
  (`base64 | tar` extract, `sed` on nginx, idempotent `python3` on static HTML), then
  ALWAYS commit the same change to the repo so the next deploy keeps it.

## Prices — one source of truth
Public prices on this site mirror `portfolio/src/pricing.mjs` in the monorepo (branch
`claude/carbon-stealth-portfolio-tufnlp` until merged; research in
`portfolio/docs/PRICING-RESEARCH.md`). **VAT convention (owner decision, 2026-09-17):** the
portfolio numbers are the Bulgarian GROSS prices (shown on `/bg/…` "с ДДС"); Italian and
English pages show NET prices = gross ÷ 1.20 rounded ("+ IVA" / "+ VAT", "IVA esclusa" /
"excl. VAT"). As of 2026-09-17 (gross → net): landing €790 → €658, business site
€1 890 → €1 575, e-commerce €2 190 → €1 825, SEO €290 → €242/month, hosting €15 → €13/month,
maintenance €69 → €58/month.
ERP (€5 000), custom software (€2 000), mobile apps (€3 000) and the ERP support
contract (€500/month with SLA) have no portfolio equivalent and stay as they are.
**No public "X% below market"** and no crossed-out market prices: the reference is our own estimate, so the 15% rule is
checked only inside the generator (`assert`). What we publish is the table of market ranges with its sources. Under every
price stands the other VAT figure (IT/EN: with VAT for private customers; BG: without VAT) — `otherVat` in the JSON.
The full price list (4 packages, add-ons, VAT rules, terms, FAQ, market table) is
generated by `scripts/generate-pricing.py` → `/prezzi/`, `/en/pricing/`, `/bg/ceni/` +
`src/pricing.json` (the homepage `#pricing` section is built from that JSON). Change numbers
there, then `bash scripts/regen.sh generate-pricing`.
"From €…" mentions also live in ~200 static pages + the generators + `scripts/home/` (text and JSON-LD) +
`llms.txt` — change them everywhere at once (regex over `public/**/index.html`, `scripts/generate-*.py`, `scripts/home/*`)
and bump the sitemap `lastmod` of every touched page.

## Hard rules
- Secrets (SMTP password, admin password / TOTP secret / recovery codes) **never** in the
  repo — `smtp-local.php` and `/etc/carbonstealth/admin.json` on the server only.
- No fake reviews, stats, clients, or testimonials — only real, verifiable facts.
- Develop on the designated feature branch; commit messages end with the required
  `Co-Authored-By` + `Claude-Session` footer.
- Prefer real verification (curl the endpoint, screenshot the page) over assuming.
