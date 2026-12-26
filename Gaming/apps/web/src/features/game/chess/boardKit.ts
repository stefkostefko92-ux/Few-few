/**
 * Общ комплект за двете дъски 8×8 (шах и дама): перспективна камера като
 * погледа на седнал играч, светлинен ред „продуктова снимка“ (IBL е основният
 * пълнеж, само мека топла ключова + отскок), инкрустирана дъска (клен/абанос
 * полета, ореховa рамка с фаска, месингова линия, гравирани координати) и
 * избор на клетка с лъч към фигурите и към равнината на дъската.
 *
 * Тежките добавки (clearcoat, по-плътна геометрия) са зад `hi` — телефоните
 * (tier "low") не плащат допълнителна цена на кадър.
 */
import {
  CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  MeshPhysicalMaterial,
  Mesh,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Object3D,
  type Plane,
  type Raycaster,
  type Scene,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { grainUv, upgradeMaterial } from "../gl/baked.js";
import { clientToNdc, worldToClient } from "../board/projection.js";
import { contactShadow, woodNormal, woodTexture } from "../gl/helpers.js";

export const SQ = 1;
export const HALF = 4 * SQ;
export const RAIL = 0.7;
/** Височина на игралната повърхност (върху нея стъпват фигурите). */
export const SURF = 0.16;

/* ── камера ──────────────────────────────────────────────────────────────── */

export interface CameraOpts {
  fov: number;
  /** Ъгъл на погледа над хоризонта (градуси). */
  elev: number;
  aspect: number;
  /** Дял от кадъра, който да заема обемът на дъската (0..1). */
  fill: number;
  /** Височина на най-високите фигури (за да не се режат в далечния ред). */
  headroom: number;
}

/**
 * Перспективна камера, която вмества дъската и фигурите в кадъра при дадения
 * наклон: разстоянието се намира с двоично търсене, а центрирането — с
 * `setViewOffset` (чиста транслация на образа; raycast и `worldToClient`
 * ползват същата проекционна матрица).
 */
export function makeCamera(zside: number, o: CameraOpts): PerspectiveCamera {
  const cam = new PerspectiveCamera(o.fov, o.aspect, 0.5, 120);
  const e = (o.elev * Math.PI) / 180;
  const dir = new Vector3(0, Math.sin(e), Math.cos(e) * zside);
  const target = new Vector3(0, 0.1, 0);
  const R = HALF + RAIL;
  const pts: Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1])
      for (const y of [-0.42, 0.22]) pts.push(new Vector3(sx * R, y, sz * R));
    pts.push(new Vector3(sx * 3.9, o.headroom, -zside * 3.5));
  }
  const v = new Vector3();
  const measure = (dist: number) => {
    cam.clearViewOffset();
    cam.position.copy(target).addScaledVector(dir, dist);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of pts) {
      v.copy(p).project(cam);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    return { minX, maxX, minY, maxY };
  };
  let lo = 6;
  let hi = 90;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const m = measure(mid);
    const half = Math.max((m.maxX - m.minX) / 2, (m.maxY - m.minY) / 2);
    if (half > o.fill) lo = mid;
    else hi = mid;
  }
  const m = measure(hi);
  const H = 1000;
  const Wd = H * o.aspect;
  cam.setViewOffset(
    Wd,
    H,
    (((m.minX + m.maxX) / 2) * Wd) / 2,
    (-((m.minY + m.maxY) / 2) * H) / 2,
    Wd,
    H,
  );
  return cam;
}

/* ── светлини ────────────────────────────────────────────────────────────── */

/**
 * IBL (scene.environment) е основният пълнеж, затова няма ambient/hemisphere.
 * Остават мека топла ключова светлина (стегната сенчеста камера около дъската)
 * и слаб топъл отскок отзад-отдясно, който очертава ръбовете на фигурите.
 */
