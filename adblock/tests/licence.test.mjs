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
done();
