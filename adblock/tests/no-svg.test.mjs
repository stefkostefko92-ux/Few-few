// Правило на собственика: „никога SVG“ (docs/svg-migration.md в корена). В adblock/ няма .svg файл и няма инлайн
// SVG разметка (<svg, data:image/svg) — иконите са PNG маски (icons/ui, server/img ← tools/ui_icons.mjs).
// Извън обхвата: tests/ и docs/ (описват правилото), node_modules/, dist/, генерираните данни (rules/, scriptlets/,
// server/sources/ — филтър-листи на трети страни) и замразените промо клипове (tools/promo/, решение 2026-10-15).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { ROOT, ok, done } from "./_harness.mjs";

const SKIP = new Set(["tests", "docs", "node_modules", "dist", ".git", "rules", "scriptlets", "sources", "promo", "_locales", "licenses"]);
const TEXT = new Set([".html", ".css", ".js", ".mjs", ".json", ".py", ".sh", ".txt"]);
const svgFiles = [], hits = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); continue; }
    const rel = relative(ROOT, p);
    if (extname(e.name).toLowerCase() === ".svg") svgFiles.push(rel);
    else if (TEXT.has(extname(e.name))) {
      const t = readFileSync(p, "utf8");
      if (/<svg[\s>]|data:image\/svg|%3Csvg|createElementNS\([^)]*svg/i.test(t)) hits.push(rel);
    }
  }
})(ROOT);
ok(`no .svg files in adblock/ (${svgFiles.join(", ") || "none"})`, svgFiles.length === 0);
ok(`no inline SVG markup in adblock/ (${hits.join(", ") || "none"})`, hits.length === 0);

// The icons are <span class="ico"> now: a rule that hides a button's LABEL span (the visually-hidden pattern) must not
// match the icon span as well — 6.2.0, caught by cards.browser: the compact footer's Share/Rate/Donate and the squeezed
// Settings button collapsed to nothing, because `.foot.compact .rate span` clipped the icon too.
const hiders = [];
for (const css of ["popup/popup.css", "options/options.css", "welcome/welcome.css", "blocked/blocked.css"]) {
  const t = readFileSync(join(ROOT, css), "utf8");
  for (const m of t.matchAll(/([^{}]+)\{[^}]*clip-path:\s*inset\(50%\)[^}]*\}/g)) {
    for (const sel of m[1].split(",").map((x) => x.trim()).filter(Boolean)) if (/\bspan$/.test(sel)) hiders.push(css + ": " + sel);
  }
}
ok(`a visually-hidden label rule never matches the icon span too (use span:not(.ico)): ${hiders.join(" | ") || "none"}`, hiders.length === 0);
done();