export function addLights(scene: Scene, zside: number, hi: boolean): DirectionalLight {
  const key = new DirectionalLight(0xffe0b4, 2.4);
  key.position.set(-6.5, 10.5, 5.5 * zside);
  key.castShadow = true;
  key.shadow.mapSize.set(hi ? 2048 : 1024, hi ? 2048 : 1024);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.028;
  key.shadow.radius = hi ? 4.5 : 2.5;
  const sc = key.shadow.camera;
  sc.left = -6.2;
  sc.right = 6.2;
  sc.top = 6.2;
  sc.bottom = -6.2;
  sc.near = 5;
  sc.far = 24;
  scene.add(key);
  const bounce = new DirectionalLight(0xffb070, 0.42);
  bounce.position.set(7, 2.6, -5 * zside);
  scene.add(bounce);
  return key;
}

/* ── избор на клетка ─────────────────────────────────────────────────────── */

/**
 * Клетка (0..7, 0..7) под лъча. Първо фигурите — висока фигура, видяна под
 * ъгъл, иначе би се „плъзнала“ към съседното поле по равнината; удар по
 * ниското (основа/подложка) пак се решава от равнината, така че центърът на
 * полето (тестовата кука) си остава това поле.
 */
export function pickGrid(
  ray: Raycaster,
  plane: Plane,
  layer: Object3D,
  minY: number,
): { ix: number; iz: number } | null {
  const hits = ray.intersectObjects(layer.children, true);
  for (const h of hits) {
    let o: Object3D | null = h.object;
    while (o && !o.userData.grid) o = o.parent;
    if (o && h.point.y > minY) return o.userData.grid as { ix: number; iz: number };
    break;
  }
  const at = new Vector3();
  if (!ray.ray.intersectPlane(plane, at)) return null;
  const ix = Math.round(at.x + 3.5);
  const iz = Math.round(at.z + 3.5);
  if (ix < 0 || ix > 7 || iz < 0 || iz > 7) return null;
  return { ix, iz };
}

/**
 * Точка за клик (тестовата кука), която сцената наистина ще разпознае като
 * клетката (ix, iz). Висока фигура пред нея може да закрива центъра на полето,
 * затова освен центъра на равнината се пробват точки по оста на фигурата.
 * Първият кандидат е центърът на полето — празните и незакритите клетки не се менят.
 */
export function clickPoint(
  ray: Raycaster,
  camera: Camera,
  plane: Plane,
  layer: Object3D,
  minY: number,
  rect: DOMRect,
  ix: number,
  iz: number,
): { x: number; y: number } | null {
  const x = ix - 3.5;
  const z = iz - 3.5;
  const first = worldToClient(new Vector3(x, -plane.constant, z), camera, rect);
  const offs: [number, number][] = [[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]];
  for (const dy of [-plane.constant, 0.3, 0.5, 0.7, 0.9, 1.1]) {
    for (const [dx, dz] of offs) {
      const p = worldToClient(new Vector3(x + dx, dy, z + dz), camera, rect);
      if (!p) continue;
      ray.setFromCamera(clientToNdc(p.x, p.y, rect), camera);
      const c = pickGrid(ray, plane, layer, minY);
      if (c && c.ix === ix && c.iz === iz) return p;
    }
  }
  return first;
}

/* ── дъската ─────────────────────────────────────────────────────────────── */

export interface BoardOpts {
  zside: number;
  hi: boolean;
  /** Гравирани координати a–h / 1–8 (шахът; дамата е с номера на клетки). */
  labels: boolean;
  invalidate: () => void;
}

export interface BoardHandle {
  setTheme(theme: { a: string; b: string } | null): void;
}

function roundedRect(half: number, r: number): Shape {
  const s = new Shape();
  s.moveTo(-half + r, -half);
  s.lineTo(half - r, -half);
  s.quadraticCurveTo(half, -half, half, -half + r);
  s.lineTo(half, half - r);
  s.quadraticCurveTo(half, half, half - r, half);
  s.lineTo(-half + r, half);
  s.quadraticCurveTo(-half, half, -half, half - r);
  s.lineTo(-half, -half + r);
  s.quadraticCurveTo(-half, -half, -half + r, -half);
  return s;
}

function squareHole(half: number): Path {
  const p = new Path();
  p.moveTo(-half, -half);
  p.lineTo(-half, half);
  p.lineTo(half, half);
  p.lineTo(half, -half);
  p.closePath();
  return p;
}

