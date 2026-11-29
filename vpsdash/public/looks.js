// Изгледите на панела (v1.20) — ЧИСТАТА част: избор, нормализиране на данните и
// геометрията на сцените. Рисуването е в scene-reactor.js / scene-city.js, а
// жицата към панела — в scene.js. Тук няма DOM, затова `test/looks.test.js` пази
// всичко, което може да лъже: празен екран без WebGL2, застъпени етикети,
// „нула", когато не знаем.

export const LOOKS = [
  { id: 'topo', label: 'Топокарта', gl: false, note: 'Лек изглед: рейл, табове и карта на Обзор. Без нищо на заден план.' },
  { id: 'reactor', label: 'Реактор', gl: true, note: 'Сървърът е ядро от плазма; хъбовете обикалят по орбити. Щракнеш ли място — гмуркане и панел.' },
  { id: 'city', label: 'Нощен град', gl: true, note: 'Машината е град през нощта: квартал = хъб, кула = секция, улици = трафик. Влачи, за да завъртиш.' },
];

// Изборът е на браузъра (като езика). Сцена без WebGL2 не се избира никога; без
// видеокарта (`software`) сцената не е подразбиране — изричният избор се уважава.
export function resolveLook(stored, { webgl2 = false, software = false } = {}) {
  const l = LOOKS.find((x) => x.id === stored);
  if (!l) return webgl2 && !software ? 'reactor' : 'topo';
  return l.gl && !webgl2 ? 'topo' : l.id;
}

// WebGL, рисуван от процесора (SwiftShader, llvmpipe, …): сцената там гори
// процесора — точно на машината, която и без това е слаба. Измерено: обиколката
// на гейта в безглав Chromium падна от 47 s на 270 s при сцена по подразбиране.
export function isSoftwareRenderer(name) {
  return /swiftshader|llvmpipe|softpipe|lavapipe|software|microsoft basic render/i.test(String(name || ''));
}

const unit = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

// Снимката от /stream/metrics → дялове 0..1. Липсващото остава null.
export function sceneLoad(snap) {
  // `null / 100` е 0 — точно капанът „не знам → нула“; затова типът се проверява.
  const cpu = typeof snap?.cpuPct === 'number' ? unit(snap.cpuPct / 100) : null;
  const m = snap?.mem;
  const mem = m && typeof m.used === 'number' && m.total ? unit(m.used / m.total) : null;
  const ds = (snap?.disks || []).map((d) => d?.usePercent).filter((x) => typeof x === 'number');
  const disk = ds.length ? unit(Math.max(...ds) / 100) : null;
  const rx = typeof snap?.net?.rxBps === 'number' ? snap.net.rxBps : null;
  const known = [cpu, mem].filter((x) => x != null);
  const load = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  return { cpu, mem, disk, rx, load };
}

// 0 спокойно · 1 внимание · 2 критично · null = алармите не отговориха.
export function alertLevel(alerts) {
  if (alerts == null) return null;
  if (alerts.some((a) => a.severity === 'critical')) return 2;
  if (alerts.some((a) => a.severity === 'warning')) return 1;
  return 0;
}

// Хоризонталният център на етикет с ширина w — целият вътре в [0, W] (±pad).
export function clampX(x, w, W, pad = 6) {
  const half = w / 2 + pad;
  return half * 2 >= W ? W / 2 : Math.min(W - half, Math.max(half, x));
}

// Етикети {x: център, y: долен ръб, w, h} → нови долни ръбове без застъпване.
// По-близкият (по-долу на екрана) стои; другият отстъпва нагоре, а ако горе няма
// място — надолу. Несблъскващите се не мърдат.
export function deoverlap(items, { gap = 4, top = 0, bottom = Infinity } = {}) {
  const ys = items.map((it) => Math.min(bottom, Math.max(top + it.h, it.y)));
  const order = items.map((_, i) => i).sort((a, b) => ys[b] - ys[a]);
  const placed = [];
  const hit = (i, y) => placed.find((j) => {
    const a = items[i], b = items[j];
    return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && y - a.h < ys[j] + gap && ys[j] - b.h < y + gap;
  });
  for (const i of order) {
    let up = ys[i], free = false;
    for (let k = 0; k < 24; k++) {
      const j = hit(i, up);
      if (j === undefined) { free = true; break; }
      up = ys[j] - items[j].h - gap;
    }
    if (free && up - items[i].h >= top) ys[i] = up;
    else {
      let dn = ys[i];
      for (let k = 0; k < 24; k++) {
        const j = hit(i, dn);
        if (j === undefined) break;
        dn = ys[j] + items[i].h + gap;
      }
      ys[i] = Math.min(bottom, dn);
    }
    placed.push(i);
  }
  return ys;
}

