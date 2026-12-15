// Tutto lo studio in un unico PDF A4 (italiano), con indice e appendice delle tavole A3.
// Uso: node tools/studio-pdf.mjs   (Playwright + Chromium; CHROMIUM_PATH opzionale; pypdf per l'unione)
// Nessuna dipendenza npm: il markdown dello studio è convertito qui (titoli, tabelle, elenchi, citazioni, codice).
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const OUT = join(root, 'Studio-fattibilita-quadro-PLC.pdf');
const TAVOLE = join(root, 'Tavole-quadro-PLC.pdf');

const PARTS = [
  { id: 'guida', title: 'Guida alla lettura', files: ['README.md'] },
  {
    id: 'parte-1',
    title: 'Parte I — Studio di prodotto (dicembre 2026)',
    note: 'PLC e inverter consigliati, Rust, app e portale, GSM/LTE, permessi e diritto UE del prodotto connesso.',
    files: ['06-sintesi-prodotto-connesso.md', '07-plc-e-linguaggi-rust.md', '08-inverter-bus-diagnostica.md', '09-app-portale-sicurezza.md', '10-permessi-e-conformita.md'],
  },
  {
    id: 'parte-2',
    title: 'Parte II — Studio tecnico del quadro (ottobre 2026)',
    note: 'Lo studio di partenza, con le note di aggiornamento del dicembre 2026 in testa ai file.',
    files: ['01-studio-di-fattibilita.md', '02-normativa-punti.md', '03-costi.md', '04-software-plc-e-web.md', '05-remoto-cybersicurezza.md'],
  },
];

const fileId = (f) => (f === 'README.md' ? 'f-readme' : `f-${f.slice(0, 2)}`);
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9а-я]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

