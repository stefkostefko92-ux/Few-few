// Галактиката на паметта — математиката (чисти функции, без chrome.*). Всяка страница е
// точка: центроидът на нейните парчета (384d, нормализиран) → 3D чрез PCA (трите посоки с
// най-голяма разлика в смисъла), а k-means (косинус) я слага в съзвездие. Съзвездието
// получава име — най-отличителната дума в заглавията му спрямо другите (TF-IDF).
// Нищо от това не напуска устройството: смята се в service worker-а при отваряне.

// Детерминистичен ГПСЧ — една и съща памет дава една и съща галактика
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function centroidOf({ data, dim, count }) {
  const c = new Float32Array(dim);
  for (let row = 0; row < count; row++) {
    const off = row * dim;
    for (let i = 0; i < dim; i++) c[i] += data[off + i];
  }
  return normalize(c);
}

function normalize(v) {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// Първите k главни компоненти с power iteration + дефлация. X не се копира: центрирането
// е в самото умножение (X - mean). n × dim × итерации — за 4000 страници ~0.5 s.
export function pca(vectors, k = 3, iters = 40, seed = 7) {
  const n = vectors.length;
  const dim = vectors[0]?.length || 0;
  const mean = new Float32Array(dim);
  for (const v of vectors) for (let i = 0; i < dim; i++) mean[i] += v[i] / n;
  const rand = rng(seed);
  const comps = [];
  const proj = new Float32Array(n);
  for (let c = 0; c < k; c++) {
    let w = normalize(Float32Array.from({ length: dim }, () => rand() - 0.5));
    for (let it = 0; it < iters; it++) {
      // proj = (X - mean) · w ;  w' = (X - mean)ᵀ · proj
      for (let j = 0; j < n; j++) {
        let s = 0;
        const v = vectors[j];
        for (let i = 0; i < dim; i++) s += (v[i] - mean[i]) * w[i];
        proj[j] = s;
      }
      const next = new Float32Array(dim);
      for (let j = 0; j < n; j++) {
        const v = vectors[j];
        const p = proj[j];
        for (let i = 0; i < dim; i++) next[i] += (v[i] - mean[i]) * p;
      }
      // дефлация: махаме вече намерените посоки
      for (const prev of comps) {
        const d = dot(next, prev);
        for (let i = 0; i < dim; i++) next[i] -= d * prev[i];
      }
      w = normalize(next);
    }
    comps.push(w);
  }
  return vectors.map((v) =>
    comps.map((w) => {
      let s = 0;
      for (let i = 0; i < dim; i++) s += (v[i] - mean[i]) * w[i];
      return s;
    }),
  );
}

// k-means по косинус (векторите са нормализирани → центърът също се нормализира),
// k-means++ начало с детерминистичен ГПСЧ.
// Няколко старта с различни семена → най-плътното разделяне (сбор от сходството на всяка
// точка с центъра ѝ). Един старт понякога сяда в лош локален минимум: две начални точки в
// една тема и две теми в едно съзвездие.
export function kmeans(vectors, k, iters = 20, seed = 3, restarts = 6) {
  let best = null;
  for (let r = 0; r < restarts; r++) {
    const run = kmeansOnce(vectors, k, iters, seed + r * 7919);
    if (!best || run.score > best.score) best = run;
  }
  return best.assign;
}

function kmeansOnce(vectors, k, iters, seed) {
  const n = vectors.length;
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const centers = [Float32Array.from(vectors[Math.floor(rand() * n)])];
  while (centers.length < k) {
    const d = vectors.map((v) => Math.max(0, 1 - Math.max(...centers.map((c) => dot(v, c)))));
    const total = d.reduce((a, b) => a + b, 0) || 1;
    let r = rand() * total;
    let pick = 0;
    for (; pick < n - 1; pick++) {
      r -= d[pick];
      if (r <= 0) break;
    }
    centers.push(Float32Array.from(vectors[pick]));
  }
  const assign = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    let moved = 0;
    for (let j = 0; j < n; j++) {
      let best = 0;
      let bestSim = -Infinity;
      for (let c = 0; c < k; c++) {
        const s = dot(vectors[j], centers[c]);
        if (s > bestSim) {
          bestSim = s;
          best = c;
        }
      }
      if (assign[j] !== best) moved++;
      assign[j] = best;
    }
    for (let c = 0; c < k; c++) {
      const sum = new Float32Array(vectors[0].length);
      let m = 0;
      for (let j = 0; j < n; j++) {
        if (assign[j] !== c) continue;
        m++;
        for (let i = 0; i < sum.length; i++) sum[i] += vectors[j][i];
      }
      if (m) centers[c] = normalize(sum);
    }
    if (!moved && it) break;
  }
  let score = 0;
  for (let j = 0; j < n; j++) score += dot(vectors[j], centers[assign[j]]);
  return { assign: Array.from(assign), score };
}