// Реакторът: орбитите и местата. `region` е ВИДИМАТА част в пиксели (без рейла,
// горната лента, дока и отворения панел) — ядрото стои в средата ѝ. Връща
// координати в единиците на шейдъра (височина = 1, център на екрана = 0) и в
// пиксели (X, Y) за бутоните.
export function reactorLayout({ W, H, region, t = 0, zoom = 0, tilt = -0.13, n = 7 }) {
  const { x0, y0, x1, y1 } = region;
  const rw = Math.max(1, x1 - x0), rh = Math.max(1, y1 - y0);
  // Тясна област (телефон) → по-кръгли орбити: седем табели на 390px иначе се
  // трупат в плоска лента над ядрото.
  const ratio = rw < 520 ? Math.max(0.5, Math.min(0.85, (rh / rw) * 0.7)) : Math.max(0.34, Math.min(0.8, (rh / rw) * 0.42));
  const aMax = Math.min(rw * 0.44, (rh * 0.42) / ratio) / H;
  const cx = ((x0 + x1) / 2 - W / 2) / H;
  const cy = (H / 2 - (y0 + y1) / 2) / H;
  const cT = Math.cos(tilt), sT = Math.sin(tilt);
  const k = 1 + zoom * 1.6;
  const rings = [], nodes = [];
  for (let i = 0; i < n; i++) {
    const a = aMax * (0.38 + 0.62 * (i / (n - 1))), b = a * ratio;
    rings.push([a, b]);
    const th = 0.6 + i * 2.39996 + t * (0.07 / (1 + i * 0.35));
    const qx = a * k * Math.cos(th), qy = b * k * Math.sin(th);
    const px = cx + cT * qx - sT * qy, py = cy + sT * qx + cT * qy;
    nodes.push({ px, py, qy, front: qy < 0, X: px * H + W / 2, Y: H / 2 - py * H });
  }
  return { cx, cy, rings, nodes, tilt };
}

// Градът: седем квартала в шестоъгълник (първият хъб в средата). Всяка секция е
// кула; останалите клетки на квартала и покрайнините са нисък пълнеж. Улиците са
// на всеки 4 единици, сградите — в центровете на клетките. Детерминистичен.
// Сграда: [x, z, ширина, дълбочина, височина, квартал(-1), кула(-1), семе].
export function cityPlan(hubs, seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const snap = (v) => Math.round((v - 2) / 4) * 4 + 2;
  const centers = hubs.map((h, i) => (i === 0 ? [2, 2] : [snap(15.5 * Math.cos(((i - 1) * Math.PI) / 3 + 0.3)), snap(15.5 * Math.sin(((i - 1) * Math.PI) / 3 + 0.3))]));
  const taken = new Set();
  const key = (x, z) => `${Math.round(x)},${Math.round(z)}`;
  const buildings = [], towerOf = [], tallest = [];
  hubs.forEach((h, di) => {
    const [cx, cz] = centers[di];
    const cells = [];
    for (const ox of [-4, 0, 4]) for (const oz of [-4, 0, 4]) cells.push([cx + ox, cz + oz, Math.hypot(ox, oz) + (ox + oz) * 0.01]);
    cells.sort((a, b) => a[2] - b[2]);
    const free = cells.filter(([x, z]) => !taken.has(key(x, z)));
    towerOf[di] = [];
    free.forEach(([x, z], k) => {
      taken.add(key(x, z));
      const isSec = k < h.sections.length;
      const hh = isSec ? (k === 0 ? (di === 0 ? 24 : 15 + rnd() * 4) : 6 + rnd() * 7) : 1.2 + rnd() * 2;
      const idx = buildings.length;
      buildings.push([x + (rnd() - 0.5) * 0.4, z + (rnd() - 0.5) * 0.4, 2.2 + rnd() * 0.9, 2.2 + rnd() * 0.9, hh, di, isSec ? idx : -1, rnd()]);
      if (isSec) towerOf[di].push(idx);
      if (k === 0) tallest[di] = idx;
    });
  });
  for (let x = -46; x <= 46; x += 4) for (let z = -46; z <= 46; z += 4) {
    const bx = x + 2, bz = z + 2, r = Math.hypot(bx, bz);
    if (r > 48 || taken.has(key(bx, bz)) || rnd() > 0.62) continue;
    if (centers.some(([cx, cz]) => Math.max(Math.abs(bx - cx), Math.abs(bz - cz)) <= 6)) continue;
    taken.add(key(bx, bz));
    buildings.push([bx, bz, 1.6 + rnd() * 1.4, 1.6 + rnd() * 1.4, 0.6 + rnd() * (r < 30 ? 3.5 : 1.8), -1, -1, rnd()]);
  }
  return { centers, buildings, towerOf, tallest };
}
