// Генератор на празничните 3D илюстрации на „За Бобов дол“ — three.js сцена,
// рендерирана в Chromium и записана като растерен WebP с прозрачност (правилото
// на собственика: илюстрациите са 3D, никога SVG; без CDN — three е локален).
//
//   npm i --prefix /tmp/three-tool three@0.187.0            (веднъж, извън проекта)
//   THREE_DIR=/tmp/three-tool/node_modules/three \
//   NODE_PATH=/opt/node-tools/node_modules node scripts/brand/gen-festive.js   (от zabobovdol/)
//
// Пише: public/festive/ornaments.webp (героят на началната, 720×840 → показва се 360×420),
// public/festive/bauble.webp (футърът, 160×160 → 40×40), public/festive/star.webp (поздравът, 96×96 → 24×24).
const { chromium } = require("playwright");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.resolve(__dirname, "../..");
const FONTS = path.join(ROOT, "scripts/howto-mockups/assets/fonts");
const THREE_DIR = process.env.THREE_DIR || path.dirname(require.resolve("three/package.json"));
const OUT = path.join(ROOT, "public/festive");

// Цветовете на бранда (tailwind.config.ts).
const C = { navy: "#2a3da6", navyDeep: "#141b57", gold: "#f3b01f", goldLight: "#fbc94a", crimson: "#c4161c", fir: "#0f6b4f" };

const SCENE = `<!doctype html><html lang="bg"><head><meta charset="utf-8">
<style>html,body{margin:0;background:transparent}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><script type="module">
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const q = new URLSearchParams(location.search);
const JOB = q.get("job"), W = +q.get("w"), H = +q.get("h");
const C = ${JSON.stringify(C)};

const bitter = new FontFace("Bitter", "url(/fonts/bitter/bitter-cyrillic-800-normal.woff2)", { weight: "800" });
document.fonts.add(await bitter.load());

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight("#fff1d6", 2.4); key.position.set(-4, 5, 6); scene.add(key);
const rim = new THREE.DirectionalLight("#9db7ff", 3.2); rim.position.set(5, 2, -4); scene.add(rim);
const rim2 = new THREE.DirectionalLight("#ffd9a0", 1.4); rim2.position.set(-5, -1, -3); scene.add(rim2);

// Шарката на голямата топка: „БД“ в злато отпред (u = 0,25 гледа към камерата),
// две златни ленти с точки и бели снежинки. Втората карта казва къде е метал.
function ornamentMaps(base, withMark) {
  const cw = 2048, ch = 1024;
  const col = document.createElement("canvas"); col.width = cw; col.height = ch;
  const mr = document.createElement("canvas"); mr.width = cw; mr.height = ch;
  const a = col.getContext("2d"), b = mr.getContext("2d");
  const g = a.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, base[0]); g.addColorStop(1, base[1]);
  a.fillStyle = g; a.fillRect(0, 0, cw, ch);
  b.fillStyle = "rgb(0,40,60)"; b.fillRect(0, 0, cw, ch); // стъкло: ниска грапавост (G), малко метал (B)
  const gold = (ctx, metal) => { ctx.fillStyle = metal ? "rgb(0,70,255)" : C.goldLight; ctx.strokeStyle = ctx.fillStyle; };
  for (const v of [0.3, 0.7]) {
    for (const [ctx, m] of [[a, false], [b, true]]) {
      gold(ctx, m);
      ctx.fillRect(0, ch * v - 7, cw, 14);
      for (let x = 0; x < cw; x += 64) { ctx.beginPath(); ctx.arc(x + 32, ch * v + (v < 0.5 ? -34 : 34), 9, 0, 7); ctx.fill(); }
    }
  }
  if (withMark) {
    for (const [ctx, m] of [[a, false], [b, true]]) {
      gold(ctx, m);
      ctx.font = "800 250px Bitter"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("БД", cw * 0.25, ch * 0.5 + 6);
      ctx.fillRect(cw * 0.25 - 92, ch * 0.5 + 118, 184, 20);
    }
  }
  // Снежинки по бялата част (само цвят — не са метал).
  a.strokeStyle = "rgba(255,255,255,0.85)"; a.lineWidth = 5; a.lineCap = "round";
  const flake = (x, y, r) => { for (let i = 0; i < 6; i++) { const t = (i * Math.PI) / 3; a.beginPath(); a.moveTo(x, y); a.lineTo(x + r * Math.cos(t), y + r * Math.sin(t)); a.stroke();
    const mx = x + r * 0.6 * Math.cos(t), my = y + r * 0.6 * Math.sin(t);
    for (const s of [-1, 1]) { a.beginPath(); a.moveTo(mx, my); a.lineTo(mx + r * 0.3 * Math.cos(t + s * 0.8), my + r * 0.3 * Math.sin(t + s * 0.8)); a.stroke(); } } };
  for (const [u, v, r] of [[0.06, 0.5, 46], [0.44, 0.5, 46], [0.62, 0.5, 40], [0.82, 0.5, 46], [0.15, 0.15, 30], [0.36, 0.86, 30], [0.7, 0.14, 28], [0.9, 0.86, 28]]) flake(cw * u, ch * v, r);
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(col, true), mr: tex(mr, false) };
}

const goldMetal = new THREE.MeshPhysicalMaterial({ color: "#e0aa3e", metalness: 1, roughness: 0.28, clearcoat: 0.4 });

/** Топка с капаче и халка; конецът отива нагоре извън кадъра. */
function bauble({ r, pos, base, mark = false, plain = null, string = C.crimson, rotY = 0 }) {
  const grp = new THREE.Group();
  let mat;
  if (plain) mat = new THREE.MeshPhysicalMaterial({ color: plain, metalness: 0.45, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04 });
  else { const m = ornamentMaps(base, mark); mat = new THREE.MeshPhysicalMaterial({ map: m.map, roughnessMap: m.mr, metalnessMap: m.mr, metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.05 }); }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 128, 96), mat); ball.rotation.y = rotY; grp.add(ball);
  const capH = r * 0.26;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.24, capH, 48), goldMetal); cap.position.y = r * 0.98 + capH / 2 - r * 0.06; grp.add(cap);
  for (let i = 0; i < 3; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.225 - i * r * 0.012, r * 0.018, 12, 48), goldMetal); ring.rotation.x = Math.PI / 2; ring.position.y = cap.position.y - capH / 2 + capH * (0.25 + i * 0.3); grp.add(ring); }
  const loop = new THREE.Mesh(new THREE.TorusGeometry(r * 0.09, r * 0.022, 16, 40), goldMetal); loop.position.y = cap.position.y + capH / 2 + r * 0.08; grp.add(loop);
  const strMat = new THREE.MeshStandardMaterial({ color: string, roughness: 0.6 });
  const str = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.012 + 0.006, r * 0.012 + 0.006, 12, 8), strMat); str.position.y = loop.position.y + 6; grp.add(str);
  grp.position.set(...pos);
  scene.add(grp);
  return grp;
}

// Златна звезда (екструдиран контур със заобляне).
function star(scale) {
  const s = new THREE.Shape(); const n = 5, R = 1, r = 0.45;
  for (let i = 0; i < n * 2; i++) { const t = (i * Math.PI) / n + Math.PI / 2, rr = i % 2 ? r : R; const x = Math.cos(t) * rr, y = Math.sin(t) * rr; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.1, bevelSegments: 6 }); geo.center();
  const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: "#f1b52c", metalness: 1, roughness: 0.22, clearcoat: 0.6 }));
  m.scale.setScalar(scale); scene.add(m); return m;
}

let camera;
if (JOB === "ornaments") {
  camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 100); camera.position.set(0, 0, 11); camera.lookAt(0, 0.1, 0);
  bauble({ r: 0.68, pos: [-1.35, 1.45, -1.6], base: ["#d0202a", "#86101a"], string: C.goldLight, rotY: 0.6 });
  bauble({ r: 0.5, pos: [1.15, 2.05, -1.0], plain: "#d9a12c", string: C.crimson });
  bauble({ r: 1.3, pos: [0.0, -0.7, 0], base: ["#3448c4", "#18227a"], mark: true, string: C.crimson, rotY: -0.08 });
  bauble({ r: 0.42, pos: [1.95, -1.75, 0.5], plain: "#eef2fb", string: C.goldLight });
  const st = star(0.34); st.position.set(-1.6, -1.85, 0.9); st.rotation.set(0.15, 0.45, -0.12);
  const st2 = star(0.2); st2.position.set(-0.85, -2.05, 1.2); st2.rotation.set(-0.1, -0.5, 0.3);
} else if (JOB === "bauble") {
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100); camera.position.set(0, 0, 6.2); camera.lookAt(0, 0.12, 0);
  bauble({ r: 1.25, pos: [0, -0.18, 0], base: ["#3448c4", "#18227a"], mark: true, string: C.crimson, rotY: -0.06 });
} else {
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100); camera.position.set(0, 0, 5.4);
  const st = star(1.1); st.rotation.set(0.12, 0.38, 0);
}
renderer.render(scene, camera);
window.__webp = renderer.domElement.toDataURL("image/webp", 0.92);
window.__done = true;
</script></body></html>`;

