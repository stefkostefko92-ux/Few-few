# Chrome Web Store — complete submission pack

Everything needed to publish **Supreme AdBlock** is in this repo and this
file. Follow it top to bottom; nothing else to figure out.

## 0. One-time prerequisites

- A Chrome Web Store **developer account** (one-time $5 fee):
  <https://chrome.google.com/webstore/devconsole>
- The privacy-policy + filter subdomain live (see `../server/README.md`):
  - `https://adblock.carbonstealth.eu/privacy`  ← Privacy Policy URL
  - `https://adblock.carbonstealth.eu/filters.json` ← filter updates

## 1. The upload package

```bash
bash tools/package.sh      # → dist/supreme-adblock-6.5.1.zip
```

Runtime files only (manifest, scripts, styles, rules, icons, locales). Docs,
tools, store art, server files are excluded, and the script verifies every
manifest-referenced file is present.

## 2. Graphic assets (all in `store/`)

> **Text in images (rejected once — „Red Nickel“, 5.1.3, for „100% free“ on a screenshot).**
> Screenshots, promo tiles and the listing video must not carry promotional keywords
> („free“, „100%“, „#1“, „new“, „best“, „recommended“, „unique“, „premium“…) nor claims about
> other products. Describe what the extension does. `tests/store.test.mjs` gates the slide
> text and the store cut of the video; the CWS video is `supreme-adblock-promo-<v>-store-web.mp4`
> (no comparison scene, no „free“).

| Asset | Size | File | Required |
|-------|------|------|----------|
| Store icon | 128×128 | `store/store_icon_128.png` | ✅ |
| Screenshots (5) | 1280×800 | `store/screenshots/screenshot-1..5.png` | ✅ (min 1; 5 preferred) |
| Small promo tile | 440×280 | `store/promo_small_440x280.png` | ✅ (items without it are listed after the ones that have it) |
| Marquee | 1400×560 | `store/marquee_1400x560.png` | needed to be featured in the store's marquee |

Google's image rules ("Supplying Images"), and how we meet them:
- **Icon** — 96×96 artwork with 16 px of transparent padding on 128×128, works on light and dark
  (a subtle light outer glow for dark backgrounds), front-facing, no edge. The same image is the
  package's `icons/icon128.png` (install dialog, chrome://extensions) and the store icon.
- **Promo tile and marquee** — no text (they are not per-language), saturated colours, no large
  white or light-grey areas (the store puts them on light grey), the whole area filled, clear edges,
  readable at half size, the brand rather than a screenshot: the 3D shield struck by lightning.
- **Screenshots** — 1280×800, square corners, full bleed, the real UI. Minimal text (a kicker, a
  two-part headline and one sentence, large enough to read at 640×400), and **locale-specific**:
  every language the store lists gets its own five, with the real popup and settings strings in that
  language and right-to-left layout for Arabic, Hebrew, Persian and Urdu.

Regenerate: `python3 tools/generate_icons.py` (icons; the artwork is the brand shield from
`store/brand/` — never a drawing made in-repo), `PW_ROOT=$(npm root -g) node tools/store_promo.mjs`
(promo tile + marquee: the 3D shield from `tools/popup_shield3d.mjs --hero` and the landing page's
storm), `python3 store/screenshots/build.py` (renders the real popup with demo numbers via headless
Chromium; see that script's header) and `python3 store/screenshots/build.py --locales` (the other
62 store languages → `dist/store-screenshots/<locale>/`, JPEG; captions in
`store/screenshots/i18n.json`; needs the Noto fonts for every script).

## 3. Listing fields (paste as-is)

- **Name:** `Supreme AdBlock – Ad Blocker` (= `extName` in `_locales/en`; bg/de/it carry one generic word after the dash, every other language stays `Supreme AdBlock`; the store takes it from the package)
- **Summary (132 max):**
  `Ad blocker for YouTube and the web: video ads, banners, pop-ups, trackers, cookie banners and anti-adblock walls.` (= `extDescription` in `_locales/en`; the store takes it from the package)
- **Category:** Privacy & Security (the store's category for ad and tracker blockers; the live
  listing still says *Tools* — change it in the dashboard, see §6)
- **Language:** English
- **Detailed description:** use the block in `docs/STORE_LISTING.md`.

## 4. Privacy tab (exact answers)

- **Single purpose:**
  `Content blocker: blocks ads, trackers and page annoyances (pop-ups, cookie prompts, distracting widgets) on the pages you visit.`
  (Covers every feature: cookie banners and the opt-in Focus switches are annoyances,
  not a second purpose — all Focus switches are off by default.)
- **Privacy Policy URL:** `https://adblock.carbonstealth.eu/privacy`
- **Data collection:** select **does NOT collect** for every category
  (no personally identifiable info, no health, no financial, no location, no
  web history, no user activity, no personal communications).
- **Disclosures — tick all three:**
  - I do not sell or transfer user data to third parties (outside approved use)
  - I do not use or transfer user data for purposes unrelated to the item's
    single purpose
  - I do not use or transfer user data to determine creditworthiness / lending

> Note on network requests: the extension fetches a public `filters.json`
> (ad/tracker domain names and CSS selectors) about twice
> a day. It sends **no user data** and executes **no remote code** — this is
> filter data, the same model established ad blockers use. The other requests
> are user-initiated: a filter-list URL the user pastes into *Import filter list*,
> and the four regional lists we may not redistribute (Bulgarian, Polish, Nordic,
> Serbo-Croatian), which the browser downloads from their authors only when the
> user turns one on — as text, then about once a day while on. None counts as data
> collection. The "Site broken?" report opens the user's own email app (mailto:);
> the extension sends nothing. Settings are
> stored locally; if the user enables *Sync across devices*, the browser mirrors
> settings to the user's own browser account via `storage.sync` (disclosed in
> the privacy policy).

