// frontend/src/__tests__/helpEverywhere.test.js
// Собственикът, 15.12.2026: „I want a ? close to every single option that explains what that
// option is used for. I want a super userfriendly and simple panel in all languages“.
// Решения (AskUserQuestion): „Целият контролен панел“; сивите редове под полетата → в „?“.
//
// Договорът: всяка опция в клиентския панел има „?“ (HelpTip) с ключ `help.*`, който
// съществува на всичките 8 езика и обяснява нещо (не е празна фраза). Служебните страници на
// администратора (AdminPage, AdminManageTabs, AdminOpsTabs) и вратата за 2FA са извън обхвата.
// Браузърното доказателство (клик, клавиатура, отметката не се превключва) е в mobile-proof.mjs.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = new URL("../", import.meta.url).pathname;
const LANGS = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];
const EXCLUDED = /(AdminPage|AdminManageTabs|AdminOpsTabs|MfaGate|CookieConsent|HelpTip)\.jsx$/;

function jsxFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "__tests__" && n !== "i18n") out.push(...jsxFiles(p)); }
    else if (n.endsWith(".jsx") && !EXCLUDED.test(p)) out.push(p);
  }
  return out;
}
const FILES = jsxFiles(SRC).map((f) => ({ f: f.slice(SRC.length), s: readFileSync(f, "utf8") }));
const dict = Object.fromEntries(LANGS.map((l) => [l, readFileSync(join(SRC, `i18n/dashboard/${l}.js`), "utf8")]));
const valueOf = (l, k) => {
  const m = dict[l].match(new RegExp(`\\n\\s*"${k.replace(/\./g, "\\.")}":\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  return m ? m[1] : null;
};
const lineOf = (s, i) => s.slice(0, i).split("\n").length;

/** Тялото на елемента, който започва на `start` (балансирано по същия таг). */
function elementBody(s, start) {
  const tag = s.slice(start).match(/^<(\w+)/)[1];
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "g");
  re.lastIndex = start + 1;
  let depth = 1;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return s.slice(start, m.index);
  }
  return s.slice(start);
}

describe("„?“ до всяка опция в контролния панел", () => {
  it("всеки надпис на поле (cs-label) носи „?“", () => {
    const bad = [];
    for (const { f, s } of FILES) {
      for (const m of s.matchAll(/className="cs-label/g)) {
        const start = s.lastIndexOf("<", m.index);
        if (/^<span id=\{labelId\}/.test(s.slice(start))) continue; // RoleField: виж следващия тест
        if (!elementBody(s, start).includes("<HelpTip")) bad.push(`${f}:${lineOf(s, m.index)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("всяко поле с роли и всяко Field в „Игра“ има help=", () => {
    const bad = [];
    for (const { f, s } of FILES) {
      for (const m of s.matchAll(/<(RoleField|Field)\b([\s\S]*?)\/?>/g)) {
        if (f.endsWith("DiscordPicker.jsx") || /^function Field/.test(s.slice(s.lastIndexOf("\n", m.index) + 1))) continue;
        if (!/\bhelp=/.test(m[2])) bad.push(`${f}:${lineOf(s, m.index)} ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
    const picker = readFileSync(join(SRC, "components/DiscordPicker.jsx"), "utf8");
    expect(picker).toMatch(/export function RoleField\(\{ label, help, /);
    expect(picker).toMatch(/\{help && <HelpTip k=\{help\} \/>\}/);
  });

  it("всяка отметка (checkbox) има „?“ в своя ред", () => {
    const bad = [];
    for (const { f, s } of FILES) {
      for (const m of s.matchAll(/type="checkbox"/g)) {
        const open = s.lastIndexOf("<label", m.index);
        const close = s.indexOf("</label>", m.index);
        const row = open >= 0 && close > 0 && s.lastIndexOf("</label>", m.index) < open ? s.slice(open, close) : "";
        if (!row.includes("<HelpTip")) bad.push(`${f}:${lineOf(s, m.index)}`);
        // „?“ в span с текста: span-ът е flex-1 min-w-0, иначе отвореното обяснение го прави
        // широк и надписът слиза под отметката (видяно на телефон, 15.12.2026).
        const inner = row.match(/<span(?: className="([^"]*)")?>(?:[^<]|<(?!\/span>))*?<HelpTip/);
        if (inner && !/\bflex-1\b/.test(inner[1] || "") ) bad.push(`${f}:${lineOf(s, m.index)} span без flex-1`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("всеки ключ help.* съществува на 8-те езика и обяснява нещо", () => {
    const keys = new Set(["help.button"]);
    // Всеки литерал "help.<раздел>.<ключ>" — и в атрибути, и в карти (CAT_HELP, EVENT_HELP,
    // SCOPE_HELP), и в тернарни изрази. Затова картите са с литерални ключове, не сглобени.
    for (const { s } of FILES) {
      for (const m of s.matchAll(/"(help\.[a-z]\w*\.[\w.]+)"/g)) keys.add(m[1]);
    }
    expect(keys.size).toBeGreaterThan(150);
    const bad = [];
    for (const k of keys) {
      for (const l of LANGS) {
        const v = valueOf(l, k);
        if (!v) bad.push(`${l}: липсва ${k}`);
        else if (k !== "help.button" && v.length < 25) bad.push(`${l}: твърде кратко ${k} = ${v}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("сивите обяснителни редове под полетата са преместени в „?“", () => {
    // Остават само живите редове — брояч на знаци и редове с данни в списъците (наградата и
    // победителите на подаръка, броят роли) — те не са обяснение, а състояние.
    const LIVE = /^(.*charCount|auto\.give\.meta|auto\.rr\.rolesCount)$/;
    const bad = [];
    for (const { f, s } of FILES) {
      for (const m of s.matchAll(/<(?:p|span) className="(?:block )?text-xs text-cs-(?:dim|muted) mt-1">\s*\{t\("([\w.]+)"/g)) {
        if (LIVE.test(m[1])) continue;
        bad.push(`${f}:${lineOf(s, m.index)} ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("HelpTip: span с role=button, клавиатура, без портал, не фокусира полето", () => {
    const tip = readFileSync(join(SRC, "components/HelpTip.jsx"), "utf8");
    expect(tip).toMatch(/role="button"/);
    expect(tip).toMatch(/tabIndex=\{0\}/);
    expect(tip).toMatch(/e\.key === "Enter" \|\| e\.key === " "/);
    expect(tip).toMatch(/e\.preventDefault\(\);/);
    expect(tip).toMatch(/aria-expanded=\{open\}/);
    expect(tip).not.toMatch(/createPortal/);
    expect(tip).toMatch(/if \(!text \|\| text === k\) return null;/);
    // Балонът е вътре в <label> — клик по текста му не превключва отметката.
    expect(tip).toMatch(/data-help-text=""[\s\S]*?onClick=\{\(e\) => \{ e\.preventDefault\(\); e\.stopPropagation\(\); \}\}/);
  });

  // 3.13.0 — собственикът: „The use of the ? around the whole panel should be on mouse hover and
  // not on mouse click. On mouse click the UI gets pretty buggy.“
  it("HelpTip: посочване показва, кликът с мишка не превключва, пръстът превключва", () => {
    const tip = readFileSync(join(SRC, "components/HelpTip.jsx"), "utf8");
    expect(tip).toMatch(/onPointerEnter=\{\(e\) => \{ if \(isHover\(e\)\) show\(SHOW_DELAY\); \}\}/);
    expect(tip).toMatch(/onPointerLeave=\{\(e\) => \{ if \(isHover\(e\)\) hide\(HIDE_DELAY\); \}\}/);
    expect(tip).toMatch(/const isHover = \(e\) => e\.pointerType !== "touch";/);
    expect(tip).toMatch(/if \(!viaTouch\.current\) \{ show\(\); return; \}/);
    // Фокусът от клавиатурата показва; с пръст отваря кликът (иначе отвори-затвори).
    expect(tip).toMatch(/onFocus=\{\(\) => \{ if \(!viaTouch\.current\) show\(\); \}\}/);
    expect(tip).toMatch(/role="tooltip"/);
    expect(tip).toMatch(/aria-describedby=\{open \? id : undefined\}/);
  });
  it("HelpTip: балонът плава (fixed) и не бута съдържанието", () => {
    const tip = readFileSync(join(SRC, "components/HelpTip.jsx"), "utf8");
    expect(tip).toMatch(/className="help-tip fixed z-\[80\]/);
    expect(tip).not.toMatch(/basis-full/);
    const css = readFileSync(join(SRC, "index.css"), "utf8");
    // Старото подравняване на реда при отворено обяснение местеше отметката — няма го.
    expect(css).not.toMatch(/label:has\(\[data-help-text\]\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.help-tip \{ animation:/);
  });
});
