#!/usr/bin/env node
// prehod.mjs — преход между две картини с GLSL шейдър (gl-transitions, подбрани, MIT: tools/video/prehodi/).
// Рендерира кадри в Chromium без мрежа; сглобяването в клип е с ffmpeg (командата се отпечатва).
//
//   node tools/video/prehod.mjs <от.png> <към.png> --name Fade [--seconds 1] [--fps 30] [--size 1920x1080] --out <папка>
//   node tools/video/prehod.mjs --list
import { readFileSync, readdirSync, writeFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromium } from "../lib/browser.mjs";
import { isMain } from "../lib/is-main.mjs";

export const DIR = join(dirname(fileURLToPath(import.meta.url)), "prehodi");
export const listTransitions = () => readdirSync(DIR).filter((f) => f.endsWith(".glsl")).map((f) => f.slice(0, -5)).sort();

const SIZES = { float: 1, int: 1, bool: 1, vec2: 2, ivec2: 2, vec3: 3, vec4: 4 };

/** Стойностите по подразбиране стоят в коментар след декларацията: `uniform vec2 d; // = vec2(1.0, 0.0)`. */
export function parseParams(src) {
  return [...src.matchAll(/^\s*uniform\s+(float|int|bool|vec2|ivec2|vec3|vec4)\s+(\w+)\s*;\s*\/\/\s*=\s*(.+)$/gm)].map((m) => {
    const [, type, name, raw] = m;
    // само самата стойност — зад нея често има бележка
    const lit = /^\s*(?:i?vec\d\(([^)]*)\)|(true|false|-?\d*\.?\d+(?:e-?\d+)?))/.exec(raw);
    const inner = lit ? lit[1] ?? lit[2] : "";
    let value = inner.split(",").map((v) => (v.trim() === "true" ? 1 : v.trim() === "false" ? 0 : Number.parseFloat(v)));
    if (value.length === 1 && SIZES[type] > 1) value = Array(SIZES[type]).fill(value[0]);
    if (value.length !== SIZES[type] || !value.every(Number.isFinite)) throw new Error(`нечетим параметър ${name}: ${raw}`);
    return { name, type, value };
  });
}

const fragment = (body) => `precision highp float;
varying vec2 vUv;
uniform sampler2D from_, to_;
uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture2D(from_, uv); }
vec4 getToColor(vec2 uv) { return texture2D(to_, uv); }
${body}
void main() { gl_FragColor = transition(vUv); }`;

