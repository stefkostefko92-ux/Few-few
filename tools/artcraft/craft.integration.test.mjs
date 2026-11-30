// craft.integration.test.mjs — истинските занаяти през craft.mjs. Пропуска се без двоичните файлове
// (`node tools/artcraft/craft.mjs install pdfcraft` на Linux; ArtCraft Launcher на Windows).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, statSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBinary, runCraft } from "./craft.mjs";

const work = mkdtempSync(join(tmpdir(), "artcraft-int-"));
after(() => rmSync(work, { recursive: true, force: true }));
const opts = { roots: [work], cwd: work, workBase: work };

/** Минимален валиден PDF с една страница и текст (Helvetica), с изчислени отмествания в xref. */
function tinyPdf(text) {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

const hasPdf = Boolean(findBinary("pdfcraft"));

test("PdfCraft: текст в реда на четене и info като JSON", { skip: !hasPdf && "pdfcraft-cli не е инсталиран" }, () => {
  writeFileSync(join(work, "norma.pdf"), tinyPdf("EN 81-20 punto 5.2.1 Carbon Stealth"));
  const t = runCraft("pdfcraft", ["text", "norma.pdf"], opts);
  assert.equal(t.code, 0, t.stderr);
  assert.match(t.stdout, /EN 81-20 punto 5\.2\.1/);
  const i = runCraft("pdfcraft", ["info", "norma.pdf"], opts);
  assert.equal(i.code, 0, i.stderr);
  assert.doesNotThrow(() => JSON.parse(i.stdout), "info е JSON");
});

test("PdfCraft: сливане и извличане на страници под корена", { skip: !hasPdf && "pdfcraft-cli не е инсталиран" }, () => {
  writeFileSync(join(work, "a.pdf"), tinyPdf("Strana A"));
  writeFileSync(join(work, "b.pdf"), tinyPdf("Strana B"));
  const c = runCraft("pdfcraft", ["combine", "a.pdf", "b.pdf", "--out", "ab.pdf"], opts);
  assert.equal(c.code, 0, c.stderr);
  assert.ok(existsSync(join(work, "ab.pdf")) && statSync(join(work, "ab.pdf")).size > 0);
  const e = runCraft("pdfcraft", ["extract", "ab.pdf", "--pages", "2", "--out", "b2.pdf"], opts);
  assert.equal(e.code, 0, e.stderr);
  const t = runCraft("pdfcraft", ["text", "b2.pdf"], opts);
  assert.match(t.stdout, /Strana B/);
  assert.doesNotMatch(t.stdout, /Strana A/);
});

/** PNG с плътен цвят (RGB 8 бита) — без зависимости. */
function solidPng(w, h, [r, g, b]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // битова дълбочина
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const hasPhoto = Boolean(findBinary("photocraft"));

test("PhotoCraft: миниатюра 1280×720 и WebP (рецептата за корици)", { skip: !hasPhoto && "photocraft-cli не е инсталиран" }, () => {
  writeFileSync(join(work, "cover.png"), solidPng(2560, 1440, [200, 30, 40]));
  const r = runCraft(
    "photocraft",
    ["run", "cover.png", "--cmd", "image.imageSize", "--params", '{"width":1280,"height":720}', "--out", "thumb.png"],
    opts,
  );
  assert.equal(r.code, 0, r.stderr);
  const i = runCraft("photocraft", ["info", "thumb.png"], opts);
  assert.equal(i.code, 0, i.stderr);
  const info = JSON.parse(i.stdout);
  assert.equal(info.width, 1280, i.stdout.slice(0, 300));
  assert.equal(info.height, 720);
  const c = runCraft("photocraft", ["convert", "thumb.png", "thumb.webp"], opts);
  assert.equal(c.code, 0, c.stderr);
  assert.ok(statSync(join(work, "thumb.webp")).size > 0);
});
