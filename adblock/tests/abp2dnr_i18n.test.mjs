// Козметика с не-ASCII: многоезичните :has-text(/Promoted|…Реклама…/) на EasyList и uBO
// (X/Twitter „Promoted“) се губеха, защото convertCosmetic изхвърляше всеки селектор
// с не-ASCII. Позволено е само ВЪТРЕ в аргумента на :has-text(...) и само за видими
// знаци (без Cf/Cc — ZWJ, word joiner, bidi: невидим текст е вектор за подвеждане).
// Редовете са реални (EasyList / uAssets, свалени 2026-12-06).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { domainToASCII } from "node:url";
import { join } from "node:path";
import { ROOT, ok, done } from "./_harness.mjs";

const ctx = { SA_POLICY: { protectedHost: () => false }, domainToASCII, URL, console };
runInNewContext(readFileSync(join(ROOT, "lib", "abp2dnr.js"), "utf8"), ctx, { filename: "abp2dnr.js" });
const { convertCosmetic, parseNetLine, SKIP_REASONS } = ctx.ABP2DNR;

const X_EL = 'twitter.com,x.com#?#h2[role="heading"]:has-text(/Promoted|Gesponsert|Promocionado|Sponsorisé|Реклама|プロモーション|광고|إعلان/)';
const X_UBO1 = 'twitter.com,x.com##[data-testid="trend"]:has-text(/Promoted|Gesponsert|Реклама|プロモーション/)';
const X_UBO2 = 'twitter.com,x.com##div[style^="transform"] h2 > div[style^="-webkit-line-clamp"] > span:has-text(/^(?:Promoted Post|Promowany Post|Post promovat|プロモポスト)$/):upward(3)';
const run = (...lines) => convertCosmetic(lines.join("\n"));

{
  const c = run(X_EL, X_UBO1, X_UBO2);
  const xs = c.specific.get("x.com") || new Set();
  ok("X: EasyList multilingual :has-text kept (x.com)", xs.has(X_EL.split("#?#")[1]));
  ok("X: EasyList multilingual :has-text kept (twitter.com)", (c.specific.get("twitter.com") || new Set()).has(X_EL.split("#?#")[1]));
  ok("X: uBO trend :has-text kept", xs.has(X_UBO1.split("##")[1]));
  ok("X: uBO Promoted Post + :upward(3) kept", xs.has(X_UBO2.split("##")[1]));
}
{
  // Реалните редове на други платформи не се губят и не се чупят.
  const li = 'linkedin.com#?#div.feed-shared-update-v2:has(span.update-components-actor__description:has-text(/Anzeige|Sponsored|促銷內容|프로모션|广告|プロモーション/))';
  ok("nested :has(…:has-text(non-ASCII)) kept", (run(li).specific.get("linkedin.com") || new Set()).size === 1);
}
{
  // Границите: това остава изхвърлено.
  const dropped = (line) => !run(line).specific.size && !run(line).generic.size;
  ok("non-ASCII outside :has-text() still dropped (class)", dropped("example.com##.щ"));
  ok("non-ASCII in attribute value still dropped", dropped('example.com##a[title="Реклама"]'));
  ok("non-ASCII in a generic selector still dropped", dropped("##.реклама-блок"));
  ok("zero-width non-joiner inside :has-text dropped (uBO 1337x line)", dropped("1337x.to##ul > li:has-text(/‌/i)"));
  ok("word joiner inside :has-text dropped (EasyList nextdoor line)", dropped("nextdoor.com#?#div:has(span:has-text(А⁠d))"));
  ok("bidi override inside :has-text dropped", dropped("example.com##p:has-text(‮Reklama)"));
  ok("line separator inside :has-text dropped", dropped("example.com##p:has-text(a b)"));
  ok("brace inside :has-text still dropped (cssSafe)", dropped("example.com##p:has-text(Реклама{)"));
  ok("non-ASCII after the closing paren dropped", dropped("example.com##p:has-text(Ad) + .щ"));
  ok("unbalanced :has-text( dropped", dropped("example.com##p:has-text(Реклама"));
  ok("ASCII control char inside :has-text dropped", dropped("example.com##p:has-text(Ad\u0007)"));
}

// SKIP_OPTS: махнахме опциите, които parseNetLine обработва по-рано (мъртви членове) —
// поведението е същото: те пак се превеждат, а наистина пропуснатите пак се пропускат с „opt:…“.
{
  const kept = ["||a-tracker.example^$method=get", "||b-tracker.example^$to=cdn.example", "||c-tracker.example^$all",
    "||d-tracker.example^$denyallow=x.example", "||e-tracker.example^$removeparam=utm_x", "||f-tracker.example^$from=site.example"];
  for (const l of kept) ok("still parsed (not skipped): " + l.split("$")[1], parseNetLine(l) !== null);
  for (const o of ["generichide", "elemhide", "rewrite", "redirect-rule", "replace", "header", "cookie", "cname", "badfilter", "ipaddress", "permissions"]) {
    const before = SKIP_REASONS["opt:" + o] || 0;
    const r = parseNetLine(`||g-tracker.example^$${o}`);
    ok("still skipped: $" + o, r === null && (SKIP_REASONS["opt:" + o] || 0) === before + 1);
  }
}
done();