const MIME = { ".js": "text/javascript", ".woff2": "font/woff2", ".html": "text/html; charset=utf-8" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  let file = null;
  if (u.pathname === "/scene.html") { res.writeHead(200, { "content-type": MIME[".html"] }); return res.end(SCENE); }
  if (u.pathname.startsWith("/three/")) file = path.join(THREE_DIR, path.normalize(u.pathname.slice(7)));
  if (u.pathname.startsWith("/fonts/")) file = path.join(FONTS, path.normalize(u.pathname.slice(7)));
  const base = u.pathname.startsWith("/three/") ? THREE_DIR : FONTS;
  if (!file || !file.startsWith(base) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

const JOBS = [
  { job: "ornaments", w: 720, h: 840, out: "ornaments.webp" },
  { job: "bauble", w: 160, h: 160, out: "bauble.webp" },
  { job: "star", w: 96, h: 96, out: "star.webp" },
];

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const j of JOBS) {
    const p = await browser.newPage({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: 1 });
    p.on("pageerror", (e) => console.error("  ✗", e.message));
    await p.goto(`http://127.0.0.1:${port}/scene.html?job=${j.job}&w=${j.w}&h=${j.h}`);
    await p.waitForFunction(() => window.__done === true, null, { timeout: 120000 });
    const data = await p.evaluate(() => window.__webp);
    if (!data.startsWith("data:image/webp;base64,")) throw new Error(`${j.job}: браузърът не върна WebP`);
    fs.writeFileSync(path.join(OUT, j.out), Buffer.from(data.split(",")[1], "base64"));
    console.log("✔", `public/festive/${j.out}`, `${(fs.statSync(path.join(OUT, j.out)).size / 1024).toFixed(1)} KB`);
    await p.close();
  }
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  server.close();
  process.exit(1);
});