## 5. Permission justifications (paste each)

- **declarativeNetRequest** — block ad/tracker network requests using bundled
  filter rules, add the Global Privacy Control header (`Sec-GPC: 1`, a fixed
  rule in the package, switchable in Settings) to the requests the browser sends,
  and send a navigation to a known malware site (the bundled URLhaus list) to the
  packaged warning page `blocked/blocked.html` instead.
- **declarativeNetRequestFeedback** — `declarativeNetRequest.getMatchedRules()`
  for the active tab only, to render the per-tab blocked count on the toolbar
  badge and, in the popup, how many requests each of our filter lists blocked on
  the page. No URL is read, stored, logged or transmitted; the breakdown is
  built on demand and discarded when the popup closes.
- **storage** — save the user's settings and counters locally. Since 6.1.0 the manifest also declares
  `storage.managed_schema` (`managed_schema.json`): on a browser managed by an organization, the extension
  reads the administrator's policy for it (protection level, allowed sites, features…) from managed storage
  and applies it locally. Nothing is sent; without a policy nothing changes.
- **alarms** — schedule the filter-list updates and the temporary-pause timer.
- **contextMenus** — the right-click "Block an element here" entry.
- **scripting** — register locally-bundled MAIN-world scripts that neutralise
  anti-adblock detectors (uBlock-style `##+js` scriptlets): `scriptlets/main.js`
  everywhere, and on each top-level domain the uBlock Origin filters cover, one data file
  `scriptlets/ubo/dNN.js` (that domain's part of the filters' table: host → routine name + arguments, as
  plain strings) followed by `scriptlets/ubo_engine.js`, which reads only the current page's host from it. All
  directive maps are baked at build time and ship in the package; nothing from the
  network can add or change a scriptlet directive. `insertCSS` applies the element-hiding style sheets of the filter lists
  the user turned on (bundled files). No code is fetched or `eval`-ed at runtime, no
  personal data is read, nothing is sent.
  On YouTube only, it also registers the bundled `youtube_main.js` (MAIN world,
  `document_start`) and the bundled style sheet `youtube_ads.css` — see the YouTube
  reviewer note below; on Twitch only, the bundled `twitch_main.js` (MAIN world,
  `document_start`) — see the Twitch reviewer note. And, unless the user
  switches Global Privacy Control off, the bundled `gpc.js` (MAIN world, every
  site except allowed ones), which only defines `navigator.globalPrivacyControl = true`.
  Since 6.0 the extension's own page scripts (`content.js`/`.css`, `cosmetic_generic.css`,
  `cookies.js`/`.css`, `antiadblock.js`/`.css`, `picker.js`/`.css` — isolated world, the same bundled
  files the manifest used to list) are registered here too, so the user's **protection level**
  decides where they run: Basic — none (network blocking only), Standard (default) — the top
  frame, Strict — every frame; globally or per site, chosen in Settings or the popup. `main.js`
  follows the same level (top frame / every frame / none); the uBO data stays in every frame.