function linkTarget(url) {
  if (/^https?:\/\//.test(url)) return { href: url, ext: true };
  const md = url.match(/^(?:\.\/)?([0-9]{2}-[^#]+\.md|README\.md)(?:#.*)?$/);
  if (md) return { href: `#${fileId(md[1])}` };
  if (/Tavole-quadro-PLC\.pdf|^schemi\/?/.test(url)) return { href: '#appendice-tavole' };
  return null; // cartelle del repository (tools/, collegamenti/): resta solo il testo
}

function inline(src) {
  const codes = [];
  let s = src.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, (_, text, url) => {
    const t = linkTarget(url.replace(/&amp;/g, '&'));
    if (!t) return text;
    return `<a href="${esc(t.href)}"${t.ext ? ' class="ext"' : ''}>${text}</a>`;
  });
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![*\w])/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(«"'—–-])_([^_\s](?:[^_]*?[^_\s])?)_(?=[\s).,;:!?»"'—–-]|$)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[Number(n)])}</code>`);
}

function splitRow(line) {
  const cells = [];
  let cur = '';
  let code = false;
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '`') {
      code = !code;
      cur += ch;
    } else if (ch === '|' && !code) {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function parseList(lines, start) {
  const base = lines[start].match(ITEM)[1].length;
  const ordered = /\d/.test(lines[start].match(ITEM)[2]);
  const first = ordered ? parseInt(lines[start].match(ITEM)[2], 10) : 1;
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(ITEM);
    if (m && m[1].length === base && /\d/.test(m[2]) === ordered) {
      items.push({ text: [m[3]], sub: [] });
      i++;
      continue;
    }
    if (m && m[1].length > base && items.length) {
      const r = parseList(lines, i);
      items[items.length - 1].sub.push(r.html);
      i = r.next;
      continue;
    }
    if (m && m[1].length < base) break;
    if (/^\s*$/.test(lines[i])) {
      const n = lines[i + 1];
      const nm = n && n.match(ITEM);
      if (nm && nm[1].length >= base && /\d/.test(nm[2]) === ordered) {
        i++;
        continue;
      }
      if (n && /^\s+\S/.test(n) && n.match(/^(\s*)/)[1].length > base && !nm) {
        i++;
        continue;
      }
      break;
    }
    if (/^(#{1,6}\s|```|>|\s*\|)/.test(lines[i])) break;
    if (!items.length) break;
    items[items.length - 1].text.push(lines[i].trim());
    i++;
  }
  const tag = ordered ? 'ol' : 'ul';
  const startAttr = ordered && first !== 1 ? ` start="${first}"` : '';
  const html = `<${tag}${startAttr}>${items.map((it) => `<li>${inline(it.text.join(' '))}${it.sub.join('')}</li>`).join('')}</${tag}>`;
  return { html, next: i };
}

function render(md, fid, toc) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const used = new Set();
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) {
      i++;
      continue;
    }
    let m;
    if ((m = l.match(/^```/))) {
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const level = m[1].length;
      const html = inline(m[2]);
      let id = level === 1 ? fid : `${fid}-${slug(html)}`;
      while (used.has(id)) id += '-x';
      used.add(id);
      if (level <= 2) toc.push({ level, id, text: unesc(html.replace(/<[^>]+>/g, '')) });
      out.push(`<h${level} id="${id}">${html}</h${level}>`);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) {
      out.push('<hr>');
      i++;
      continue;
    }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(l);
      const align = splitRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitRow(lines[i++]));
      const td = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${inline(c)}</${tag}>`;
      out.push(
        `<table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c, k) => td('td', c, k)).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
      continue;
    }
    if (/^>/.test(l)) {
      const inner = [];
      while (i < lines.length && /^>/.test(lines[i])) inner.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${render(inner.join('\n'), `${fid}-q${i}`, [])}</blockquote>`);
      continue;
    }
    if (ITEM.test(l)) {
      const r = parseList(lines, i);
      out.push(r.html);
      i = r.next;
      continue;
    }
    const para = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6}\s|```|>|\s*\|)/.test(lines[i]) && !(para.length && ITEM.test(lines[i]))) {
      para.push(lines[i++].trim());
    }
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('\n');
}

function build(pageOf) {
  const toc = [];
  const body = [];
  for (const part of PARTS) {
    if (part.id !== 'guida') {
      toc.push({ level: 0, id: part.id, text: part.title, match: part.title.split(' — ')[1] });
      body.push(`<section class="part" id="${part.id}"><div class="part-k">${esc(part.title.split(' — ')[0])}</div><h1 class="part-t">${esc(part.title.split(' — ')[1])}</h1><p>${esc(part.note)}</p></section>`);
    }
    for (const f of part.files) {
      const md = readFileSync(join(root, f), 'utf8');
      body.push(`<article class="doc">${render(md, fileId(f), toc)}</article>`);
    }
  }
  toc.push({ level: 0, id: 'appendice-tavole', text: 'Appendice — Le 16 tavole A3 (ottobre 2026)', match: 'Appendice — Le 16 tavole A3' });
  const pg = (id) => (pageOf && pageOf[id] ? pageOf[id] : '');
  const tocHtml = toc
    .map((t) => `<li class="l${t.level}"><a href="#${t.id}"><span class="t">${esc(t.text)}</span><span class="p">${pg(t.id)}</span></a></li>`)
    .join('');
  const html = `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Quadro di manovra a PLC per ascensori — studio di fattibilità</title><style>
@page { size: A4; margin: 17mm 15mm 18mm 15mm; }
html { font-family: 'DejaVu Sans', sans-serif; font-size: 9.3pt; line-height: 1.45; color: #1b1f23; }
body { margin: 0; }
.cover { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; break-after: page; }
.cover .brand { font-size: 10pt; letter-spacing: .14em; text-transform: uppercase; color: #0b3d5c; font-weight: bold; }
.cover h1 { font-size: 27pt; line-height: 1.15; color: #0b3d5c; margin: 0 0 6mm; border: 0; padding: 0; }
.cover .sub { font-size: 12.5pt; color: #34414c; max-width: 150mm; }
.cover .meta { border-top: 2px solid #0b3d5c; padding-top: 4mm; font-size: 9.5pt; color: #34414c; }
.cover .meta b { color: #1b1f23; }
.cover .disc { margin-top: 4mm; font-size: 8.5pt; color: #5a6670; }
.toc { break-after: page; }
.toc h2 { font-size: 16pt; color: #0b3d5c; margin: 0 0 4mm; }
.toc ol { list-style: none; padding: 0; margin: 0; }
.toc li a { display: flex; gap: 3mm; color: inherit; padding: .8mm 0; }
.toc li .t { flex: 1; }
.toc li .p { width: 10mm; text-align: right; font-variant-numeric: tabular-nums; }
.toc li.l0 a { font-weight: bold; color: #0b3d5c; margin-top: 3mm; border-bottom: 1px solid #c9d3da; }
.toc li.l1 a { font-weight: bold; }
.toc li.l2 a { padding-left: 6mm; font-size: 8.6pt; color: #34414c; }
.part { break-before: page; break-after: page; padding-top: 80mm; }
.part-k { font-size: 11pt; letter-spacing: .12em; text-transform: uppercase; color: #8a6d00; font-weight: bold; }
.part-t { font-size: 24pt; color: #0b3d5c; border: 0; margin: 3mm 0 5mm; }
.part p { font-size: 11pt; color: #34414c; max-width: 150mm; }
.doc { break-before: page; }
.doc h1 { font-size: 16.5pt; line-height: 1.25; color: #0b3d5c; border-bottom: 2px solid #0b3d5c; padding-bottom: 2mm; margin: 0 0 4mm; }
h2 { font-size: 12.5pt; color: #0b3d5c; margin: 6mm 0 2mm; break-after: avoid; }
h3 { font-size: 10.5pt; color: #1b1f23; margin: 4.5mm 0 1.5mm; break-after: avoid; }
h4, h5, h6 { font-size: 9.6pt; margin: 3.5mm 0 1mm; break-after: avoid; }
p { margin: 0 0 2.4mm; }
ul, ol { margin: 0 0 2.6mm; padding-left: 6mm; }
li { margin: .6mm 0; }
table { border-collapse: collapse; width: 100%; font-size: 7.9pt; line-height: 1.35; margin: 1.5mm 0 3.5mm; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { border: 1px solid #c9d3da; padding: 1.1mm 1.5mm; vertical-align: top; text-align: left; overflow-wrap: break-word; }
td code, td a.ext { overflow-wrap: anywhere; }
th { background: #e6edf2; color: #0b3d5c; }
tbody tr:nth-child(even) td { background: #f7f9fa; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: .86em; background: #eef1f4; padding: 0 .6mm; border-radius: .6mm; overflow-wrap: break-word; }
pre { background: #f4f6f8; border: 1px solid #dde3e8; padding: 3mm; margin: 2mm 0 3.5mm; break-inside: avoid; white-space: pre; overflow: hidden; }
pre code { background: none; padding: 0; font-size: 7.15pt; line-height: 1.3; overflow-wrap: normal; }
blockquote { margin: 0 0 3.5mm; padding: 2mm 3.5mm; border-left: 1.2mm solid #d4a100; background: #fff8e3; }
blockquote p:last-child { margin-bottom: 0; }
a { color: #0b5d8c; text-decoration: none; }
a.ext { overflow-wrap: anywhere; }
hr { border: 0; border-top: 1px solid #c9d3da; margin: 4mm 0; }
.app { break-before: page; padding-top: 70mm; }
.app h1 { font-size: 22pt; color: #0b3d5c; border: 0; }
.app p { font-size: 10.5pt; color: #34414c; max-width: 155mm; }
</style></head><body>
<section class="cover">
  <div class="brand">Carbon Stealth VCC</div>
  <div>
    <h1>Quadro di manovra a PLC per ascensori</h1>
    <div class="sub">Studio di fattibilità completo: PLC e inverter compatibili, diagnostica via bus, linguaggio di programmazione (Rust), interfaccia web da smartphone, modulo GSM/LTE, portale e app per la diagnostica remota, norme, permessi e diritto UE del prodotto connesso.</div>
  </div>
  <div>
    <div class="meta"><b>Edizione:</b> 11 dicembre 2026 (studio di prodotto) · 7 ottobre 2026 (studio tecnico)<br><b>Lingua:</b> italiano · <b>Stato:</b> studio, non progetto esecutivo</div>
    <div class="disc">Documento di studio: non è un progetto esecutivo né una dichiarazione di conformità. La conformità la decidono progettista, installatore e soggetto della verifica. Nessun testo di norma è riprodotto: compaiono solo sigla, edizione, numero di punto, termine tecnico e valore. I prezzi senza fonte non compaiono; le ipotesi sono dichiarate.</div>
  </div>
</section>
<nav class="toc"><h2>Indice</h2><ol>${tocHtml}</ol></nav>
${body.join('\n')}
<section class="app" id="appendice-tavole"><h1>Appendice — Le 16 tavole A3</h1>
<p>Le pagine seguenti riportano le 16 tavole A3 orizzontali dello studio tecnico di ottobre 2026 (architettura, potenza, catene di sicurezza, I/O, bus CAN, porte, ispezione ed emergenza, rete, stati, ruoli web, layout del quadro, espansione).</p>
<p><b>Attenzione:</b> la tavola della rete (modem 5G nel quadro, VPN) è superata dallo studio di prodotto di dicembre 2026: il quadro è solo Ethernet, con un router CE di terzi esterno (LTE + Wi-Fi) e un unico canale MQTT 5 con TLS 1.3 e mTLS (file 06, 09 e 10). Anche il controllore delle tavole è quello dello studio di ottobre; quello consigliato oggi è indicato nei file 06 e 07.</p></section>
</body></html>`;
  return { html, toc };
}

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require('/opt/node-tools/node_modules/playwright'));
}

const work = mkdtempSync(join(tmpdir(), 'studio-pdf-'));
const footer = `<div style="font-family:'DejaVu Sans',sans-serif;font-size:7pt;color:#6b7680;width:100%;padding:0 15mm;display:flex;justify-content:space-between"><span>Quadro di manovra a PLC per ascensori — studio di fattibilità · Carbon Stealth VCC</span><span>pag. <span class="pageNumber"></span></span></div>`;

async function renderPdf(browser, html, path) {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({ path, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer, margin: { top: '17mm', bottom: '18mm', left: '15mm', right: '15mm' }, outline: true, tagged: true });
  await page.close();
}

// Pagine dei titoli: dal segnalibro (outline) che Chromium genera dai titoli, letto con pypdf; ricerca in ordine.
const OUTLINE_PY = `import sys, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1])
out = []
def walk(items):
    for it in items:
        if isinstance(it, list):
            walk(it)
        else:
            out.append([str(it.title), r.get_destination_page_number(it) + 1])
walk(r.outline)
print(json.dumps({"pages": len(r.pages), "outline": out}))`;

function findPages(pdf, toc) {
  const script = join(work, 'outline.py');
  writeFileSync(script, OUTLINE_PY);
  const { pages, outline } = JSON.parse(execFileSync('python3', ['-I', script, pdf]).toString());
  const norm = (s) => s.replace(/\s+/g, '').toLowerCase(); // Chromium toglie lo spazio dove il titolo va a capo
  const pageOf = {};
  let k = 0;
  for (const t of toc) {
    const want = norm(t.match ?? t.text);
    while (k < outline.length && norm(outline[k][0]) !== want) k++;
    if (k >= outline.length) throw new Error(`titolo non trovato nel segnalibro: ${t.text} · segnalibro: ${JSON.stringify(outline.slice(0, 8))}`);
    pageOf[t.id] = outline[k][1];
    k++;
  }
  return { pageOf, pages };
}

let browser;
try {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const first = build(null);
  const p1 = join(work, 'p1.pdf');
  await renderPdf(browser, first.html, p1);
  const { pageOf } = findPages(p1, first.toc);
  const second = build(pageOf);
  const p2 = join(work, 'p2.pdf');
  await renderPdf(browser, second.html, p2);
  const check = findPages(p2, second.toc);
  for (const [id, pg] of Object.entries(pageOf)) if (check.pageOf[id] !== pg) throw new Error(`indice instabile: ${id} ${pg} → ${check.pageOf[id]}`);
  if (!existsSync(TAVOLE)) throw new Error(`manca ${TAVOLE}: genera prima le tavole (node tools/pdf.mjs)`);
  const py = `import sys
from pypdf import PdfWriter, PdfReader
w = PdfWriter(clone_from=sys.argv[1])
w.append(PdfReader(sys.argv[2]), outline_item="Appendice — tavole A3")
w.add_metadata({"/Title": "Quadro di manovra a PLC per ascensori — studio di fattibilità", "/Author": "Carbon Stealth VCC", "/Subject": "Studio di fattibilità (IT), 2026-12-11", "/Lang": "it"})
w.write(sys.argv[3])`;
  writeFileSync(join(work, 'merge.py'), py);
  execFileSync('python3', ['-I', join(work, 'merge.py'), p2, TAVOLE, OUT]);
  console.log(`PDF scritto: ${OUT} (${check.pages} pagine A4 + tavole A3)`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  rmSync(work, { recursive: true, force: true });
}