/** Плоска (хоризонтална) пръстеновидна плоча с долна повърхност на y0. */
function flatRing(
  innerHalf: number,
  outerHalf: number,
  y0: number,
  depth: number,
): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(-outerHalf, -outerHalf);
  s.lineTo(outerHalf, -outerHalf);
  s.lineTo(outerHalf, outerHalf);
  s.lineTo(-outerHalf, outerHalf);
  s.closePath();
  s.holes.push(squareHole(innerHalf));
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}

/** Атлас от гравираните знаци: ред 0 — a..h, ред 1 — 1..8 (бяло върху черно → alphaMap). */
function labelAtlas(): CanvasTexture {
  const C = 128;
  const c = document.createElement("canvas");
  c.width = C * 8;
  c.height = C * 2;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${C * 0.74}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 8; i++) {
    ctx.fillText(String.fromCharCode(97 + i), C * i + C / 2, C / 2 + 4);
    ctx.fillText(String(i + 1), C * i + C / 2, C * 1.5 + 4);
  }
  const t = new CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

function buildLabels(zside: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const S = 0.4;
  const mid = HALF + RAIL * 0.5 + 0.02;
  const add = (cell: number, row: number, x: number, z: number) => {
    const g = new PlaneGeometry(S, S);
    const uv = g.getAttribute("uv");
    // ред 0 на атласа е най-горе на платното (v 0.5..1), ред 1 — отдолу (v 0..0.5)
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, (cell + uv.getX(i)) / 8, (1 - row) * 0.5 + uv.getY(i) * 0.5);
    g.rotateX(-Math.PI / 2);
    if (zside < 0) g.rotateY(Math.PI); // знакът чете от мястото на играча
    g.translate(x, 0.2235, z);
    parts.push(g);
  };
  for (let i = 0; i < 8; i++) {
    add(i, 0, i - 3.5, zside * mid); // файлове по близкия борд
    add(i, 1, -zside * mid, 3.5 - i); // редове по левия борд
  }
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