// Изпълнява се в страницата: един canvas, две текстури, по един програм на преход.
const PAGE = `<!doctype html><meta charset="utf-8"><canvas id="c"></canvas><script>
const cv = document.getElementById("c");
let gl, prog, loc = {};
const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
async function texture(unit, src) {
  const img = new Image(); img.src = src; await img.decode();
  // картината запълва кадъра (cover), без разтегляне
  const k = Math.max(cv.width / img.width, cv.height / img.height), box = document.createElement("canvas");
  box.width = cv.width; box.height = cv.height;
  const g = box.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, box.width, box.height); // прозрачната картина лежи върху черно, иначе цветът изскача
  g.drawImage(img, (cv.width - img.width * k) / 2, (cv.height - img.height * k) / 2, img.width * k, img.height * k);
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, box);
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
}
window.init = async ({ a, b, width, height }) => {
  cv.width = width; cv.height = height;
  gl = cv.getContext("webgl", { preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error("няма WebGL");
  await texture(0, a); await texture(1, b);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
};
window.use = ({ frag, params }) => {
  prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, "attribute vec2 p; varying vec2 vUv; void main(){ vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }"));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const at = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(prog, n);
  gl.uniform1i(u("from_"), 0); gl.uniform1i(u("to_"), 1); gl.uniform1f(u("ratio"), cv.width / cv.height);
  for (const { name, type, value } of params) {
    const l = u(name); if (!l) continue;
    if (type === "int" || type === "bool") gl.uniform1i(l, value[0]);
    else if (type === "ivec2") gl.uniform2iv(l, value);
    else gl["uniform" + value.length + "fv"](l, value);
  }
  loc.progress = u("progress");
};
window.draw = (p) => { gl.viewport(0, 0, cv.width, cv.height); gl.uniform1f(loc.progress, p); gl.drawArrays(gl.TRIANGLES, 0, 3); };
window.png = (p) => { window.draw(p); return cv.toDataURL("image/png").split(",")[1]; };
window.pixels = (p) => { window.draw(p); const d = new Uint8Array(cv.width * cv.height * 4); gl.readPixels(0, 0, cv.width, cv.height, gl.RGBA, gl.UNSIGNED_BYTE, d);
  const out = []; for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]); return out; };
</script>`;

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
// Вход: цвят (#rrggbb — за проби) или растерен файл. SVG не се приема.
function source(x, width, height) {
  if (/^#[0-9a-f]{6}$/i.test(x)) return { color: x };
  const mime = MIME[extname(x).toLowerCase()];
  if (!mime) throw new Error(`само PNG, JPEG или WebP: ${x}`);
  const info = statSync(x);
  if (!info.isFile()) throw new Error(`не е обикновен файл: ${x}`); // именуван канал увисва при четене
  if (info.size > 40e6) throw new Error(`твърде голям файл: ${x}`);
  return { url: `data:${mime};base64,${readFileSync(x).toString("base64")}` };
}

/** Страница без мрежа с двете картини; `use(име)` сменя прехода. */
export async function openStage(browser, { a, b, width = 1920, height = 1080 }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.route("**/*", (r) => r.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(PAGE);
  const src = [source(a, width, height), source(b, width, height)];
  await page.evaluate(async ({ src, width, height }) => {
    const url = (s) => { if (s.url) return s.url; const c = document.createElement("canvas"); c.width = width; c.height = height; const g = c.getContext("2d"); g.fillStyle = s.color; g.fillRect(0, 0, width, height); return c.toDataURL(); };
    await window.init({ a: url(src[0]), b: url(src[1]), width, height });
  }, { src, width, height });
  return {
    errors,
    async use(name) {
      if (!listTransitions().includes(name)) throw new Error(`непознат преход: ${name}`);
      const body = readFileSync(join(DIR, `${name}.glsl`), "utf8");
      await page.evaluate((o) => window.use(o), { frag: fragment(body), params: parseParams(body) });
    },
    pixels: (p) => page.evaluate((v) => window.pixels(v), p),
    png: async (p) => Buffer.from(await page.evaluate((v) => window.png(v), p), "base64"),
  };
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  const usage = () => { console.error("употреба: node tools/video/prehod.mjs <от> <към> --name <преход> [--seconds 1] [--fps 30] [--size 1920x1080] --out <папка>\n          node tools/video/prehod.mjs --list"); process.exit(2); };
  if (argv[0] === "--list") { console.log(listTransitions().join("\n")); process.exit(0); }
  const opt = (n, d) => { const i = argv.indexOf(`--${n}`); if (i < 0) return d; const v = argv[i + 1]; if (v === undefined || v.startsWith("--")) usage(); return v; };
  const [a, b] = argv;
  const name = opt("name"), out = opt("out"), seconds = Number(opt("seconds", "1")), fps = Number(opt("fps", "30"));
  const size = /^(\d{2,4})x(\d{2,4})$/.exec(opt("size", "1920x1080"));
  if (!a || !b || a.startsWith("--") || b.startsWith("--") || !out || !listTransitions().includes(name) || !(seconds >= 0.1 && seconds <= 10) || !(Number.isInteger(fps) && fps >= 1 && fps <= 120) || !size) usage();
  const [width, height] = [Number(size[1]), Number(size[2])];
  if (width > 4096 || height > 4096 || width % 2 || height % 2) usage(); // H.264 yuv420p иска четни страни
  try {
    source(a, width, height); source(b, width, height);
    // само в нова или празна папка: стари кадри не влизат в клипа и нищо чуждо не се презаписва през symlink
    if (existsSync(out) && readdirSync(out).length) throw new Error(`папката не е празна: ${out}`);
  } catch (e) { console.error(e.message); process.exit(2); }
  const launched = await launchChromium();
  if (!launched?.browser) { console.error("няма Chromium — виж node tools/video/doctor.mjs"); process.exit(1); }
  try {
    const stage = await openStage(launched.browser, { a, b, width, height });
    await stage.use(name);
    mkdirSync(out, { recursive: true });
    const frames = Math.max(2, Math.round(seconds * fps));
    for (let i = 0; i < frames; i++) writeFileSync(join(out, `f${String(i).padStart(4, "0")}.png`), await stage.png(i / (frames - 1)), { flag: "wx" });
    // командата не носи пътя: пуска се в самата папка, няма какво да се екранира
    console.log(`${frames} кадъра в ${resolve(out)}\nсглобяване (пусни в тази папка):\nffmpeg -framerate ${fps} -i f%04d.png -vf scale=out_color_matrix=bt709:out_range=tv -c:v libx264 -pix_fmt yuv420p -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv prehod.mp4`);
  } finally {
    await launched.browser.close();
  }
}
