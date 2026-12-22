// Supreme AdBlock is NOT open source (owner, 2026-12-01: „Не сме open source и няма да бъдем.“). The extension's
// LICENSE is proprietary, and nothing we publish — site, generators, store docs, the promo clip — says otherwise.
// Third-party parts keep their own licences (THIRD_PARTY_NOTICES.txt, licenses/); naming THEIR licences is fine.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done } from "./_harness.mjs";

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const lic = read("LICENSE");
ok("LICENSE: proprietary, all rights reserved, not MIT", /All rights reserved/.test(lic) && /not open source/.test(lic) && !/MIT License|Permission is hereby granted/.test(lic));
ok("package.json: licence UNLICENSED (npm's word for proprietary)", JSON.parse(read("package.json")).license === "UNLICENSED");
// every page we publish, every generator that writes one, our store/launch docs and the clip
const files = [];
const walk = (d) => { for (const f of readdirSync(join(ROOT, d))) { const p = join(d, f); const st = statSync(join(ROOT, p));
  if (st.isDirectory()) { if (!["sources", "img"].includes(f)) walk(p); } else if (/\.(html|txt|json|mjs|js|md)$/.test(f)) files.push(p); } };
["server", "tools/site-pages", "tools/site-lang"].forEach(walk);
files.push("tools/site_pages.mjs", "tools/site_lang.mjs", "tools/status_page.mjs", "tools/promo/film-youtube.html", "tools/promo/film-youtube.js",
  "docs/SOCIAL.md", "docs/LAUNCH.md", "docs/OPERA.md", "docs/STORE_LISTING.md", "docs/SUBMISSION.md");
const claims = /(free and open[- ]source|open[- ]source \(MIT\)|MIT licen[cs]ed|under the MIT licen|Released under the MIT|>MIT licence<|<p>MIT ·|opensource\.org\/licen[cs]e\/mit|"license": "MIT"|Open source\.<\/span>|\bis open source\b(?![?]))/i;
const bad = files.filter((f) => claims.test(read(f)));
ok(`no claim that Supreme AdBlock is open source or MIT (${bad.join(", ") || "none"})`, bad.length === 0);
ok("the permissions FAQ answers „No“", /Is Supreme AdBlock open source\?", "No\./.test(read("tools/site-pages/pages.mjs")));
// THIRD_PARTY_NOTICES.txt is GENERATED (tools/build_filters.mjs): it names third-party MIT lists legitimately,
// but about OUR code it must say proprietary — never MIT / open source. GPL §5: the notice states the conversion.
{
  const n = read("THIRD_PARTY_NOTICES.txt"), g = read("tools/build_filters.mjs");
  const SENT = "The extension's code is proprietary (see LICENSE); the filter-list conversion tools (lib/abp2dnr.js, tools/build_filters.mjs, tools/generic_css.mjs) are MIT.";
  ok("THIRD_PARTY_NOTICES.txt: extension proprietary; ONLY the three conversion tools are MIT (exact sentence)", n.replace(/\n/g, " ").includes(SENT));
  ok("the generator writes that sentence and no other MIT/open-source claim about our code", /extension's code is proprietary \(see LICENSE\); the filter-list conversion tools/.test(g) && !/extension's code is (MIT|open)/i.test(g));
  ok("the notice has no open-source claim about the extension", !claims.test(n));
  ok("GPL §5(b)/(c): converted rules are licensed under their source list's licence", /rules\/list_<id>\.json, rules\/cosmetic_<id>\.json and rules\/cosmetic\/<id>\/ are converted from the lists below and are licensed under the licence of the list they come from \(rules\/cosmetic\/base\/ and rules\/cosmetic_specific\.json: EasyList and EasyPrivacy\)\./.test(n));
  ok("GPL §5(a): date and version of the conversion", /Converted on \d{4}-\d{2}-\d{2} for version \d+\.\d+\.\d+/.test(n) && n.includes("for version " + JSON.parse(read("package.json")).version));
  ok("build_filters.mjs header no longer calls URLhaus CC0", !/URLhaus \(abuse\.ch\) е CC0/.test(g));
}
// MIT is allowed in EXACTLY these places (owner, 2026-12-06; GPL-3.0 §6 — Corresponding Source of the conversion):
// the three conversion tools' headers, the exception in LICENSE, its licence text, and the notice sentence above.
// Everywhere else (site, store listing, docs, package.json UNLICENSED) MIT / open source stays forbidden (the scan above).
{
  const TOOLS = ["lib/abp2dnr.js", "tools/build_filters.mjs", "tools/generic_css.mjs"];
  for (const f of TOOLS) {
    const head = read(f).split("\n").slice(0, 4).join("\n");
    ok(`${f}: SPDX MIT + copyright header`, /^\/\/ SPDX-License-Identifier: MIT$/m.test(head) && /^\/\/ Copyright \(c\) 2026 Carbon Stealth VCC$/m.test(head));
  }
  const others = [];
  const scan = (d) => { for (const f of readdirSync(join(ROOT, d))) { const p = join(d, f); const st = statSync(join(ROOT, p));
    if (st.isDirectory()) { if (!["node_modules", "dist", "sources", "licenses", "tests"].includes(f)) scan(p); }
    else if (/\.(m?js|py|sh|css|html)$/.test(f) && !TOOLS.includes(p) &&
      // 6.2.4: и хедър-коментар „clean-room, MIT“ / „(MIT)“ в първите 3 реда (engine.js се копираше в main.js и ubo_engine.js)
      (/SPDX-License-Identifier:\s*MIT/.test(read(p)) || /\bMIT\b/.test(read(p).split("\n").slice(0, 3).join("\n")))) others.push(p); } };
  scan(".");
  ok(`no other file of ours declares MIT (${others.join(", ") || "none"})`, others.length === 0);
  ok("LICENSE stays proprietary and carries the exact exception for the three tools",
    /All rights reserved/.test(lic) && /not open source/.test(lic) &&
    lic.replace(/\s+/g, " ").includes("Exception: lib/abp2dnr.js, tools/build_filters.mjs and tools/generic_css.mjs (the filter-list conversion tools) are licensed under the MIT licence — see licenses/MIT-conversion-tools.txt."));
  const mit = read("licenses/MIT-conversion-tools.txt");
  ok("licenses/MIT-conversion-tools.txt: MIT text, Carbon Stealth VCC, 2026", /Permission is hereby granted, free of charge/.test(mit) && /Copyright \(c\) 2026 Carbon Stealth VCC/.test(mit) && /THE SOFTWARE IS PROVIDED "AS IS"/.test(mit));
  ok("docs/LICENSES.md explains it (GPL-3.0 §6, not legal advice)", /§\s?6/.test(read("docs/LICENSES.md")) && /MIT-conversion-tools/.test(read("docs/LICENSES.md")) && /не е правен съвет/i.test(read("docs/LICENSES.md")));
}
done();
