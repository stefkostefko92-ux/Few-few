/**
 * Геометрия на фигурите Staunton: струговани профили (Chaikin омекотява
 * преходите — получават се фини заоблени ръбове, които хващат отблясъци),
 * зъбери на топа, корона на дамата, кръст на царя и изваяна конска глава.
 * Всички части на фигурата се сливат в една геометрия (един draw call), а UV
 * са пренаписани така, че жилката да върви по височината (като при струговане).
 */
import {
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Shape,
  SphereGeometry,
  Vector2,
  type BufferGeometry,
} from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type PieceType = "K" | "Q" | "R" | "B" | "N" | "P";

/** Височина на кечето под основата: дървото започва над него. */
export const FELT = 0.035;

/** Радиус на основата по вид — за кечето и контактната сянка. */
export const BASE_R: Record<PieceType, number> = {
  P: 0.33,
  R: 0.37,
  B: 0.35,
  N: 0.37,
  Q: 0.39,
  K: 0.39,
};

export type Prof = [number, number][];

/** Chaikin: изрязва ъглите (краищата остават) → омекотен, заоблен профил. */
function chaikin(pts: Vector2[], iter: number, closed = false): Vector2[] {
  let p = pts;
  for (let k = 0; k < iter; k++) {
    const out: Vector2[] = [];
    const n = closed ? p.length : p.length - 1;
    if (!closed) out.push(p[0]!);
    for (let i = 0; i < n; i++) {
      const a = p[i]!;
      const b = p[(i + 1) % p.length]!;
      out.push(a.clone().lerp(b, 0.25), a.clone().lerp(b, 0.75));
    }
    if (!closed) out.push(p[p.length - 1]!);
    p = out;
  }
  return p;
}

/** Профил → LatheGeometry (без индекс; UV се пренаписват по-късно). */
export function turn(prof: Prof, seg: number, smooth = 2): BufferGeometry {
  const pts = chaikin(
    prof.map(([r, y]) => new Vector2(Math.max(r, 0.0001), y + FELT)),
    smooth,
  );
  return new LatheGeometry(pts, seg).toNonIndexed();
}

/** Жилка по височината: цилиндрично върху страните, равнинно върху хоризонталните повърхности. */
export function woodUvLathe(g: BufferGeometry, du: number, dv: number): void {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.75) uv.setXY(i, pos.getX(i) * 0.6 + du, pos.getZ(i) * 0.6 + dv);
    else uv.setXY(i, pos.getY(i) * 0.6 + du, uv.getX(i) + dv);
  }
  uv.needsUpdate = true;
}

/** Кутийна проекция за малките части (топки, зъбери, глава, кръст). */
function woodUvBox(g: BufferGeometry, du: number, dv: number): void {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, pos.getX(i) * 0.6 + du, pos.getZ(i) * 0.6 + dv);
    else if (ax >= az) uv.setXY(i, pos.getY(i) * 0.6 + du, pos.getZ(i) * 0.6 + dv);
    else uv.setXY(i, pos.getY(i) * 0.6 + du, pos.getX(i) * 0.6 + dv);
  }
  uv.needsUpdate = true;
}

function ball(r: number, x: number, y: number, z: number, seg: number): BufferGeometry {
  const g = new SphereGeometry(r, seg, Math.max(8, seg >> 1)).toNonIndexed();
  g.translate(x, y + FELT, z);
  return g;
}

/* ── профили (r, y): общата основа е „юбка“ с канал, после стъблото ──────── */
const PROF: Record<Exclude<PieceType, "N">, Prof> = {
  P: [
    [0, 0],
    [0.33, 0],
    [0.34, 0.05],
    [0.31, 0.09],
    [0.25, 0.12],
    [0.19, 0.16],
    [0.15, 0.23],
    [0.125, 0.32],
    [0.12, 0.38],
    [0.2, 0.4],
    [0.21, 0.43],
    [0.13, 0.455],
    [0.1, 0.47],
    [0.14, 0.5],
    [0.15, 0.55],
    [0.12, 0.6],
    [0.07, 0.63],
    [0, 0.64],
  ],
  R: [
    [0, 0],
    [0.37, 0],
    [0.38, 0.05],
    [0.35, 0.1],
    [0.28, 0.14],
    [0.22, 0.2],
    [0.19, 0.3],
    [0.18, 0.5],
    [0.2, 0.55],
    [0.27, 0.59],
    [0.3, 0.62],
    [0.3, 0.72],
    [0, 0.72],
  ],
  B: [
    [0, 0],
    [0.35, 0],
    [0.36, 0.05],
    [0.33, 0.1],
    [0.26, 0.14],
    [0.2, 0.2],
    [0.16, 0.32],
    [0.14, 0.5],
    [0.21, 0.53],
    [0.23, 0.56],
    [0.14, 0.59],
    [0.13, 0.62],
    [0.18, 0.67],
    [0.2, 0.74],
    [0.17, 0.82],
    [0.11, 0.89],
    [0.06, 0.93],
    [0.07, 0.96],
    [0.05, 1.0],
    [0, 1.02],
  ],
  Q: [
    [0, 0],
    [0.39, 0],
    [0.4, 0.05],
    [0.37, 0.1],
    [0.29, 0.15],
    [0.22, 0.22],
    [0.17, 0.4],
    [0.14, 0.7],
    [0.21, 0.74],
    [0.24, 0.77],
    [0.15, 0.8],
    [0.17, 0.84],
    [0.24, 0.92],
    [0.28, 0.99],
    [0.27, 1.02],
    [0.2, 1.02],
    [0.11, 1.0],
    [0.1, 1.04],
    [0.1, 1.08],
    [0.05, 1.12],
    [0, 1.12],
  ],
  K: [
    [0, 0],
    [0.39, 0],
    [0.4, 0.05],
    [0.37, 0.1],
    [0.29, 0.15],
    [0.22, 0.22],
    [0.17, 0.4],
    [0.14, 0.72],
    [0.21, 0.76],
    [0.24, 0.79],
    [0.15, 0.82],
    [0.17, 0.86],
    [0.24, 0.94],
    [0.28, 0.99],
    [0.27, 1.02],
    [0.18, 1.03],
    [0.1, 1.02],
    [0.1, 1.05],
    [0.07, 1.07],
    [0, 1.08],
  ],
};

