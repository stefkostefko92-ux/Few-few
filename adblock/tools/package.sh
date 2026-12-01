#!/usr/bin/env bash
# Build the Chrome Web Store upload zip.
# Everything in the repo ships except dev-only files, so a new runtime file
# can never be left out of the package by mistake.
set -euo pipefail

# Base is the extension folder (this script lives in <ext>/tools/), so the build
# lands in <ext>/dist/ even inside a monorepo.
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p dist
ver="$(node -p "require('./package.json').version" 2>/dev/null || echo dev)"
out="dist/supreme-adblock-$ver.zip"
rm -f "$out"

# Fail early if the generated scriptlet bundle is stale (engine.js/list.txt
# edited without a rebuild) — a set-euo pipefail abort with a clear message.
node tools/build_scriptlets.mjs --check

# -X: no Unix extra fields (uid/gid/mode) — the Windows 11 Explorer extractor
#     has refused such archives with "access denied to the compressed folder";
# -D: no directory entries — nothing for an extractor to trip on, Chrome does not need them.
zip -r -X -D "$out" . \
  -x '.git/*' '_metadata/*' 'node_modules/*' 'dist/*' 'tools/*' 'docs/*' 'store/*' 'server/*' \
     'scriptlets/engine.js' 'scriptlets/list.txt' 'scriptlets/list_ubo.txt' 'scriptlets/scriptlet_meta.json' 'rules/popup_hosts.json' 'tests/*' \
     '*.md' 'package.json' '.gitignore' '*/.DS_Store' '.DS_Store' \
  >/dev/null

echo "Built $out"

# Sanity check: every file the manifest references must be in the zip.
node - "$out" <<'NODE'
const { execSync } = require("child_process");
const m = require("./manifest.json");
const zip = execSync(`unzip -Z1 "${process.argv[2]}"`).toString();
const refs = new Set();
(m.content_scripts || []).forEach(cs => [...(cs.js||[]), ...(cs.css||[])].forEach(f => refs.add(f)));
(m.web_accessible_resources || []).forEach(w => (w.resources||[]).forEach(f => refs.add(f)));
if (m.background?.service_worker) refs.add(m.background.service_worker);
Object.values(m.icons || {}).forEach(f => refs.add(f));
if (m.action?.default_popup) refs.add(m.action.default_popup);
if (m.options_ui?.page) refs.add(m.options_ui.page);
(m.declarative_net_request?.rule_resources || []).forEach(r => refs.add(r.path));
// Registered dynamically via chrome.scripting (not in the manifest), so add it
// explicitly — otherwise a forgotten `build_scriptlets.mjs` ships without it.
refs.add("scriptlets/main.js");
refs.add("scriptlets/ubo_engine.js"); // registered after each uBO data chunk (6.0: no duplicate host list)
refs.add("scriptlets/policy.js"); // importScripts() in the service worker
refs.add("youtube_main.js");          // registered by the service worker (MAIN world, YouTube)
refs.add("youtube_ads.css");          // registered by the service worker with it (sa-youtube-css)
refs.add("twitch_main.js");           // registered by the service worker (MAIN world, Twitch)
refs.add("spotify_main.js");          // registered by the service worker (MAIN world, Spotify web player)
refs.add("spotify_ads.css");          // registered by the service worker with it (sa-spotify-css)
refs.add("resources/noop-1s.mp3");    // the answer of the Spotify ad-host redirect rules (WAR resources/*)
refs.add("lib/abp2dnr.js");       // importScripts() — author-hosted lists
refs.add("gpc.js");               // registered by the service worker (MAIN world, Global Privacy Control)
refs.add("scriptlets/entities-off.js"); // registered by the SW while the uBO list is off
refs.add("lib/foreign.js");       // Settings + welcome: import from another ad blocker
// 6.0: the page scripts are registered by the SW by protection mode (lib/modes.js), not the manifest
["scriptlets/policy.js", "content.js", "content.css", "cosmetic_generic.css", "cookies.js", "cookies.css",
 "antiadblock.js", "antiadblock.css", "picker.js", "picker.css", "lib/modes.js"].forEach((f) => refs.add(f));
refs.add("blocked/blocked.js"); refs.add("blocked/blocked.css"); // the warning page instead of a malware site
refs.add("report/report.html");   // opened from the popup
refs.add("popup/companies.js");   // the company behind each host in "Connections on this page"
refs.add("popup/aurora.js");      // the live background behind the glass, loaded by popup.js after first paint
refs.add("lib/who.js"); refs.add("rules/who.json"); refs.add("options/who.js"); // 6.0 "Who we stopped"
refs.add("lib/managed.js"); refs.add("managed_schema.json"); refs.add("rules/passive.json"); // 6.1 policies, what counts as blocked
refs.add("welcome/welcome.html"); refs.add("welcome/welcome.js"); refs.add("welcome/welcome.css"); // first install
refs.add("THIRD_PARTY_NOTICES.txt"); // linked from Settings; list licences ask for it
refs.add("licenses/*");            // the licence texts the notices point to
const zipFiles = zip.split("\n").filter(Boolean);
const has = (f) => f.endsWith("/*")
  ? zipFiles.some(z => z.startsWith(f.slice(0, -1)) && z !== f.slice(0, -1)) // glob: поне 1 файл с този префикс
  : zipFiles.includes(f);
