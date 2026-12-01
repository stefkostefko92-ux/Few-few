// Галактиката на паметта — математиката (без браузър). node test/galaxy-unit.mjs
import {
  pca,
  kmeans,
  clusterLabels,
  buildGalaxy,
  centroidOf,
  rng,
  tokens,
} from '../src/lib/galaxy-math.js';
import { makeChecker } from './lib.mjs';

const { check, finish } = makeChecker();
const DIM = 48;
const rand = rng(42);
const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return Float32Array.from(v, (x) => x / n);
};
// три „теми“: случайни посоки + шум около тях
const topics = [0, 1, 2].map(() => unit(Array.from({ length: DIM }, () => rand() - 0.5)));
const TITLES = [
  [
    'Натриеви батерии: бъдещето',
    'Батерии без кобалт',
    'Как работят батерии',
    'Батерии за соларни системи',
    'Литиеви срещу натриеви батерии',
  ],
  [
    'Рецепта за леща',
    'Рецепта за бавно свинско',
    'Рецепта за хляб с квас',
    'Лесна рецепта за къри',
    'Рецепта за баница',
  ],
  [
    'Маршрут до Рила',
    'Маршрут Пирин: Вихрен',
    'Маршрут в Доломитите',
    'Маршрут Седемте езера',
    'Зимен маршрут Мусала',
  ],
];
const pages = [];
TITLES.forEach((list, t) =>
  list.forEach((title, j) =>
    pages.push({
      urlKey: `https://t${t}.example/${j}`,
      title,
      time: j,
      kind: 'page',
      vec: unit(Array.from(topics[t], (x) => x + (rand() - 0.5) * 0.35)),
    }),
  ),
);

const assign = kmeans(
  pages.map((p) => p.vec),
  3,
);
const groups = [0, 1, 2].map((t) => new Set(assign.slice(t * 5, t * 5 + 5)));
check(
  'k-means: всяка тема е изцяло в едно съзвездие',
  groups.every((g) => g.size === 1),
);
check(
  'k-means: трите теми са в три различни съзвездия',
  new Set(groups.map((g) => [...g][0])).size === 3,
);

const labels = clusterLabels(
  pages.map((p) => p.title),
  assign,
  3,
);
const labelOf = (t) => labels[assign[t * 5]];
check(
  'имена: „батерии“, „рецепта“, „маршрут“',
  labelOf(0) === 'батерии' && labelOf(1) === 'рецепта' && labelOf(2) === 'маршрут',
);

const coords = pca(
  pages.map((p) => p.vec),
  3,
);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const within = dist(coords[0], coords[1]);
const across = dist(coords[0], coords[5]);
check('PCA: страници от една тема са по-близо от страници от различни теми', within < across);

const g1 = buildGalaxy(pages);
const g2 = buildGalaxy(pages);
check(
  'детерминизъм: една и съща памет → една и съща галактика',
  JSON.stringify(g1) === JSON.stringify(g2),
);
check(
  'точките са в границите (±1.3) и носят метаданните',
  g1.points.every(
    (p) =>
      Math.abs(p.x) <= 1.3 && Math.abs(p.y) <= 1.3 && Math.abs(p.z) <= 1.3 && p.title && p.urlKey,
  ),
);
check(
  'съзвездията имат имена и размери',
  g1.clusters.length >= 2 && g1.clusters.every((c) => c.size > 0),
);
check('малка памет (2 страници) не гърми', buildGalaxy(pages.slice(0, 2)).points.length === 2);

const c = centroidOf({ data: Float32Array.from([1, 0, 0, 1]), dim: 2, count: 2 });
check(
  'центроид: средно + нормализиран',
  Math.abs(c[0] - Math.SQRT1_2) < 1e-6 && Math.abs(c[1] - Math.SQRT1_2) < 1e-6,
);
check(
  'думи: под 4 букви и празни думи отпадат',
  tokens('How to bake the best bread').join() === 'bake,bread',
);

finish();