/** Основата на коня: същата „юбка“, но с плоска горна повърхност под главата. */
const KNIGHT_BASE: Prof = [
  [0, 0],
  [0.37, 0],
  [0.38, 0.05],
  [0.35, 0.1],
  [0.28, 0.14],
  [0.24, 0.2],
  [0.22, 0.3],
  [0.25, 0.34],
  [0.22, 0.38],
  [0, 0.38],
];

/** Силует на конската глава (в профил, поглед към +x), CCW. */
const HORSE: [number, number][] = [
  [-0.2, 0], [-0.25, 0.12], [-0.25, 0.26], [-0.21, 0.4], [-0.18, 0.52], [-0.15, 0.62], [-0.13, 0.7],
  [-0.12, 0.8], [-0.09, 0.9], [-0.05, 0.82], [-0.01, 0.76], [0.07, 0.72], [0.14, 0.66], [0.21, 0.58],
  [0.29, 0.49], [0.36, 0.42], [0.43, 0.37], [0.48, 0.32], [0.49, 0.25], [0.45, 0.2], [0.38, 0.19],
  [0.3, 0.21], [0.25, 0.23], [0.19, 0.29], [0.13, 0.3], [0.13, 0.22], [0.18, 0.12], [0.24, 0.03], [0.22, 0],
];

function knightHead(hi: boolean): BufferGeometry {
  const pts = chaikin(
    HORSE.map(([x, y]) => new Vector2(x, y)),
    1,
    true,
  );
  const s = new Shape(pts);
  const g = new ExtrudeGeometry(s, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelOffset: -0.03,
    bevelSegments: hi ? 5 : 2,
    curveSegments: 1,
  });
  g.translate(0, 0, -0.075);
  const c = toCreasedNormals(g, 0.9);
  g.dispose();
  c.translate(0.0, 0.3 + FELT, 0);
  return c;
}

function cross(hi: boolean): BufferGeometry {
  const s = new Shape();
  const pts: [number, number][] = [
    [-0.045, 0],
    [0.045, 0],
    [0.045, 0.19],
    [0.13, 0.19],
    [0.13, 0.28],
    [0.045, 0.28],
    [0.045, 0.35],
    [-0.045, 0.35],
    [-0.045, 0.28],
    [-0.13, 0.28],
    [-0.13, 0.19],
    [-0.045, 0.19],
  ];
  s.moveTo(pts[0]![0], pts[0]![1]);
  for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  s.closePath();
  const g = new ExtrudeGeometry(s, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: hi ? 3 : 1,
  });
  g.translate(0, 0, -0.025);
  const c = toCreasedNormals(g, 0.9);
  g.dispose();
  c.translate(0, 1.07 + FELT, 0);
  return c;
}

export interface PieceGeo {
  wood: BufferGeometry;
  felt: BufferGeometry;
  /** Очи на коня (две мъниста), иначе null — центрове в локални координати. */
  eyes: [number, number, number][] | null;
}

/** Една фигура (вид + вариант на жилката). */
export function buildPieceGeo(type: PieceType, variant: number, hi: boolean): PieceGeo {
  const seg = hi ? 44 : 24;
  const du = ((variant * 0.37) % 1) + 0.11;
  const dv = ((variant * 0.61) % 1) + 0.23;
  const parts: BufferGeometry[] = [];
  const small: BufferGeometry[] = [];
  let eyes: PieceGeo["eyes"] = null;

  if (type === "N") {
    parts.push(turn(KNIGHT_BASE, seg));
    small.push(knightHead(hi));
    eyes = [
      [0.15, 0.89 + FELT, 0.135],
      [0.15, 0.89 + FELT, -0.135],
    ];
  } else {
    parts.push(turn(PROF[type], seg));
    if (type === "R") {
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 8;
        const m = new CylinderGeometry(
          0.3,
          0.3,
          0.13,
          hi ? 12 : 8,
          1,
          false,
          a,
          0.28 * Math.PI,
        ).toNonIndexed();
        m.translate(0, 0.72 + 0.065 + FELT, 0);
        small.push(m);
      }
    } else if (type === "Q") {
      const n = hi ? 9 : 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        small.push(ball(0.04, Math.cos(a) * 0.255, 1.025, Math.sin(a) * 0.255, hi ? 14 : 8));
      }
    } else if (type === "K") {
      small.push(cross(hi));
    }
  }

  for (const g of parts) woodUvLathe(g, du, dv);
  for (const g of small) woodUvBox(g, du, dv);
  const all = [...parts, ...small];
  const wood = mergeGeometries(all)!;
  for (const g of all) g.dispose();

  const r = BASE_R[type] - 0.012;
  const felt = new CylinderGeometry(r, r + 0.004, FELT + 0.012, hi ? 36 : 20);
  felt.translate(0, (FELT + 0.012) / 2, 0);
  const feltNi = felt.toNonIndexed();
  felt.dispose();
  return { wood, felt: feltNi, eyes };
}