export function buildBoard(scene: Scene, o: BoardOpts): BoardHandle {
  const { hi } = o;
  const cc = (v: number) => (hi ? v : 0);

  /* рамка: орех със заоблени ръбове (фаска), върху подложка с отстъп */
  const b = 0.05;
  const frameShape = roundedRect(HALF + RAIL - b, 0.14);
  frameShape.holes.push(squareHole(HALF + 0.12 + b));
  const frameGeo = new ExtrudeGeometry(frameShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: hi ? 4 : 2,
    curveSegments: hi ? 8 : 4,
  });
  frameGeo.rotateX(-Math.PI / 2);
  frameGeo.translate(0, b, 0); // дъно на y=0, горна повърхност на 0.22

  const frameMat = new MeshPhysicalMaterial({
    map: woodTexture(),
    normalMap: woodNormal(),
    normalScale: new Vector2(0.6, 0.6),
    roughness: 0.55,
    clearcoat: cc(0.35),
    clearcoatRoughness: 0.35,
  });
  frameMat.map!.repeat.set(0.5, 0.5);
  frameMat.normalMap!.repeat.set(0.5, 0.5);
  upgradeMaterial(frameMat, "walnut", {
    repeat: [0.5, 0.5],
    albedo: true,
    color: 0xffffff,
    roughness: 0.85,
    normalScale: 0.9,
    onReady: o.invalidate,
  });
  const frame = new Mesh(frameGeo, frameMat);
  frame.castShadow = true;
  frame.receiveShadow = true;
  scene.add(frame);

  const plinthShape = roundedRect(HALF + RAIL - 0.09, 0.1);
  const plinthGeo = new ExtrudeGeometry(plinthShape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  plinthGeo.rotateX(-Math.PI / 2);
  plinthGeo.translate(0, -0.4 + 0.04, 0);
  const plinth = new Mesh(plinthGeo, frameMat);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  scene.add(plinth);
  // мека сянка на масата под цялата дъска — да не „плава“
  const ground = contactShadow(7.4, 0.55);
  ground.position.y = -0.405;
  scene.add(ground);

  /* полета: клен и абанос, всяко от собствено парче дърво (grainUv), по 1 слят геометрия */
  const lightMat = new MeshPhysicalMaterial({
    color: new Color("#d8bf8c"),
    roughness: 0.5,
    clearcoat: cc(0.55),
    clearcoatRoughness: 0.28,
  });
  const darkMat = new MeshPhysicalMaterial({
    color: new Color("#241b15"),
    roughness: 0.5,
    clearcoat: cc(0.65),
    clearcoatRoughness: 0.22,
  });
  const baked: { light: MeshPhysicalMaterial["map"]; dark: MeshPhysicalMaterial["map"] } = {
    light: null,
    dark: null,
  };
  let theme: { a: string; b: string } | null = null;
  const apply = () => {
    const set = (
      m: MeshPhysicalMaterial,
      map: MeshPhysicalMaterial["map"],
      plain: string,
      themed: string | undefined,
    ) => {
      const want = themed ? null : map;
      if (m.map !== want) {
        m.map = want;
        m.needsUpdate = true;
      }
      m.color.set(themed ?? (map ? 0xffffff : plain));
    };
    set(lightMat, baked.light, "#d8bf8c", theme?.a);
    set(darkMat, baked.dark, "#241b15", theme?.b);
  };
  upgradeMaterial(lightMat, "maple", {
    repeat: [1, 1],
    albedo: true,
    color: 0xffffff,
    roughness: 0.9,
    normalScale: 0.5,
    ao: 0.35,
    onReady: () => {
      baked.light = lightMat.map;
      apply();
      o.invalidate();
    },
  });
  upgradeMaterial(darkMat, "ebony", {
    repeat: [1, 1],
    albedo: true,
    color: 0xffffff,
    roughness: 0.95,
    normalScale: 0.5,
    ao: 0.35,
    onReady: () => {
      baked.dark = darkMat.map;
      apply();
      o.invalidate();
    },
  });

  const tile = new PlaneGeometry(SQ, SQ);
  tile.rotateX(-Math.PI / 2);
  const lights: BufferGeometry[] = [];
  const darks: BufferGeometry[] = [];
  for (let ix = 0; ix < 8; ix++) {
    for (let iz = 0; iz < 8; iz++) {
      const g = grainUv(tile, ix * 8 + iz + 1);
      g.translate(ix - 3.5, SURF, iz - 3.5);
      ((ix + iz) % 2 === 1 ? darks : lights).push(g);
    }
  }
  tile.dispose();
  for (const [geos, mat] of [
    [lights, lightMat],
    [darks, darkMat],
  ] as const) {
    const m = new Mesh(mergeGeometries(geos as BufferGeometry[])!, mat);
    for (const g of geos) g.dispose();
    m.receiveShadow = true;
    scene.add(m);
  }

  /* инкрустация около полетата: абаносова лента + тънка месингова линия */
  const bandGeo = flatRing(HALF, HALF + 0.12, SURF - 0.12, 0.12);
  const band = new Mesh(bandGeo, darkMat);
  band.receiveShadow = true;
  scene.add(band);
  const brassMat = new MeshPhysicalMaterial({
    color: new Color("#c9a258"),
    roughness: 0.4,
    metalness: 1,
  });
  upgradeMaterial(brassMat, "brass", {
    repeat: [1, 1],
    metalness: true,
    roughness: 0.45,
    normalScale: 0.4,
    color: "#c9a258",
    onReady: o.invalidate,
  });
  const line = new Mesh(flatRing(HALF + 0.04, HALF + 0.08, SURF - 0.12, 0.124), brassMat);
  line.receiveShadow = true;
  scene.add(line);

  if (o.labels) {
    const labelMat = new MeshPhysicalMaterial({
      color: new Color("#e0bf72"),
      roughness: 0.38,
      metalness: 0.9,
      alphaMap: labelAtlas(),
      alphaTest: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const labels = new Mesh(buildLabels(o.zside), labelMat);
    labels.receiveShadow = true;
    scene.add(labels);
  }

  return {
    setTheme(t) {
      theme = t;
      apply();
    },
  };
}
