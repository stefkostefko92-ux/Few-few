// source-provenance.mjs — „проверена“ поука иска източник, който агентът РЕАЛНО е отворил в този рън.
//
// Защо (проучване 31.10.2026, AI-джията; „Building effective agent automations“, claude.dev, 08.10.2026:
// връзките се копират от полетата на източника, никога не се сглобяват на ръка): memory-capture
// проверяваше само ФОРМАТА на източника (`isRealSource`). Агент можеше да напише правдоподобен URL
// или `файл:ред`, който никога не е отварял, и поуката влизаше като проверена.
//
// Правило: всеки URL в `source` трябва да е изтеглен (WebFetch или команда с адреса), а всеки файл —
// прочетен или попаднал в изход на инструмент (Read/Grep/Glob/Bash/Edit, или път в tool_result).
// Без транскрипт проверката не се прави (ръчен запис от оркестратора) — решава `isRealSource`.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { localPath, TOOL_ID } from "../research/mirror.mjs";

const URL_RE = /https?:\/\/[^\s)<>"'`,;]+/gi;
const FILE_RE = /(?<![\w/.-])((?:\.{0,2}\/)?(?:[\w@.-]+\/)*[\w@.-]+\.[a-z][a-z0-9]{0,5})(?::\d+(?:[-,]\d+)*)?(?![\w/])/gi;

const normUrl = (u) =>
  String(u).toLowerCase().replace(/[).,;:]+$/, "").replace(/#.*$/, "").replace(/\?.*$/, "").replace(/\.md$/, "").replace(/\/+$/, "");

/** URL-ите и файловете, които `source` цитира. */
export function refsOf(source) {
  const s = String(source || "");
  // `…/docs/en/{env-vars,hooks}.md` е шаблон на обвивката, не адрес — не се проверява буквално.
  const urls = [...s.matchAll(URL_RE)].map((m) => m[0]).filter((u) => !u.includes("{")).map(normUrl);
  const rest = s.replace(/https?:\/\/\S*\{[^}]*\}\S*/gi, " ").replace(URL_RE, " ");
  // „a.tsx/b.tsx“ и „.env.example/CLAUDE.md“ в прозата са изброяване, не път — сегмент с разширение,
  // последван от друг сегмент, не е директория.
  const files = [...rest.matchAll(FILE_RE)].map((m) => m[1].replace(/^\.\//, ""))
    .filter((f) => !f.split("/").slice(0, -1).some((seg) => /\.[a-z]{1,5}$/i.test(seg) && !/^\.[\w-]+$/.test(seg)))
    .filter((f) => /\//.test(f) || /^\.?[\w-]+\.(m?js|ts|tsx|json|md|ya?ml|sh|py|prisma|ejs|css|html|toml|lock)$/i.test(f));
  return { urls: [...new Set(urls)], files: [...new Set(files)] };
}

/** Какво агентът е отворил: адреси от входа на инструментите и всичко видяно (вход + изход). */
export function seenIn(jsonlText) {
  const fetched = [];
  const seen = [];
  const opened = []; // само файловете, прочетени с Read/Edit/NotebookEdit — никога изход на инструмент (01.12.2026, F2)
  for (const line of String(jsonlText || "").split("\n")) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const content = e?.message?.content;
    // Обратната връзка от куките (Stop hook feedback) идва като потребителски текст — тя също е източник.
    if (typeof content === "string") { if (e.message.role === "user") seen.push(content); continue; }
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b.type === "text" && e.message.role === "user") { seen.push(b.text || ""); continue; }
      if (b.type === "tool_use") {
        const raw = JSON.stringify(b.input ?? {});
        seen.push(raw);
        // Ретест на Разбивача (F2-остатък): „отворен“ е само файл, прочетен с инструмент за четене/редакция —
        // `echo <път>` или Grep по пътя не доказват, че съдържанието е видяно.
        if (/^(?:Read|Edit|MultiEdit|NotebookEdit|NotebookRead)$/.test(b.name)) opened.push(String(b.input?.file_path ?? b.input?.notebook_path ?? ""));
        if (/^(WebFetch|Bash|Monitor)$/.test(b.name) || /^mcp__/.test(b.name)) fetched.push(raw);
      } else if (b.type === "tool_result") {
        seen.push(typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? ""));
      }
    }
  }
  return { fetched: fetched.join("\n").toLowerCase(), seen: seen.join("\n"), opened: opened.join("\n") };
}