- **host permissions `<all_urls>`** — a universal ad blocker must filter and
  cosmetically clean ads on every site the user visits; all processing is local.

> **Reviewer note (MAIN-world scriptlets).** The extension registers MAIN-world
> content scripts from this package only: `scriptlets/main.js` (plain, unminified,
> commented JavaScript) and, on each top-level domain, a data file `scriptlets/ubo/dNN.js`
> (that domain's part of the uBlock Origin filters' table: host → routine name + arguments, as
> plain strings; no functions)
> followed by `scriptlets/ubo_engine.js` — the same routines as `main.js`, built from the
> same `scriptlets/engine.js`, which looks up only the current page's host in that table,
> runs only its rows and does nothing else on a page that is not in it. It neutralises
> anti-adblock detectors — the same mechanism established ad blockers use for
> `##+js(...)`.
> `main.js` contains (a) a fixed set of **39 named routines** — `set-constant`,
> `abort-on-property-read/write`, `abort-current-script`, `abort-on-stack-trace`,
> `no-setTimeout-if`, `no-setInterval-if`, `no-requestAnimationFrame-if`, `addEventListener-defuser`,
> `json-prune`, `json-prune-fetch-response`, `json-prune-xhr-response`, `xml-prune`, `m3u-prune`,
> `no-fetch-if`, `no-xhr-if`, `no-window-open-if`, `window.name-defuser`, `refresh-defuser`,
> `remove-attr`, `remove-class`, `set-attr`, `href-sanitizer`, `remove-node-text`, `prevent-innerHTML`,
> `nowebrtc`, `noeval`, `noeval-if`, `nano-stb`, `nano-sib`, `nobab`, `nofab`, `popads-dummy`,
> `popads.net`, `alert-buster`, `set-cookie`, `remove-cookie`, `set-local-storage-item`,
> `set-session-storage-item` — and (b) a static table mapping hostnames to routine names plus arguments.
> Arguments are restricted by grammar (property names, CSS selectors, text
> needles; `set-constant` values come from a closed dictionary).
> Both the routines and the host table are **fixed in the package** (since 5.1.4):
> nothing downloaded can add, change or trigger a scriptlet directive, and
> `main.js` listens to no page or extension message. The routines run only the
> rows baked at build time; `node tools/build_scriptlets.mjs` reproduces `main.js`,
> `ubo_engine.js` and `ubo/*` byte for byte from `scriptlets/list.txt` and the bundled uBlock
> Origin filters.
> There is no `eval`, no `Function()`, no `<script src>`, and no code path that
> executes a string received over the network.
> `content_security_policy.extension_pages` is `script-src 'self'`.
>
> **Reviewer note (YouTube, `youtube_main.js`).** On `youtube.com` pages only, the
> service worker registers the bundled `youtube_main.js` as a MAIN-world
> `document_start` content script (id `sa-youtube`; plain, commented code). It
> removes YouTube's ad entries from the player and feed responses the page
> requests — the strings `"adPlacements"`, `"adSlots"` and `"playerAds"` are
> renamed in the response text before YouTube's own code parses it, so the
> player has no ads to show. To do that it wraps `fetch`, `XMLHttpRequest`
> (`open`/`send` and the response getters), `setTimeout` and the iframe
> `contentWindow`/`contentDocument` getters (so a new iframe's `fetch` is covered too)
> in a `Proxy` of the original function, and keeps `Function.prototype.toString`
> returning the native text, because YouTube refuses playback when it detects a
> modified function; when an error passes through one of these wrappers, the
> wrapper's own `chrome-extension://` line is removed from the error's stack, for
> the same reason. Since 5.7 (also wrapping `Promise.prototype.then`, and checking
> the player twice a second on watch pages), when YouTube's player reports an ad stitched into the
> video ("SSAP, AD") it calls the player's own `seekTo` to the end of that ad; when
> YouTube refuses playback (UNPLAYABLE, pointing at its ad-blocker help page) it
> reloads the clip in place with an adjusted `/player` request body (a few fixed
> fields, e.g. `clientScreen`, `params`); and a page callback that reacts to
> "abnormality detected" is not run. It reads no personal data, sends nothing,
> makes no network request of its own and never blocks the video servers — the one
> dynamic rule it adds blocks only a decoy `videoplayback` request whose `expire`
> time is already in the past (the rule takes values more than one to about thirteen
> days old; the decoy YouTube sends dates from 2020). It is skipped for the whole site while the user
> pauses protection, allowlists YouTube, or during the automatic 6-hour fallback
> after YouTube refuses playback. The only network-supplied input are optional extra
> field names and two on/off switches (plain strings and booleans, validated, from
> the signed `filters.json`).
>
> **Reviewer note (Twitch, `twitch_main.js`, 5.7).** Twitch stitches its video ads
> into the live HLS stream on its servers, and its player reads the playlists inside
> a Web Worker. On `*.twitch.tv` only, the service worker registers the bundled
> `twitch_main.js` as a MAIN-world `document_start` content script (id `sa-twitch`).
> It wraps the page's `Worker` constructor: only for Twitch's own video worker (a
> blob that imports `amazon-ivs-wasmworker`), it builds a new blob from **the source
> of a function in `twitch_main.js` itself** (`twitchWorker`, plus a JSON object of
> constants) followed by the player's own worker script, unchanged — the
> `importScripts(…amazon-ivs-wasmworker…)` line Twitch's page put in its blob, which
> the browser would have run anyway. Our part of the blob is all from the package.
> Like the YouTube script, it keeps `Worker`, the worker's `fetch` and
> `Function.prototype.toString` looking native and removes its own
> `chrome-extension://` line from an error's stack. Inside the worker the function reads the HLS
> playlists as text; when one lists ad segments, it asks Twitch (gql.twitch.tv,
> usher.ttvnw.net and the `*.ttvnw.net` playlist servers — the servers the player
> already uses; the request names the channel being watched) for the same channel as
> another Twitch player type and returns that playlist, or else the original one with
> the ad segments taken out. Requests go to Twitch only, carry Twitch's public web
> client id and no cookie or account token; nothing is sent to us or anyone else. It
> does not run while protection is paused or Twitch is allowlisted. No new permission.
>
> **Welcome page.** On first install only (not on updates) the extension opens
> its own local page `welcome/welcome.html`: how to pin it, what to do if a site
> breaks, and that nothing leaves the device. It also offers optional switches
> (cookie banners, a few Focus-mode lists), an import from another ad blocker's
> backup file (read locally) and the keyboard shortcuts. It requires nothing and
> sends nothing.
>
> **Malware warning page.** `blocked/blocked.html` is in `web_accessible_resources`
> only because Chrome redirects a navigation solely to a web-accessible page: a dynamic
> `redirect` rule (main_frame, the bundled URLhaus domains) sends the user there with
> the address after `#`. The page shows the site name, “Go back” and “Continue anyway”;
> continuing is checked by the service worker (http(s) only, the host must be on the
> list) and adds one session `allow` rule for that host. Inside a frame the page renders
> nothing, so another site cannot frame it to trick a click.
>
> **Global Privacy Control and shortcuts (5.5.0).** A fixed static ruleset
> (`rules/gpc.json`, one `modifyHeaders` rule) adds `Sec-GPC: 1` to requests, and
> `gpc.js` (MAIN world, bundled) defines `navigator.globalPrivacyControl` — the
> standard "do not sell or share my data" signal, on by default and switchable in
> Settings; neither runs on allowed sites or while paused. The manifest declares
> keyboard `commands` (blocking on this site on/off, pause, element picker); they
> act only on the active tab. Importing another blocker's backup reads the chosen
> file on the device and keeps only allowed sites and plain domain / `##` filter
> lines; nothing is sent anywhere.
>
> **Popup tips, summary and Share (5.6.0).** Two rare bottom cards, at most one per opening and never
> instead of the review card's own rules: "Sites breaking?" (once, when the user has allowed several
> sites, turned element hiding off on sites or paused often this week — it points to the one-site fixes)
> and a monthly summary built from the local daily counters (the data figure is labelled an estimate).
> Pause times are kept on the device only, without sites. "Share" copies the clean listing URL to the
> clipboard on a click; nothing is sent. No new permission.
>
> **Uninstall page and the pin tip (5.5.1).** For an install from the Chrome Web Store,
> `runtime.setUninstallURL` points to a fixed, static page,
> `https://adblock.carbonstealth.eu/bye` (help for a broken site, a reinstall link, an email
> address), with no parameters: no version, id or reason. Other stores get no uninstall page. The welcome page
> reads `action.getUserSettings().isOnToolbar` only to show whether its "pin it" tip is done.
>
> **Review request (5.1.8).** The popup has a small ★ “Rate” link in its footer
> and, at most twice (no earlier than 7 days after install and 1,000 blocked
> requests, at least 60 days apart), a dismissible card asking for a Chrome Web
> Store review. It is the same request for everyone (no rating gate), offers no
> incentive of any kind, never appears on websites or as a notification, and only
> opens this listing's reviews page in a new tab. One switch in Settings turns
> both off.
>
> **Remote rules (dynamic DNR).** The bundled rulesets in `rules/` are static
> and fully reviewable. In addition, the service worker may add **dynamic block
> rules** derived from the same signed **data** file: a list of ad/tracker
> **domain strings** only. Each entry is regex-validated, capped, and turned
> into a DNR rule by code that ships in the package. Ad networks rotate domains
> daily; without this the extension goes stale between releases. No rule JSON,
> no code and no selector logic is executed from the network.
>
> **Author-hosted filter lists (opt-in).** Four regional lists (Bulgarian, Polish,
> Nordic, Croatian) have no licence to redistribute, so they are not in the
> package. Only if the user switches one on does the browser download that
> list's text from its author (HTTPS URL fixed in `rules/lists.json`); the
> packaged converter `lib/abp2dnr.js` turns it into dynamic block rules and CSS
> selectors. Scriptlet lines in those lists are ignored. Data, never code.