// думи, които не носят тема (на най-честите езици на заглавията); останалото решава TF-IDF
const STOP = new Set(
  (
    'the and for with from that this your what how why when are was you our its into about ' +
    'your guide best review news blog home page complete full part new top über und der die das ' +
    'для как что это или при на за от по до със във как какво защо кога който която които ' +
    'наш нашата твоя пълно ръководство статия новини della delle degli come cosa sono pour avec ' +
    'les des une dans est explained basics beginners beginner tips tutorial introduction intro ' +
    'guide guides step steps ways things more most start started начинаещи съвети урок основи ' +
    'всичко какво защо нужно лесно'
  ).split(' '),
);

export function tokens(title) {
  return [
    ...new Set(
      String(title || '')
        .toLowerCase()
        .match(/\p{L}{4,}/gu) || [],
    ),
  ].filter((w) => !STOP.has(w));
}

// Име на всяко съзвездие: думата с най-висок TF-IDF (честота вътре × рядкост в другите).
// Съзвездие под 3 звезди остава без име (една дума от две заглавия е шум).
export function clusterLabels(titles, assign, k) {
  const tf = Array.from({ length: k }, () => new Map());
  const sizes = new Array(k).fill(0);
  titles.forEach((title, j) => {
    const c = assign[j];
    sizes[c]++;
    for (const w of tokens(title)) tf[c].set(w, (tf[c].get(w) || 0) + 1);
  });
  const df = new Map();
  for (const m of tf) for (const w of m.keys()) df.set(w, (df.get(w) || 0) + 1);
  return tf.map((m, c) => {
    if (sizes[c] < 3) return '';
    let best = '';
    let bestScore = 0;
    for (const [w, f] of m) {
      if (f < 2) continue;
      const score = (f / sizes[c]) * Math.log(1 + k / df.get(w));
      if (score > bestScore || (score === bestScore && w < best)) {
        bestScore = score;
        best = w;
      }
    }
    return best;
  });
}

// Цялата галактика: pages = [{ urlKey, title, time, kind, vec }] → точки в [-1, 1]³ + съзвездия.
// Точките се приближават 35% към центъра на съзвездието си — съзвездията личат, а
// глобалната подредба на PCA (близки теми — близо) остава.
export function buildGalaxy(pages) {
  const n = pages.length;
  if (n < 3) {
    return {
      points: pages.map((p, j) => ({
        ...meta(p),
        x: 0.3 * Math.cos(j * 2.4),
        y: 0.3 * Math.sin(j * 2.4),
        z: 0,
        c: 0,
      })),
      clusters: [],
    };
  }
  const vecs = pages.map((p) => p.vec);
  const coords = pca(vecs, 3);
  const k = Math.max(2, Math.min(9, Math.round(Math.sqrt(n / 2))));
  // повече старта при малка памет (там лошо начало личи най-много), по-малко при голяма
  const assign = kmeans(vecs, k, 20, 3, n > 1500 ? 2 : n > 500 ? 3 : 6);
  const labels = clusterLabels(
    pages.map((p) => p.title),
    assign,
    k,
  );
  const centers = Array.from({ length: k }, () => [0, 0, 0, 0]);
  coords.forEach((xyz, j) => {
    const c = centers[assign[j]];
    c[0] += xyz[0];
    c[1] += xyz[1];
    c[2] += xyz[2];
    c[3]++;
  });
  for (const c of centers) if (c[3]) for (let i = 0; i < 3; i++) c[i] /= c[3];
  const pulled = coords.map((xyz, j) => {
    const c = centers[assign[j]];
    return xyz.map((v, i) => v + (c[i] - v) * 0.35);
  });
  // мащаб към единичната сфера по 85-ия перцентил (един далечен спомен не свива всичко)
  const radii = pulled.map(([x, y, z]) => Math.hypot(x, y, z)).sort((a, b) => a - b);
  const scale = 1 / (radii[Math.floor(radii.length * 0.85)] || radii.at(-1) || 1);
  const points = pages.map((p, j) => {
    const [x, y, z] = pulled[j].map((v) => Math.max(-1.3, Math.min(1.3, v * scale)));
    return { ...meta(p), x, y, z, c: assign[j] };
  });
  const clusters = centers
    .map((c, i) => ({
      id: i,
      label: labels[i],
      size: c[3],
      x: c[0] * scale,
      y: c[1] * scale,
      z: c[2] * scale,
    }))
    .filter((c) => c.size);
  return { points, clusters };
}

function meta({ urlKey, title, time, kind }) {
  return {
    urlKey,
    title: title || urlKey,
    time: time || 0,
    kind: kind === 'bookmark' ? 'bookmark' : 'page',
  };
}