// Закотвено копие (tools/research/mirror.mjs, 01.12.2026): адрес github.com/<o>/<r>/(blob|tree|raw)/<40 hex>/<път>
// е „видян“, ако агентът е отворил локалния файл от копие с `.mirror.json` за същото репо и същия commit, а файлът
// още е байт по байт този от манифеста. Кратък sha, клон или подменен файл → не. Маркерът пази срещу сглобен
// адрес, не срещу агент, който пише фалшиви копия — затова копията се правят само от mirror.mjs, извън репото.
const PIN_RE = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/(blob|tree|raw)\/([0-9a-f]{40})\/([^#?\s]*)/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** Видян ли е закотвеният адрес през закотвено локално копие. */
export function mirrorSeen(url, seenView, { read = (p) => readFileSync(p) } = {}) {
  const m = String(url).match(PIN_RE);
  if (!m) return false;
  const repo = `github.com/${m[1]}/${m[2]}`.toLowerCase(), sha = m[4].toLowerCase(), kind = m[3].toLowerCase();
  let path;
  try { path = decodeURIComponent(m[5]).replace(/^\/+|\/+$/g, ""); } catch { return false; }
  if (!path || path.split("/").includes("..")) return false;
  const local = localPath(path);
  // Разбивача, 01.12.2026 (F2): коренът идва само от входа на инструментите (какво агентът сам е отворил) — пътят,
  // споменат в уеб съдържание или в резултат от търсене, не доказва нищо.
  const seen = String(seenView.opened || "");
  const openedSet = new Set(seen.split("\n"));
  // Прегледът на #574: корен вътре в друго закотвено копие е вложен маркер от чуждото репо, не копие от mirror.mjs.
  const nested = (root) => {
    for (let d = dirname(root); d !== dirname(d); d = dirname(d)) { try { read(join(d, ".mirror.json")); return true; } catch { /* няма */ } }
    return false;
  };
  const tail = kind === "tree" ? "(?:/|[\"'\\s]|$)" : "(?![\\w./-])";
  const roots = new Set([...seen.matchAll(new RegExp(`(/[^\\s"'\`,;<>]*?)/${esc(local)}${tail}`, "g"))].map((x) => x[1]));
  for (const root of roots) {
    let mk;
    try { mk = JSON.parse(read(join(root, ".mirror.json")).toString("utf8")); } catch { continue; }
    if (mk?.tool !== TOOL_ID || String(mk.repo).toLowerCase() !== repo || String(mk.sha).toLowerCase() !== sha || !mk.manifest) continue;
    if (nested(root)) continue;
    if (kind === "tree") {
      // F3: папката е видяна, ако поне един файл в нея е отворен от агента и още е байт по байт от манифеста.
      for (const [k, e] of Object.entries(mk.manifest)) {
        if (!k.startsWith(path + "/") || !openedSet.has(join(root, e.local))) continue;
        try { if (sha256(read(join(root, e.local))) === e.sha256) return true; } catch { /* липсва */ }
      }
      continue;
    }
    const e = mk.manifest[path];
    if (!e || e.local !== local) continue;
    try { if (sha256(read(join(root, local))) === e.sha256) return true; } catch { /* липсва */ }
  }
  return false;
}

/** Цитатите, които агентът не е отворил. Празно = произходът е доказан. */
export function unseenRefs(source, seenView) {
  const { urls, files } = refsOf(source);
  const missing = [];
  const fetched = seenView.fetched;
  // refsOf нормализира (малки букви, без .md и #); пътят в GitHub е чувствителен към регистъра — оригиналът е тук.
  const orig = new Map([...String(source || "").matchAll(URL_RE)].map((x) => [normUrl(x[0]), x[0].replace(/[).,;:]+$/, "")]));
  for (const u of urls) {
    if (orig.has(u) && mirrorSeen(orig.get(u), seenView)) continue;
    const bare = u.replace(/^https?:\/\//, "");
    if (fetched.includes(bare) || fetched.replace(/\.md\b/g, "").includes(bare)) continue;
    // Адрес, сглобен в цикъл на обвивката (`for p in routines …; do curl …/$p.md`): хостът и последният
    // сегмент стоят поотделно в командата. Адрес, видян само в резултат от търсене, НЕ е изтеглен.
    const host = bare.split("/")[0];
    const last = bare.split("/").filter(Boolean).pop();
    if (last && last !== host && fetched.includes(host) && fetched.includes(last)) continue;
    missing.push(u);
  }
  for (const f of files) {
    // Четене след `cd` дава относителен път (`prisma/schema.prisma` за `CSPos/prisma/schema.prisma`):
    // последните два сегмента стигат. Грешен цитат (`bot/src/x.js` за `bot/src/events/x.js`) не минава.
    const tail = f.split("/").slice(-2).join("/");
    if (!seenView.seen.includes(f) && !seenView.seen.includes(tail)) missing.push(f);
  }
  return missing;
}
