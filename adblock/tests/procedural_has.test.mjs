// 6.2.3 — a procedural operator INSIDE :has(...) (`div:has(p:has-text(Sponsored))`), the way uBlock Origin reads it.
// The parser is the part with no browser in it: it turns the row into `{ css, ops, inc }` (ops: `has` carries the inner
// selector, parsed the same way, so `:has(a:has(b:has-text(x)))` nests). The engine itself — which elements get hidden —
// is proven in a real Chromium by tests/browser/procedural_has.browser.mjs. The build leaves nothing out any more.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
const ok = (name, cond) => { console.log(`  ${cond ? "PASS" : "FAIL"} ${name}`); cond ? pass++ : fail++; };

const src = readFileSync(join(ROOT, "content.js"), "utf8");
const a = src.indexOf("// <proc-engine>"), b = src.indexOf("// </proc-engine>");
ok("content.js marks its procedural engine block (<proc-engine>)", a > 0 && b > a);
// a document that rejects what a real selector parser would reject: a leftover `:has-text(` and empty/open selectors
const doc = { createElement: () => ({ querySelector(s) { if (/:has-text\(|\($|^\s*$/.test(s)) throw new SyntaxError(s); return null; } }) };
const ctx = { document: doc, location: { pathname: "/", search: "" }, window: {}, XPathResult: {}, result: null };
runInNewContext(`${src.slice(a, b)}\nresult = { parseProcedural, toRegex };`, ctx);
const { parseProcedural: parse } = ctx.result;
const LI = "/Sponsored|Promoted|Gesponsert|プロモーション|광고/";

// the plain forms keep working exactly as before
let p = parse("div.post:has-text(Ad)");
ok("legacy chain: css + has-text, not incremental", p && p.css === "div.post" && p.ops.length === 1 && p.ops[0].op === "has-text" && !p.inc);
ok("plain CSS (native :has) is not procedural", parse("div:has(> a.ad)") === null && parse("div.ad") === null);
ok("legacy: :upward / :style at the end still parse", parse("span:has-text(x):upward(2)").ops.length === 2 && parse("a:matches-css(color: red):remove()").ops[1].op === "remove");

// the new forms
p = parse(`div.feed-shared-update-v2:has(span.actor:has-text(${LI}))`);
ok("`:has(css:has-text(re))` → base css + a has op + incremental flag", p && p.css === "div.feed-shared-update-v2" && p.inc === true && p.ops.length === 1 && p.ops[0].op === "has");
ok("the inner selector is parsed too (css, has-text, descendant)", p && p.ops[0].inner.rel === "" && p.ops[0].inner.p.css === "span.actor" && p.ops[0].inner.p.ops[0].op === "has-text" && p.ops[0].inner.p.ops[0].arg === LI);
p = parse("figure:has(> figcaption:has-text(Reklama))");
ok("`:has(> child…)` keeps the child combinator", p && p.ops[0].inner.rel === ">" && p.ops[0].inner.p.css === "figcaption");
p = parse("[data-testid=trend]:has(:has-text(Promoted))");
ok("`:has(:has-text(x))` — the inner starts with the operator (any descendant)", p && p.ops[0].inner.p.css === "" && p.ops[0].inner.p.ops[0].op === "has-text");
p = parse("section:has(div > a:has(span:has-text(Ad)))");
ok("nested :has(:has(…proc)) → has inside has", p && p.ops[0].inner.p.ops[0].op === "has" && p.ops[0].inner.p.ops[0].inner.p.ops[0].op === "has-text");
p = parse("div.card:has(p:has-text(Ad)):upward(2)");
ok("an operator after the :has() chains on (has, then upward)", p && p.ops.map((o) => o.op).join() === "has,upward");
p = parse("div.card:has(p:has-text(Ad)):style(opacity: 0.2)");
ok("`:style` after the :has() is the action", p && p.ops[1].op === "style");
p = parse("li.item:has(b:matches-css(display: block)):has(i:has-text(x))");
ok("two procedural :has() on one element: both kept", p && p.ops.filter((o) => o.op === "has").length === 2);
p = parse("div[id]:has(> p:has-text(Ad)):not([class])");
ok("a plain pseudo after the :has() joins the base css", p && p.css === "div[id]:not([class])" && p.ops[0].op === "has");
p = parse("div.a:has(p:has-text(Ad)) :has-text(x)");
ok("css after the :has() with a combinator is not supported (null)", p === null);
ok("`:has(...) > span` (combinator after) is null", parse("div:has(p:has-text(Ad)) > span") === null);
ok("a sibling combinator inside the :has() is null (not supported)", parse("div:has(+ p:has-text(Ad))") === null && parse("div:has(~ p:has-text(Ad))") === null);
ok("an action inside :has() is null (a filter must not change the page)", parse("div:has(p:remove())") === null && parse("div:has(p:style(color: red))") === null);
ok(":xpath inside :has() is null", parse("div:has(:xpath(//a))") === null);
ok("a selector list inside :has() is null", parse("div:has(a:has-text(x), b)") === null);
ok("a selector list at the top is null (the filter would only reach the last part)", parse("a.x, div:has(p:has-text(Ad))") === null);
ok("no base css before the :has() is null (it would be every element)", parse(":has(p:has-text(Ad))") === null);
ok("an inner selector the browser rejects is null", parse("div:has(p:has-text(x)") === null && parse("div:has(p:has(:has-text(x)):has-text(y)") === null);
ok("nesting deeper than 3 is null", parse("a:has(b:has(c:has(d:has(e:has-text(x)))))") === null);
ok("`>` after the base keeps compound css (`a > b:has(...)`)", parse("div > ul > li:has(a:has-text(Ad))").css === "div > ul > li");
ok("an attribute value with parens and a quote does not confuse the scanner", parse(`div[data-x="a:has(b)"]:has(p:has-text(Ad))`).css === `div[data-x="a:has(b)"]`);
ok("a long plain word list is a regex (cap 2000), a long quantified one is not (cap 200)", !!ctx.result.toRegex("/" + "Sponsored|".repeat(100) + "x/") && ctx.result.toRegex("/" + "a|".repeat(150) + "b+/") === null);
ok("a has-text regex with an anchor is marked so the text pre-check is skipped", parse("div:has(p:has-text(/^Ad$/))").ops[0].inner.p.ops[0].pre === false && parse("div:has(p:has-text(/Sponsored|Ad/))").ops[0].inner.p.ops[0].pre === true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