const missing = [...refs].filter(f => !has(f));
if (missing.length) { console.error("MISSING from package:", missing); process.exit(1); }
// Every licence text the shipped notices point to must ship too (GPL/AGPL/CC BY-SA/MPL/Apache/MIT
// ask for the text with the work) — "licenses/ is not empty" used to be the whole check.
const notices = execSync(`unzip -p "${process.argv[2]}" THIRD_PARTY_NOTICES.txt`).toString();
const named = [...new Set([...notices.matchAll(/licenses\/[\w.-]+\.txt/g)].map((x) => x[0]))];
const noText = named.filter((f) => !zipFiles.includes(f));
if (!named.length || noText.length) { console.error("Licence texts named in THIRD_PARTY_NOTICES.txt but not in the package:", noText.length ? noText : "(none named)"); process.exit(1); }
// A bundled list without any licence text must at least carry the author's recorded terms.
const bare = notices.split("\n\n").filter((b) => /\n  Retrieved /.test(b) && !/full text: licenses\//.test(b)).map((b) => b.split("\n")[0]);
if (bare.length) { console.error("Bundled lists with no licence text in licenses/:", bare); process.exit(1); }
// Dev-only trees must never ship, and packaged JS must be eval-free (Web Store: no remote code).
const devLeak = zipFiles.filter(z => /^(tests|tools|docs|store|server|dist|node_modules)\//.test(z));
// „_" в началото е запазено за Chrome: _metadata/ е локалният DNR кеш, който Chrome пише
// при „Load unpacked" (тестовете) — 4+ MB бинарни файлове, които не бива да се качват.
const reserved = zipFiles.filter(z => /^_/.test(z) && !z.startsWith("_locales/"));
if (reserved.length) { console.error("Reserved _ paths leaked into package:", reserved.slice(0, 5)); process.exit(1); }
if (devLeak.length) { console.error("DEV files leaked into package:", devLeak); process.exit(1); }
const evalHits = zipFiles.filter(z => z.endsWith(".js")).filter(z => /\beval\s*\(|new\s+Function\s*\(/.test(execSync(`unzip -p "${process.argv[2]}" "${z}"`).toString()));
if (evalHits.length) { console.error("eval/new Function in package:", evalHits); process.exit(1); }
console.log("Package contains every manifest-referenced file; no dev trees; no eval/new Function.");
NODE

# ---- Firefox (AMO) variant ----------------------------------------------------
# Same files; only the manifest differs: Firefox MV3 runs the background as an
# event page (background.scripts — no service worker, no importScripts, so the two
# shared classic scripts are listed first), needs a Gecko id, has world:"MAIN"
# scripting from 128, and AMO asks for the data-collection declaration ("none").
ff_out="dist/supreme-adblock-$ver-firefox.zip"
rm -f "$ff_out"
ff_tmp="$(mktemp -d)"
trap 'rm -rf "$ff_tmp"' EXIT
unzip -q "$out" -d "$ff_tmp"
node - "$ff_tmp/manifest.json" <<'NODE'
const fs = require("fs");
const p = process.argv[2];
const m = JSON.parse(fs.readFileSync(p, "utf8"));
m.background = { scripts: ["scriptlets/policy.js", "lib/abp2dnr.js", "lib/modes.js", "lib/who.js", "lib/managed.js", "background.js"] };
// gecko_android: без него AMO не показва разширението във Firefox за Android (Extension Workshop,
// „version compatibility“). contextMenus/commands ги няма там — кодът ги вика само в try/?.
m.browser_specific_settings = {
  gecko: { id: "supreme-adblock@carbonstealth.eu", strict_min_version: "128.0", data_collection_permissions: { required: ["none"] } },
  gecko_android: { strict_min_version: "128.0" },
};
delete m.minimum_chrome_version;
delete m.storage; // managed_schema is Chrome's; Firefox reads the policy from its own enterprise policies (no schema)
m.web_accessible_resources = (m.web_accessible_resources || []).map((w) => { const c = { ...w }; delete c.use_dynamic_url; return c; });
fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");
NODE
(cd "$ff_tmp" && zip -r -X -D -q "$OLDPWD/$ff_out" .)
echo "Built $ff_out"

# Source archive for AMO (generated files need their source): the COMMITTED tree of
# adblock/ via git archive — never the working folder (dist/, _metadata/, local edits).
src_out="dist/supreme-adblock-$ver-source.zip"
if git rev-parse --git-dir >/dev/null 2>&1; then
  rm -f "$src_out"
  prefix="$(git rev-parse --show-prefix)"
  git -C "$(git rev-parse --show-toplevel)" archive --format=zip -o "$PWD/$src_out" "HEAD:${prefix%/}"
  if [ -n "$(git status --porcelain -- . 2>/dev/null | grep -v '^??' )" ]; then
    echo "Built $src_out (NOTE: from HEAD — uncommitted changes in adblock/ are not in it)"
  else
    echo "Built $src_out"
  fi
fi
