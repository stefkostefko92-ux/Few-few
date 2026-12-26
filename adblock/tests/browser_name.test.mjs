// 6.2.4: Настройките не назовават друг браузър (Edge Add-ons, правило 1.1.2 — „must not reference other browsers“).
// Двата низа, които казваха „Chrome“, получават името на браузъра, в който тече разширението; преводите са
// същите (във всеки от 73-те езика думата беше точно веднъж), сменена е само марката с плейсхолдър.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT, ok, done } from "./_harness.mjs";

const SRC = readFileSync(join(ROOT, "i18n.js"), "utf8");
function nameIn(navigator) {
  const document = { readyState: "complete", querySelectorAll: () => [], documentElement: {} };
  const window = {};
  const chrome = { i18n: { getMessage: () => "", getUILanguage: () => "en" } };
  vm.runInNewContext(SRC, { window, document, navigator, chrome });
  return window.saI18n && window.saI18n.browser && window.saI18n.browser();
}
const brands = (...b) => ({ userAgent: "Mozilla/5.0 Chrome/131.0", userAgentData: { brands: b.map((brand) => ({ brand, version: "131" })) } });
ok("Edge → Microsoft Edge", nameIn(brands("Microsoft Edge", "Chromium", "Not_A Brand")) === "Microsoft Edge");
ok("Opera → Opera", nameIn(brands("Opera", "Chromium", "Not_A Brand")) === "Opera");
ok("Brave → Brave", nameIn(brands("Brave", "Chromium", "Not_A Brand")) === "Brave");
ok("Chrome → Chrome", nameIn(brands("Google Chrome", "Chromium", "Not_A Brand")) === "Chrome");
ok("Firefox (no userAgentData) → Firefox", nameIn({ userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0" }) === "Firefox");
ok("unknown Chromium → Chrome (the default)", nameIn({ userAgent: "Mozilla/5.0" }) === "Chrome");

const KEYS = { opt_keep_settings_allowlist_and_filters_in_s: "$1", opt_lists_error: "$2" };
const bad = [];
for (const l of readdirSync(join(ROOT, "_locales"))) {
  const m = JSON.parse(readFileSync(join(ROOT, "_locales", l, "messages.json"), "utf8"));
  for (const [k, ph] of Object.entries(KEYS)) if (/Chrome/.test(m[k].message) || !m[k].message.includes(ph)) bad.push(`${l}:${k}`);
}
ok(`the two Settings strings name no browser and carry the browser placeholder in every locale (${bad.slice(0, 5).join(", ") || "all"})`, bad.length === 0);

const html = readFileSync(join(ROOT, "options", "options.html"), "utf8");
const row = (html.match(/<div[^>]*data-i18n="opt_keep_settings_allowlist_and_filters_in_s"[^>]*>[^<]*<\/div>/) || [""])[0];
ok("options.html: the sync row asks for the browser name and its fallback names no browser", /data-i18n-browser/.test(row) && !/Chrome/.test(row));
const js = readFileSync(join(ROOT, "options", "options.js"), "utf8");
ok("options.js: the lists error passes the browser name and its fallback names no browser",
  /const browser = window\.saI18n \? window\.saI18n\.browser\(\)/.test(js) && /L\("opt_lists_error",[^\n]*\[res\.error, browser\]\)/.test(js) && !/"Chrome refused/.test(js));

done();
