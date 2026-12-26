/**
 * Геометрия на масата: дървена рамка с фаска и отвори за джобовете, бордове
 * (cushion) с профил с „нос“ и скосени краища, спецификация на джобовете.
 * Всички координати са в равнината на масата: x по дължината, z по ширината,
 * сукното е центрирано в началото, а горната му повърхност е на y = 0.
 */
import {
  BufferGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  Shape,
  Vector2,
  Vector3,
} from "three";

/** Колко навътре от ръба на сукното свършва дървената капачка на борда. */
export const CAP_M = 0.03;
/** Височина на горната повърхност на дървената рамка. */
export const CAP_TOP = 0.066;
const BEVEL = 0.005;

export interface PocketSpec {
  /** Център (равнина на масата). */
  cx: number;
  cz: number;
  /** Радиус на отвора в дървото. */
  rp: number;
  /** Посока „навън“ от масата, рад (x = cos, z = sin). */
  psi: number;
  /** Половината ъгъл на дъгата на отвора извън правоъгълника на борда. */
  delta: number;
  corner: boolean;
}

/** Шестте джоба в реда на обхода на контура: ЛГ, горен среден, ДГ, ДД, долен среден, ЛД. */
export function pocketSpecs(W: number, H: number, rpCorner: number, rpMid: number): PocketSpec[] {
  const mk = (cx: number, cz: number, rp: number, corner: boolean): PocketSpec => {
    const s = Math.sqrt(rp * rp - CAP_M * CAP_M);
    const k = Math.atan(CAP_M / s);
    return {
      cx,
      cz,
      rp,
      psi: Math.atan2(cz === 0 ? 0 : Math.sign(cz), cx === 0 ? 0 : Math.sign(cx)),
      delta: corner ? (3 * Math.PI) / 4 - k : Math.PI / 2 - k,
      corner,
    };
  };
  return [
    mk(-W / 2, -H / 2, rpCorner, true),
    mk(0, -H / 2, rpMid, false),
    mk(W / 2, -H / 2, rpCorner, true),
    mk(W / 2, H / 2, rpCorner, true),
    mk(0, H / 2, rpMid, false),
    mk(-W / 2, H / 2, rpCorner, true),
  ];
}

/** Точки на дъгата на отвора (в посока на нарастващ ъгъл). */
function arcPoints(p: PocketSpec, n: number, grow = 0): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = p.psi - p.delta + (2 * p.delta * i) / n;
    pts.push([p.cx + (p.rp + grow) * Math.cos(a), p.cz + (p.rp + grow) * Math.sin(a)]);
  }
  return pts;
}

/**
 * Дървената рамка: заоблен правоъгълник с един отвор — обединението на
 * правоъгълния отвор над бордовете и шестте джоба. Горната страна е на CAP_TOP,
 * отдолу има „фуста“ с дълбочина `depth`.
 */
export function frameGeometry(
  W: number,
  H: number,
  margin: number,
  pockets: PocketSpec[],
  depth: number,
): ExtrudeGeometry {
  const ox = W / 2 + margin - BEVEL;
  const oz = H / 2 + margin - BEVEL;
  const rr = 0.035;
  const outer = new Shape();
  outer.moveTo(-ox + rr, -oz);
  outer.lineTo(ox - rr, -oz);
  outer.quadraticCurveTo(ox, -oz, ox, -oz + rr);
  outer.lineTo(ox, oz - rr);
  outer.quadraticCurveTo(ox, oz, ox - rr, oz);
  outer.lineTo(-ox + rr, oz);
  outer.quadraticCurveTo(-ox, oz, -ox, oz - rr);
  outer.lineTo(-ox, -oz + rr);
  outer.quadraticCurveTo(-ox, -oz, -ox + rr, -oz);

  const ring: [number, number][] = [];
  for (const p of pockets) ring.push(...arcPoints(p, 22));
  const hole = new Path();
  hole.setFromPoints(ring.map(([x, z]) => new Vector2(x, z)));
  outer.holes.push(hole);

  const geo = new ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.rotateX(Math.PI / 2); // форма (x, y) → (x, z); екструзията върви надолу
  geo.translate(0, CAP_TOP - BEVEL, 0);
  return geo;
}

/** Профил на борда (u навън от ръба на сукното, y нагоре): нос, скосен гръб. */
const PROFILE: [number, number][] = [
  [0.004, 0],
  [-0.001, 0.022],
  [-0.001, 0.034],
  [0.002, 0.039],
  [0.034, 0.05],
  [0.034, 0],
];

/**
 * Борд с дължина `len` по носа: профил с нос (топката опира в горната му част),
 * краищата са скосени на 45° към джобовете. Поставя се с завъртане `theta` около Y
 * (0: навън е +Z) и положение (x, z) на носа. UV следват равнината на масата, за да
 * продължи тъканта на сукното без шев.
 */
export function cushionGeometry(len: number, theta: number, x: number, z: number): BufferGeometry {
  const L = (u: number): Vector3 => new Vector3(-len / 2 + u, 0, 0);
  const R = (u: number): Vector3 => new Vector3(len / 2 - u, 0, 0);
  const left = PROFILE.map(([u, y]) => L(u).add(new Vector3(0, y, u)));
  const right = PROFILE.map(([u, y]) => R(u).add(new Vector3(0, y, u)));
  const tris: [Vector3, Vector3, Vector3][] = [];
  const n = PROFILE.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tris.push([left[i]!, right[i]!, right[j]!], [left[i]!, right[j]!, left[j]!]);
  }
  for (let i = 1; i < n - 1; i++) {
    tris.push([left[0]!, left[i]!, left[i + 1]!], [right[0]!, right[i]!, right[i + 1]!]);
  }
  const centre = new Vector3();
  for (const v of [...left, ...right]) centre.add(v);
  centre.multiplyScalar(1 / (2 * n));
  const pos: number[] = [];
  const e1 = new Vector3();
  const e2 = new Vector3();
  const nrm = new Vector3();
  for (const [a, b, c] of tris) {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    nrm.crossVectors(e1, e2);
    const out = nrm.dot(a.clone().sub(centre)) >= 0;
    for (const v of out ? [a, b, c] : [a, c, b]) pos.push(v.x, v.y, v.z);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.rotateY(theta);
  geo.translate(x, 0, z);
  geo.computeVertexNormals(); // непроиндексирана геометрия → плоски стени
  const p = geo.getAttribute("position");
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) uv.push(p.getX(i) * 5, p.getZ(i) * 5);
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return geo;
}