## 6. Dashboard steps

The listing is **already live** (`chromewebstore.google.com/detail/chbjbiabkgocfbbfhednpbhfeipjcclk`),
so this is an **update of the existing item**, not a new one:

0. **Deploy the site first** (`sudo REF=main PROJECTS="adblock" bash /opt/few-few/current/deploy/fetch-deploy.sh`):
   the privacy policy with Google's Limited Use statement goes live, and `filters.json`
   (data only — no `scriptlets` key) is published with a fresh Ed25519 signature. Check
   `https://adblock.carbonstealth.eu/privacy` shows the Limited Use section before you submit.
1. Open the item → **Package → Upload new package** → `dist/supreme-adblock-6.5.1.zip`.
2. Refresh the listing (§3: description + the new feature bullets) **in every
   language that has its own description** — a package update does NOT replace the
   live text, and an old localised description still saying "100% free" fails the
   review again. **Delete every old screenshot and tile, in every language**, then
   upload the 5 screenshots + promo tiles (§2), and in every language its own 5 screenshots
   (`supreme-adblock-<version>-screenshots.zip`). The summary needs no edit: it is
   `extDescription` from the package.
3. **Video — not updated anymore** (owner's decision, 15 October 2026). Leave the listing's
   YouTube video field as it is; do not render or upload a new video for a release. The last
   render is the 5.1.8 store cut. If a video is ever changed by the owner's explicit request:
   only a store cut — **never** the full or the social cut (they carry "Free" and a comparison
   with other blockers: the "Red Nickel" rejection again).
4. **Store listing → URLs:** official URL `carbonstealth.eu` (the verified site), homepage
   `https://adblock.carbonstealth.eu`, support `https://adblock.carbonstealth.eu/support`.
5. Re-check the **Privacy practices** tab (§4) and paste the permission
   justifications (§5) — `tabs` was removed in 5.0.0, so delete its entry.
6. **Publisher identity:** the product, manifest and privacy policy say
   *Carbon Stealth*; the listing must show the same publisher name (Account →
   publisher display name) and the verified `carbonstealth.eu` site, otherwise
   it reads as impersonation. Account-level action, one time. (Done: the
   listing carries the **Established Publisher** badge.) **Trader status (EU DSA):**
   the listing shows "Non-trader" with a personal e-mail, while we publish as Carbon
   Stealth VCC and take donations — declaring as a trader (company details,
   `info@carbonstealth.eu`) is the consistent choice and an owner decision.
7. **Category → Privacy & Security** (Store listing → Category; already set since 12 October 2026 — keep it).
8. **Submit for review** — tick **deferred publishing** if you want to choose the moment
   the approved version goes live.
9. **After the update is live — nominate for the Featured badge** (Chrome Web Store
   **One Stop Support** → the Featured badge nomination option). Google's own
   criteria for a nomination, all met: an extension, published and public, owned by
   us, English supported, no active policy violations, core features without an
   account or payment. What the reviewers check — best practices, an intuitive UX,
   the latest platform APIs — is in §7. Badges can't be bought; a review takes time.

## 7. Pre-flight checklist

- [ ] `manifest.json` and `package.json` versions match (6.5.1)
- [ ] `bash tools/package.sh` passes — it refuses bundled filter lists older than 14 days
      (rebuild: `node tools/build_filters.mjs && node tools/build_scriptlets.mjs && node tools/build_who.mjs`)
- [ ] `PW_ROOT=$(npm root -g) node tools/twitch_check.mjs` exits 0 (live Twitch: the player's worker
      still contains `amazon-ivs-wasmworker`, our wrapper replaces it, a real ad playlist is cleaned;
      exit 3 = no ad showed up, run again). Run by hand — not in CI
- [ ] `npm test` (tests/) and `node tools/build_scriptlets.mjs --check` are green
- [ ] `PW_ROOT=$(npm root -g) npm run test:browser` is green — real Chromium, including the
      back/forward-cache check (the page is restored on Back, with the extension on)
- [ ] The extension pages pass axe (WCAG 2.2 AA) in both themes: popup, settings, welcome, report
- [ ] Zip loads via `chrome://extensions → Load unpacked` with **no** console errors
- [ ] Popup, settings, allowlist, picker, theme, pause, sync all work
- [ ] A normal site loads correctly; ads are blocked
- [ ] `https://adblock.carbonstealth.eu/privacy` and `/filters.json` return 200
- [ ] "Update now" in settings succeeds (or fails gracefully if not yet hosted)

Review usually takes a few days. To ship an update: bump the version in
`manifest.json` + `package.json`, rebuild, upload. Day-to-day fixes (new ad
networks, YouTube DOM changes) go into `filters.json` — no re-review needed.

## 8. Microsoft Edge Add-ons

The **same zip** as Chrome (`dist/supreme-adblock-<version>.zip`) — Edge runs Chromium MV3.

1. Partner Center → <https://partner.microsoft.com/dashboard/microsoftedge/> → **Create new extension** → upload the zip.
2. Availability: Public, all markets.
3. Properties: category *Productivity*; privacy policy URL `https://adblock.carbonstealth.eu/privacy`; website `https://adblock.carbonstealth.eu`; support `https://adblock.carbonstealth.eu/support`.
4. Store listings: Edge asks for a listing **per language packaged in `_locales`**. Use
   `docs/listing/<lang>.txt` for every language — they never mention another browser
   (Edge policy 1.1.2 forbids it; the long texts in `docs/STORE_LISTING.md` do mention
   Chrome, so do NOT paste those into Edge). Screenshots: the same 1280×800 files.
   Search terms (≤7, ≤30 chars each): `ad blocker`, `block ads`, `youtube ad blocker`,
   `tracker blocker`, `cookie banner blocker`, `popup blocker`, `Carbon Stealth`.
5. Notes for certification: paste the reviewer note from §5 (MAIN-world scriptlets, remote
   rules = data) — Edge reviews the same things Chrome does. Edge policy 1.2 asks why DNR
   rules come from the network: ad networks rotate domains daily; the remote file holds
   domain names only, is Ed25519-signed, and the author-hosted lists are opt-in.

## 9. Firefox Add-ons (AMO)

`bash tools/package.sh` also builds `dist/supreme-adblock-<version>-firefox.zip`: the same
files, only the manifest differs (event-page background with the two shared classic scripts
listed first, Gecko id `supreme-adblock@carbonstealth.eu`, Firefox 128+ for MAIN-world
scripting, `data_collection_permissions: none`).

Check before upload: `npx web-ext@8 lint --source-dir <unzipped firefox zip>` — expected:
0 errors; warnings only for `getMatchedRules` (not in Firefox: the popup hides the per-list
log there) and "coin miner" hits in EasyPrivacy/AdGuard French (they are **block** rules for
miner domains — say so in the reviewer notes).

1. <https://addons.mozilla.org/developers/> → **Submit a New Add-on** → On this site.
2. Upload the Firefox zip. **Source code is required** (AMO policy: machine-generated
   files need their source): `scriptlets/main.js` and `scriptlets/ubo/*` are generated.
   Upload `dist/supreme-adblock-<version>-source.zip` (built by `tools/package.sh` with
   `git archive` from the committed tree — not the working folder, which holds `dist/` and
   `_metadata/`). Reviewer note: `node tools/build_scriptlets.mjs` reproduces `main.js` and
   `ubo/*` byte for byte; `rules/*.json`, `cosmetic_*.json` and `scriptlets/list_ubo.txt`
   are a recorded snapshot of the upstream lists (sources, dates and SHA-256 in
   `THIRD_PARTY_NOTICES.txt`) — a fresh `build_filters.mjs` downloads today's lists and so
   gives different bytes. Since 6.5 the per-site cosmetic data is split into parts,
   `rules/cosmetic/<list>/NN.json` (by a hash of the site name, so the background reads only
   the part of the site in front of it), and each list has a `keys.bin`: the sorted 32-bit
   hashes of its site names (uint32 little-endian) — data written by `build_filters.mjs`, not
   code. No minification, no bundler.
   Description: for AMO drop the Manifest V3 history paragraph (it is about Chrome) and any
   mention of Chrome — use the text of `docs/listing/<lang>.txt`.
3. Privacy policy, homepage, support: as above. Data collection: none.

## 10. Opera Add-ons

The **same zip** as Chrome. Free account at <https://addons.opera.com/developer/>; the steps, the
screenshot size (up to 800×600 — the kit carries `opera/screenshot-1…5.png`, 800×500) and Opera's
acceptance criteria are in `docs/OPERA.md`.

## 11. Safari

Needs a paid Apple Developer Program membership — on hold by the owner's decision (6 November 2026).
What it would take: `docs/SAFARI.md`.
