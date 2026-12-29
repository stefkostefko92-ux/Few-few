// frontend/src/lib/legalMarkdown.js
// Договорите в `legal/*.md` → блокове за публичната страница и за снимката за търсачките (3.25.1, ТС5).
// Само това, което тези файлове ползват: заглавия, абзаци, списъци, таблици, черта; вътре в реда —
// **удебелено** и `код`. Всичко друго е обикновен текст. HTML от файла никога не минава: React и `esc`
// го показват буквално. Без React/JSX — чете се и под Node (scripts/prerender.mjs).

const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** Markdown → [{ type: h1|h2|h3|p|ul|table|hr, text? | items? | head?+rows? }]. */
export function parseLegal(md) {
  const out = [];
  let para = [];
  const flush = () => { if (para.length) out.push({ type: "p", text: para.join(" ") }); para = []; };
  const lines = String(md ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    const heading = line.match(/^(#{1,3}) (.+)$/);
    if (!line.trim()) flush();
    else if (heading) { flush(); out.push({ type: `h${heading[1].length}`, text: heading[2] }); }
    else if (/^-{3,}$/.test(line)) { flush(); out.push({ type: "hr" }); }
    else if (line.startsWith("- ")) {
      flush();
      const items = [];
      while (lines[i]?.startsWith("- ")) items.push(lines[i++].slice(2).trim());
      i--;
      out.push({ type: "ul", items });
    } else if (line.startsWith("|")) {
      flush();
      const rows = [];
      while (lines[i]?.startsWith("|")) rows.push(cells(lines[i++]));
      i--;
      out.push({ type: "table", head: rows[0], rows: rows.slice(2) }); // rows[1] е чертата |---|
    } else para.push(line.trim());
  }
  flush();
  return out;
}

/** Ред → [{ type: text|strong|code, value }]. */
export function inlineLegal(text) {
  const s = String(text ?? "");
  const out = [];
  let last = 0;
  for (const m of s.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`/g)) {
    if (m.index > last) out.push({ type: "text", value: s.slice(last, m.index) });
    out.push(m[1] !== undefined ? { type: "strong", value: m[1] } : { type: "code", value: m[2] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: "text", value: s.slice(last) });
  return out;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inlineHtml = (s) => inlineLegal(s).map((t) => (t.type === "text" ? esc(t.value) : `<${t.type}>${esc(t.value)}</${t.type}>`)).join("");

/** Целият документ като HTML — за снимката, която четат обхождачите без JavaScript. */
export function legalToHtml(md) {
  return parseLegal(md).map((b) => {
    if (b.type === "hr") return "<hr>";
    if (b.type === "ul") return `<ul>${b.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</ul>`;
    if (b.type === "table") {
      const row = (r, tag) => `<tr>${r.map((c) => `<${tag}>${inlineHtml(c)}</${tag}>`).join("")}</tr>`;
      return `<table><thead>${row(b.head, "th")}</thead><tbody>${b.rows.map((r) => row(r, "td")).join("")}</tbody></table>`;
    }
    return `<${b.type}>${inlineHtml(b.text)}</${b.type}>`;
  }).join("");
}
