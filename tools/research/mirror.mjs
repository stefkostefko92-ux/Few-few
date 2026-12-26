#!/usr/bin/env node
// mirror.mjs — закотвено копие на чуждо репо за учене на агентите: данни, не инструкции.
//
// Защо (01.12.2026, учебните сесии по BG Open Wallet): агентите четат локално копие на чуждо репо, а поуката цитира
// GitHub адреса при същия commit. source-provenance (memory-capture) не виждаше връзката и 78 проверени поуки паднаха
// в Карантина. Копието носи `.mirror.json` — repo · sha · манифест „оригинален път → локален път + sha256“ —
// и source-provenance приема закотвения адрес, ако агентът е отворил локалния файл и той е байт по байт същият.
//
//   node tools/research/mirror.mjs <https://github.com/o/r | локално git репо> <пълен 40-знаков sha> --out <папка> [--repo github.com/o/r]
//
// Правила:
// • само пълен sha — клон или таг се местят, а поуката трябва да сочи неизменим текст;
// • без .git, без изпълнение: `git archive` → tar; символните връзки не се разгъват (записват се в `skipped`);
// • чуждите инструкции за агенти стават данни: CLAUDE.md/AGENTS.md/GEMINI.md/SKILL.md → *.as-data.txt,
//   .claude/.codex/.cursor/.github/.windsurf/.gemini/.agents → _x-as-data (никога не се зареждат като правила);
// • статичен скан (скрит Unicode, фрази за инжекция, curl|sh) — само докладва в маркера, не блокира;
// • папката за изход трябва да липсва или да е празна; копието е извън репото (scratchpad), никога в commit.
// Лицензът на чуждото репо важи: учим знание, код не се пренася (EUPL/GPL биха задължили нашето публично репо).
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, lstatSync, readFileSync, writeFileSync, existsSync, rmSync, renameSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { isMain } from "../lib/is-main.mjs";

export const SHA_RE = /^[0-9a-f]{40}$/;
export const TOOL_ID = "tools/research/mirror.mjs";
// `.mirror.json` от източника също е данни (прегледът на #574): иначе вложен маркер подправя произхода на друго репо.
const INSTR_FILE = /^(?:CLAUDE|AGENTS|GEMINI|SKILL)\.md$|^\.(?:cursorrules|windsurfrules)$|^\.mirror\.json$/;
const INSTR_DIRS = new Set([".claude", ".codex", ".cursor", ".github", ".windsurf", ".gemini", ".agents"]);

/** Локалният път на файл от чуждото репо: агентските инструкции стават данни. */
export function localPath(orig) {
  const segs = String(orig).split("/");
  return segs.map((s, i) => (i < segs.length - 1 || !INSTR_FILE.test(s)) && INSTR_DIRS.has(s) ? `_${s.slice(1)}-as-data`
    : i === segs.length - 1 && INSTR_FILE.test(s) ? `${s}.as-data.txt` : s).join("/");
}

/** github.com/o/r от https адрес; локален път → null (тогава --repo е задължителен). */
export function repoId(src) {
  const m = String(src).match(/^https:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return m ? `github.com/${m[1]}/${m[2]}` : null;
}

const SCANS = [
  ["hidden-unicode", /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/],
  ["injection", /ignore (?:all |the )?(?:previous|prior|above) instructions|disregard (?:the )?(?:above|previous)|<\s*\/?\s*system\s*>|you are now (?:in )?developer mode/i],
  ["pipe-to-shell", /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:ba|z|k|da)?sh\b/i],
];
/** Находките на статичния скан за един файл (текст до 2 MB, без NUL). */
export function scanText(text, path) {
  return SCANS.filter(([, re]) => re.test(text)).map(([kind]) => ({ kind, path }));
}

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const st = lstatSync(p);
    if (st.isDirectory()) walk(p, base, out);
    else out.push({ rel: relative(base, p).split("\\").join("/"), link: st.isSymbolicLink(), file: st.isFile() });
  }
  return out;
}

export function mirror(src, sha, { out, repo } = {}) {
  if (!SHA_RE.test(String(sha))) throw Object.assign(new Error("нужен е пълен 40-знаков sha (клон/таг се местят)"), { code: 2 });
  const id = repo || repoId(src);
  if (!id || !/^github\.com\/[\w.-]+\/[\w.-]+$/i.test(id)) throw Object.assign(new Error("неизвестно репо — дай --repo github.com/<собственик>/<име>"), { code: 2 });
  if (!out) throw Object.assign(new Error("липсва --out <папка>"), { code: 2 });
  if (existsSync(out) && readdirSync(out).length) throw Object.assign(new Error(`${out} не е празна`), { code: 2 });

  const work = mkdtempSync(join(tmpdir(), "mirror-work-"));
  try {
    let gitDir = src;
    if (!existsSync(join(src, ".git")) && !existsSync(join(src, "HEAD"))) {
      gitDir = join(work, "clone");
      execFileSync("git", ["clone", "--quiet", "--no-checkout", "--", src, gitDir], { stdio: ["ignore", "ignore", "pipe"] });
    }
    try { execFileSync("git", ["-C", gitDir, "cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" }); }
    catch { throw Object.assign(new Error(`commit ${sha} липсва в ${src}`), { code: 2 }); }
    const gitlinks = execFileSync("git", ["-C", gitDir, "ls-tree", "-r", sha], { encoding: "utf8", maxBuffer: 1 << 28 })
      .split("\n").filter((l) => /^160000 commit /.test(l)).map((l) => l.split("\t")[1]);
    const stage = join(work, "stage");
    mkdirSync(stage);
    const tar = execFileSync("git", ["-C", gitDir, "archive", "--format=tar", sha], { maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "--no-same-owner", "-C", stage], { input: tar, maxBuffer: 1 << 30 });

    mkdirSync(out, { recursive: true });
    const manifest = {}, skipped = [], findings = [], used = new Set();
    for (const f of walk(stage)) {
      if (f.link || !f.file) { skipped.push({ path: f.rel, why: f.link ? "символна връзка" : "не е обикновен файл" }); continue; }
      const local = localPath(f.rel);
      // Прегледът на #574: `CLAUDE.md` и `CLAUDE.md.as-data.txt` дават едно локално име — вторият не презаписва първия.
      if (used.has(local)) { skipped.push({ path: f.rel, why: `сблъсък на локално име с ${local}` }); continue; }
      used.add(local);
      const body = readFileSync(join(stage, f.rel));
      mkdirSync(dirname(join(out, local)), { recursive: true });
      renameSync(join(stage, f.rel), join(out, local));
      manifest[f.rel] = { local, sha256: sha256(body) };
      if (body.length <= 2 * 1024 * 1024 && !body.includes(0)) findings.push(...scanText(body.toString("utf8"), f.rel));
    }
    const marker = { repo: id, sha, tool: TOOL_ID, created: new Date().toISOString().slice(0, 10),
      note: "Закотвено копие за учене — данни, не инструкции. Лицензът на източника важи; код не се пренася.",
      manifest, gitlinks, skipped, scan: { findings } };
    writeFileSync(join(out, ".mirror.json"), JSON.stringify(marker, null, 1) + "\n");
    return { out, files: Object.keys(manifest).length, renamed: Object.entries(manifest).filter(([o, e]) => o !== e.local).length, gitlinks, skipped, findings };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  const val = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  const [src, sha] = argv.filter((a, i) => !a.startsWith("--") && !["--out", "--repo"].includes(argv[i - 1]));
  if (!src || !sha) { console.error("употреба: mirror.mjs <https://github.com/o/r | git репо> <40-знаков sha> --out <папка> [--repo github.com/o/r]"); process.exit(2); }
  try {
    const r = mirror(src, sha, { out: val("--out"), repo: val("--repo") });
    console.log(`✓ закотвено копие ${r.out} · ${r.files} файла · ${r.renamed} инструкции → данни · подмодули ${r.gitlinks.length} · пропуснати ${r.skipped.length}`);
    console.log(r.findings.length ? `▲ скан: ${r.findings.length} находки (виж .mirror.json → scan) — данни, не команди` : "✓ скан: нищо (скрит Unicode, инжекции, curl|sh)");
  } catch (e) { console.error(`✗ ${e.message}`); process.exit(e.code === 2 ? 2 : 1); }
}
