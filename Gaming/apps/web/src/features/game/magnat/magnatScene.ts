/**
 * МАГНАТ 3D board (three.js) — "Stylized Bulgaria", fixed isometric camera.
 *
 * Builds the 40-tile ring with group-coloured property bands and readable
 * Cyrillic city labels, player tokens that glide tile-to-tile, houses/hotels on
 * developed properties, a central plaque in the Bulgarian tricolour, and 3D
 * dice. Soft shadows + ACES tone mapping + a room environment give it depth.
 * The React view (MagnatView) owns the DOM HUD; this owns the pixels. Renders
 * on demand (rAF only while tokens move) so a static board costs no idle GPU.
 */
import { upgradeMaterial } from "../gl/baked.js";
import { woodTexture } from "../gl/helpers.js";
import { BuildingKit } from "./buildings.js";
import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  RepeatWrapping,
  Scene,
  SpotLight,
  type Texture,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOARD, BOARD_SIZE, type MagnatState } from "@aso/shared";
import { RenderCore } from "../gl/render.js";
import { defaultGfxParams, type QualityTier } from "../gl/gfxRegistry.js";
import { blobTexture, dieFaces, heightCanvas, heightToNormal, labelTexture, medallionMaps } from "./boardArt.js";
import { magnatGfx } from "./gfx.js";
import { advanceWalk, frameDt } from "./anim.js";

/** Recursively free a subtree's GPU resources (geometries, materials, textures). */
function disposeObject(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as { geometry?: { dispose?: () => void }; material?: unknown };
    mesh.geometry?.dispose?.();
    const mat = mesh.material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats as MeshStandardMaterial[]) {
      for (const v of Object.values(m)) {
        if (v && (v as Texture).isTexture) (v as Texture).dispose();
      }
      (m as { __disposed?: boolean }).__disposed = true; // късни изпечени карти (baked.ts) не го пипат
      m.dispose();
    }
  });
}

/** Free only a subtree's geometries (used when its materials are shared/reused). */
function disposeGeoms(root: Object3D): void {
  root.traverse((o) => (o as { geometry?: { dispose?: () => void } }).geometry?.dispose?.());
}

const PLAYER_COLORS = ["#e23b3b", "#2f7fe2", "#2faa55", "#e8b923", "#9b4fd0", "#e07a1f"];
const T = 2; // tile pitch
const H = 5 * T; // board half-size
const RING_DEPTH = T * 1.7;
const SCENE_RATIO = 0.66;
const HOP_H = 0.7; // hop arc height
const DICE_MS = 760; // dice tumble
const POP_MS = 340; // house build pop-in
const BUILDING_SCALE = 1.2; // средновековните сгради са по-ниски от старите кули — малко по-едри, за да се четат
const TOKEN_Y = 0.5;
const MED_R = 6.2; // радиус на медальона в центъра
const MED_TOP = 0.18; // горната му повърхност (над сукното)
const DICE_Y = MED_TOP + 0.55; // зарът (1.1) лежи върху медальона

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

/** Cube rotation that puts dice value `v` face-up (face layout: +X1 -X6 +Y2 -Y5 +Z3 -Z4). */
function faceUp(v: number): Euler {
  switch (v) {
    case 1: return new Euler(0, 0, Math.PI / 2);
    case 6: return new Euler(0, 0, -Math.PI / 2);
    case 2: return new Euler(0, 0, 0);
    case 5: return new Euler(Math.PI, 0, 0);
    case 3: return new Euler(-Math.PI / 2, 0, 0);
    default: return new Euler(Math.PI / 2, 0, 0); // 4
  }
}

/** Forward tile path from `from` to `to` around the ring; a single hop for teleports. */
function ringPath(from: number, to: number): number[] {
  const fwd = (to - from + BOARD_SIZE) % BOARD_SIZE;
  if (fwd === 0 || fwd > 13) return [to]; // same tile or a jump (jail / advance to GO)
  const out: number[] = [];
  for (let s = 1; s <= fwd; s++) out.push((from + s) % BOARD_SIZE);
  return out;
}

interface TilePlacement {
  x: number;
  z: number;
  side: 0 | 1 | 2 | 3; // 0 bottom (+z), 1 left (-x), 2 top (-z), 3 right (+x)
  corner: boolean;
}

function placements(): TilePlacement[] {
  const p: TilePlacement[] = [];
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (i <= 10) p.push({ x: H - i * T, z: H, side: 0, corner: i === 0 || i === 10 });
    else if (i <= 20) p.push({ x: -H, z: H - (i - 10) * T, side: 1, corner: i === 20 });
    else if (i <= 30) p.push({ x: -H + (i - 20) * T, z: -H, side: 2, corner: i === 30 });
    else p.push({ x: H, z: -H + (i - 30) * T, side: 3, corner: false });
  }
  return p;
}

function specialColor(type: string): string {
  switch (type) {
    case "go": return "#2faa55";
    case "jail": return "#4a4a4a";
    case "free": return "#3a7bd5";
    case "gotojail": return "#cc2b2b";
    case "station": return "#2a2a2a";
    case "utility": return "#3a8f8f";
    case "tax": return "#8a6a35";
    case "chance": return "#e8862b";
    case "chest": return "#c9a23a";
    default: return "#caa";
  }
}

/** Точена пешка: гладък профил (основа със заоблен ръб, шия, яка, кълбовидна глава). */
function pawnGeometry(segs: number): LatheGeometry {
  const pts: Vector2[] = [
    new Vector2(0, 0), new Vector2(0.48, 0), new Vector2(0.52, 0.035), new Vector2(0.52, 0.09),
    new Vector2(0.47, 0.14), new Vector2(0.34, 0.17), new Vector2(0.27, 0.21),
  ];
  // шията: мек вдлъбнат преход
  for (const [r, y] of [[0.23, 0.3], [0.19, 0.42], [0.16, 0.56], [0.15, 0.66], [0.19, 0.71]] as const) pts.push(new Vector2(r, y));
  // яка
  for (const [r, y] of [[0.3, 0.73], [0.31, 0.77], [0.25, 0.8], [0.17, 0.82]] as const) pts.push(new Vector2(r, y));
  // глава: кълбо r=0.26 с център y=1.0, започва там, където радиусът му става като на яката
  const a0 = -0.86;
  for (let i = 0; i <= 14; i++) {
    const a = a0 + (i / 14) * (Math.PI / 2 - a0);
    pts.push(new Vector2(Math.max(0, Math.cos(a) * 0.26), 1.0 + Math.sin(a) * 0.26));
  }
  return new LatheGeometry(pts, segs);
}

/** Месингови пръстени за пешката: кант на основата и украса на яката (едно парче). */
function pawnTrimGeometry(): BufferGeometry {
  const a = new TorusGeometry(0.5, 0.03, 8, 40).rotateX(Math.PI / 2).translate(0, 0.1, 0);
  const b = new TorusGeometry(0.29, 0.028, 8, 32).rotateX(Math.PI / 2).translate(0, 0.74, 0);
  const g = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return g;
}

const hash2 = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// The Sobel pass is cached once; callers get a lightweight clone (shares the
// source canvas) so per-instance disposal never frees the shared singleton.
const cloneTex = (t: CanvasTexture): CanvasTexture => {
  const c = t.clone();
  c.wrapS = c.wrapT = RepeatWrapping;
  c.needsUpdate = true;
  return c;
};
let _clothN: CanvasTexture | null = null;
function clothNormal(): CanvasTexture {
  _clothN ??= heightToNormal(
    heightCanvas(128, (u, v) => 0.5 + 0.25 * Math.sin(u * Math.PI * 2 * 16) + 0.25 * Math.sin(v * Math.PI * 2 * 16)),
    2.2,
  );
  return cloneTex(_clothN);
}
let _woodN: CanvasTexture | null = null;
function woodNormal(): CanvasTexture {
  _woodN ??= heightToNormal(
    heightCanvas(256, (u, v) => {
      const grain = 0.5 + 0.16 * Math.sin(v * Math.PI * 2 * 5 + Math.sin(u * 9) * 1.6) + 0.08 * Math.sin(v * Math.PI * 2 * 38);
      return grain + (hash2(Math.floor(u * 64), Math.floor(v * 256)) - 0.5) * 0.05;
    }),
    1.6,
  );
  return cloneTex(_woodN);
}
export class MagnatScene {
  private core!: RenderCore;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private place = placements();
  private pawnGeo!: LatheGeometry;
  private pawnTrim!: BufferGeometry;
  private tier: QualityTier = "mid";
  private tableMat?: MeshStandardMaterial;
  private brassMat!: MeshStandardMaterial;
  private blobMat!: MeshStandardMaterial;
  private maxAniso = 1;
  private tokens: Group[] = [];
  private tokenTarget: Vector3[] = [];
  private prevPos: number[] = [];
  private walks: ({ pts: Vector3[]; from: Vector3; seg: number; t: number } | null)[] = [];
  private prevDice = "";
  private diceAnim: { start: number; from: [Euler, Euler]; to: [Euler, Euler] } | null = null;
  private housePops: { g: Group; born: number }[] = [];
  private lastFrame = 0;
  private reduceMotion = false;
  private houseGroups: (Group | null)[] = new Array(BOARD_SIZE).fill(null);
  private ownerStuds: (Mesh | null)[] = new Array(BOARD_SIZE).fill(null);
  private dice: Mesh[] = [];
  private baseMat?: MeshStandardMaterial;
  // Рейвънхолд: средновековните сгради (buildings.ts) делят едни материали за цялата сцена.
  private kit!: BuildingKit;
  private houseKey: string[] = new Array(BOARD_SIZE).fill("");
  private readonly canvasEl: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, width: number) {
    this.canvasEl = canvas;
    this.maxAniso = 8; // per-device cap is applied automatically by the renderer
    this.reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    // Класът на устройството се знае преди да строим: тежката геометрия и материали са зад него.
    const params = magnatGfx(defaultGfxParams());
    this.tier = params.tier;
    this.kit = new BuildingKit(() => this.core?.invalidate(), this.tier);
    this.pawnGeo = pawnGeometry(this.tier === "low" ? 24 : 48);
    this.pawnTrim = pawnTrimGeometry();

    // Business-Tour-style 3/4 view: a perspective camera elevated and pulled
    // toward the near (Старт) edge, so developed properties rise as a skyline.
    this.camera = new PerspectiveCamera(38, 1 / SCENE_RATIO, 0.1, 200);
    this.camera.position.set(0, H * 2.18, H * 2.66);
    this.camera.lookAt(0, -1.5, -0.6);

    // Осветление: IBL (залата на замъка) е основният пълнеж; тук остава само лампата над масата.
    // Околната е почти нула, а топлият отскок от сукното и картона идва от слаба
    // полусфера (земя) и — над ниския клас — от една безсенчеста точкова светлина над центъра.
    this.scene.add(new HemisphereLight(0x4a4038, 0x8a5a30, 0.1));
    const lamp = new SpotLight(0xffd7a0, 6.2, 0, 0.62, 0.55, 0); // decay 0: яркостта не зависи от височината
    lamp.position.set(-7, 27, 17); // пред дъската: освети и лицата на сградите, сенките падат назад
    lamp.target.position.set(0, 0, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.camera.near = 16; // стегната камера: само дъската и масата под лампата
    lamp.shadow.camera.far = 52;
    lamp.shadow.bias = -0.0002;
    lamp.shadow.normalBias = 0.03;
    lamp.shadow.radius = 4; // мек полусенчест ръб
    this.scene.add(lamp, lamp.target);
    // студен ръб отзад: отделя силуета на сградите от тъмната маса
    const rim = new DirectionalLight(0xbfd8ee, 0.22);
    rim.position.set(-H, H * 1.6, -H * 1.2);
    this.scene.add(rim);
    if (this.tier !== "low") {
      const bounce = new PointLight(0xff9d55, 2.6, 24, 1.4);
      bounce.position.set(0, 2.6, 0);
      this.scene.add(bounce);
    }

    this.build();

    this.core = new RenderCore({
      canvas,
      scene: this.scene,
      camera: this.camera,
      width,
      ratio: SCENE_RATIO,
      params,
      onFrame: () => this.frame(),
    });
  }

  /** Per-frame hook from RenderCore: token hops, dice tumble, house pop-ins. */
  private frame(): boolean {
    const now = performance.now();
    const dt = frameDt(now, this.lastFrame); // по стенния часовник (anim.ts)
    this.lastFrame = now;
    let active = false;

    this.tokens.forEach((g, seat) => {
      const w = this.walks[seat];
      if (!w) {
        const target = this.tokenTarget[seat];
        if (target && g.position.distanceToSquared(target) > 1e-5) {
          g.position.lerp(target, 1 - 0.8 ** (dt / 16)); // 0.2 на кадър при 60 fps
          active = true;
        }
        return;
      }
      active = true;
      const done = advanceWalk(w, w.pts.length, dt);
      const to = w.pts[w.seg]!;
      const from = w.seg === 0 ? w.from : w.pts[w.seg - 1]!;
      if (done) {
        g.position.copy(to);
        this.walks[seat] = null;
      } else {
        const tt = Math.min(w.t, 1);
        g.position.lerpVectors(from, to, easeInOut(tt));
        g.position.y = TOKEN_Y + Math.sin(Math.PI * tt) * HOP_H;
      }
    });

    if (this.diceAnim) {
      active = true;
      const t = (now - this.diceAnim.start) / DICE_MS;
      if (t >= 1) {
        this.dice.forEach((d, n) => d.rotation.copy(this.diceAnim!.to[n]!));
        this.diceAnim = null;
      } else {
        const spin = t < 0.7;
        this.dice.forEach((d, n) => {
          if (spin) {
            d.rotation.x += (0.5 + n * 0.12) * (dt / 16);
            d.rotation.y += (0.62 - n * 0.1) * (dt / 16);
          } else {
            const k = 0.25;
            const to = this.diceAnim!.to[n]!;
            d.rotation.x += (to.x - d.rotation.x) * k;
            d.rotation.y += (to.y - d.rotation.y) * k;
            d.rotation.z += (to.z - d.rotation.z) * k;
          }
          d.position.y = DICE_Y + Math.abs(Math.sin(t * Math.PI * 3)) * 0.5 * (1 - t);
        });
      }
    }

    if (this.housePops.length > 0) {
      active = true;
      this.housePops = this.housePops.filter((p) => {
        const t = (now - p.born) / POP_MS;
        if (t >= 1) {
          p.g.scale.setScalar(BUILDING_SCALE);
          return false;
        }
        p.g.scale.setScalar(BUILDING_SCALE * Math.max(0.01, easeOutBack(t)));
        return true;
      });
    }
    return active;
  }

  private aniso(tex: CanvasTexture): CanvasTexture {
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private build(): void {
    const hi = this.tier !== "low";
    const inv = () => this.core?.invalidate();
    // Заоблени ръбове само над ниския клас; ниският остава на плоски кутии (без допълнителна цена).
    const soft = (w: number, h: number, d: number, seg: number, r: number): BufferGeometry =>
      hi ? new RoundedBoxGeometry(w, h, d, seg, r) : new BoxGeometry(w, h, d);
    const outer = H + RING_DEPTH / 2;
    const railW = 1.7;
    const railH = 1.15;

    // масата: тъмна кожа под дъската; лампата я осветява на кръг и тя пада в мрак
    this.tableMat = new MeshStandardMaterial({ color: new Color("#2b2018"), roughness: 0.82, metalness: 0 });
    upgradeMaterial(this.tableMat, "leather", { repeat: [34, 34], normalScale: 0.9, ao: 0.3, onReady: inv });
    const table = new Mesh(new PlaneGeometry(240, 240), this.tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -1.002;
    table.receiveShadow = true;
    this.scene.add(table);

    // base (felt) — sits under the whole board incl. rail; cloth-weave normal
    const clothN = this.aniso(clothNormal());
    clothN.repeat.set(46, 46);
    this.baseMat = new MeshStandardMaterial({
      color: new Color("#1a5a36"),
      roughness: 0.96,
      metalness: 0,
      normalMap: clothN,
      normalScale: new Vector2(0.45, 0.45),
    });
    upgradeMaterial(this.baseMat, "felt", { repeat: [23, 23], normalScale: 0.6, onReady: inv });
    const base = new Mesh(new BoxGeometry(2 * (outer + railW) + 0.6, 1, 2 * (outer + railW) + 0.6), this.baseMat);
    base.position.y = -0.5;
    base.receiveShadow = true;
    base.castShadow = true;
    this.scene.add(base);

    // месинг: инкрустация в рамката и кант на медальона
    this.brassMat = new MeshStandardMaterial({ color: new Color("#c9a24a"), roughness: 0.34, metalness: 1 });
    upgradeMaterial(this.brassMat, "brass", { repeat: [6, 1], metalness: true, ao: 0.3, onReady: inv });

    // walnut rail frame around the ring — заоблена, лакирана греда
    const woodTex = this.aniso(woodTexture());
    woodTex.repeat.set(7, 1);
    const woodN = this.aniso(woodNormal());
    woodN.repeat.set(7, 1);
    const woodMat = new MeshStandardMaterial({
      map: woodTex,
      roughness: 0.5,
      metalness: 0.08,
      normalMap: woodN,
      normalScale: new Vector2(0.6, 0.6),
    });
    upgradeMaterial(woodMat, "walnut", { repeat: [7, 1], albedo: true, roughness: 0.62, normalScale: 0.8, onReady: inv });
    // Страничните греди лежат по z: същият орех, завъртян, за да върви жилката по дължината им.
    const sideMat = woodMat.clone();
    upgradeMaterial(sideMat, "walnut", { repeat: [7, 1], rotate: true, albedo: true, roughness: 0.62, normalScale: 0.8, onReady: inv });
    const e = outer + railW / 2;
    const len = 2 * e + railW;
    const beams: [number, number, number, number][] = [
      [0, e, len, railW],
      [0, -e, len, railW],
      [e, 0, railW, 2 * e + 0.12],
      [-e, 0, railW, 2 * e + 0.12],
    ];
    for (const [bx, bz, bw, bd] of beams) {
      const beam = new Mesh(soft(bw, railH, bd, 3, 0.16), bw < bd ? sideMat : woodMat);
      beam.position.set(bx, railH / 2 - 0.05, bz);
      beam.castShadow = true;
      beam.receiveShadow = true;
      this.scene.add(beam);
    }
    const ib = outer + 0.18; // месингова нишка в горната плоскост на рамката
    const topY = railH - 0.05;
    for (const [bx, bz, bw, bd] of [
      [0, ib, 2 * ib + 0.08, 0.07],
      [0, -ib, 2 * ib + 0.08, 0.07],
      [ib, 0, 0.07, 2 * ib - 0.08],
      [-ib, 0, 0.07, 2 * ib - 0.08],
    ] as const) {
      const inlay = new Mesh(new BoxGeometry(bw, 0.03, bd), this.brassMat);
      inlay.position.set(bx, topY + 0.004, bz);
      inlay.receiveShadow = true;
      this.scene.add(inlay);
    }

    // медальон в центъра: инкрустиран диск (цвят + релеф + метални букви) в месингов кант
    const mm = medallionMaps(this.tier === "high" ? 1024 : this.tier === "mid" ? 768 : 512, this.maxAniso);
    const medMat = new MeshStandardMaterial({
      map: mm.map,
      normalMap: mm.normalMap,
      normalScale: new Vector2(1, -1),
      roughnessMap: mm.ormMap,
      metalnessMap: mm.ormMap,
      roughness: 1,
      metalness: 1,
    });
    const medal = new Mesh(new CylinderGeometry(MED_R - 0.02, MED_R - 0.02, MED_TOP, hi ? 96 : 48), [this.brassMat, medMat, this.brassMat]);
    medal.rotation.y = Math.PI / 2; // капачката на цилиндъра е с u по z — завърти, за да се чете отпред
    medal.position.y = MED_TOP / 2;
    medal.receiveShadow = true;
    medal.castShadow = true;
    this.scene.add(medal);
    const ring = new Mesh(new TorusGeometry(MED_R, 0.1, 10, hi ? 112 : 56).rotateX(Math.PI / 2), this.brassMat);
    ring.position.y = MED_TOP - 0.03;
    ring.castShadow = true;
    this.scene.add(ring);

    // полета: ленен картон (страници) + лакирана отпечатана повърхност (етикет)
    const tileMat = new MeshStandardMaterial({ color: new Color("#eadfc6"), roughness: 0.85, metalness: 0 });
    upgradeMaterial(tileMat, "linen", { repeat: [4, 4], normalScale: 0.6, ao: 0.4, onReady: inv });
    const geos = new Map<string, BufferGeometry>();
    const px = this.tier === "high" ? 176 : this.tier === "mid" ? 150 : 120;

    this.place.forEach((p, i) => {
      const tl = BOARD[i]!;
      const sz = p.corner ? RING_DEPTH : T;
      const along = p.side % 2 === 0 ? sz : RING_DEPTH;
      const deep = p.side % 2 === 0 ? RING_DEPTH : sz;

      const gk = `${along}x${deep}`;
      let tg = geos.get(gk);
      if (!tg) {
        tg = soft(along * 0.97, 0.5, deep * 0.97, 2, 0.04);
        geos.set(gk, tg);
      }
      const tile = new Mesh(tg, tileMat);
      tile.position.set(p.x, 0.25, p.z);
      tile.castShadow = true;
      tile.receiveShadow = true;
      this.scene.add(tile);

      // отпечатаният лист: лента на групата, име, цена — с мипове и анизотропия
      const map = labelTexture(i, p.side, { lw: sz, lh: RING_DEPTH, k: px, anisotropy: this.maxAniso, accent: specialColor(tl.type) });
      const labelMat = hi
        ? new MeshPhysicalMaterial({ map, roughness: 0.62, clearcoat: 0.45, clearcoatRoughness: 0.28 })
        : new MeshStandardMaterial({ map, roughness: 0.72 });
      upgradeMaterial(labelMat, "linen", { repeat: [3, 5], normalScale: 0.45, ao: 0.35, onReady: inv });
      const label = new Mesh(new PlaneGeometry(along * 0.94, deep * 0.94), labelMat);
      label.rotation.x = -Math.PI / 2;
      label.position.set(p.x, 0.505, p.z);
      label.receiveShadow = true;
      this.scene.add(label);
    });
  }

  private tokenPos(idx: number, seat: number, seats: number): Vector3 {
    const p = this.place[idx]!;
    const ang = (seat / Math.max(seats, 1)) * Math.PI * 2;
    const r = T * 0.3;
    return new Vector3(p.x + Math.cos(ang) * r, 0.5, p.z + Math.sin(ang) * r);
  }

  setState(state: MagnatState): void {
    const seats = state.seats;
    while (this.tokens.length < seats) {
      const seat = this.tokens.length;
      const color = new Color(PLAYER_COLORS[seat % PLAYER_COLORS.length]);
      // лакирано дърво: дълбок цвят под прозрачен лак (над ниския клас) + месингови пръстени
      const lacquer = this.tier === "low"
        ? new MeshStandardMaterial({ color, roughness: 0.26, metalness: 0.12 })
        : new MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 });
      const pawn = new Mesh(this.pawnGeo, lacquer);
      pawn.castShadow = true;
      const trim = new Mesh(this.pawnTrim, this.brassMat);
      trim.castShadow = true;
      const g = new Group();
      pawn.scale.setScalar(0.9);
      trim.scale.setScalar(0.9);
      g.add(pawn, trim);
      this.scene.add(g);
      this.tokens.push(g);
      this.tokenTarget.push(new Vector3());
      this.walks.push(null);
    }

    this.tokens.forEach((g, seat) => {
      g.visible = seat < seats;
      if (seat >= seats) return;
      const pos = state.pos[seat]!;
      const target = this.tokenPos(pos, seat, seats);
      this.tokenTarget[seat] = target;
      g.scale.setScalar(state.bankrupt[seat] ? 0.45 : 1);
      const mat = (g.children[0] as Mesh).material as MeshStandardMaterial;
      const active = seat === state.turn && !state.done;
      mat.emissive.set(active ? (PLAYER_COLORS[seat % PLAYER_COLORS.length] as string) : "#000000");
      mat.emissiveIntensity = active ? 0.4 : 0;

      const prev = this.prevPos[seat];
      if (prev === undefined || g.position.lengthSq() === 0 || this.reduceMotion) {
        g.position.copy(target); // first placement / reduced-motion → snap
        this.walks[seat] = null;
      } else if (prev !== pos) {
        // walk tile-by-tile from the current tile to the new one
        const pts = ringPath(prev, pos).map((idx) => this.tokenPos(idx, seat, seats));
        this.walks[seat] = { pts, from: g.position.clone(), seg: 0, t: 0 };
      }
      this.prevPos[seat] = pos;
    });

    for (let i = 0; i < BOARD_SIZE; i++) {
      const owner = state.owner[i]!;
      const p = this.place[i]!;
      if (owner >= 0 && !this.ownerStuds[i]) {
        const stud = new Mesh(
          new CylinderGeometry(0.27, 0.3, 0.16, 28),
          new MeshStandardMaterial({ color: new Color(PLAYER_COLORS[owner % PLAYER_COLORS.length]), roughness: 0.28, metalness: 0.1 }),
        );
        stud.castShadow = true;
        this.scene.add(stud);
        this.ownerStuds[i] = stud;
      }
      const stud = this.ownerStuds[i];
      if (stud) {
        stud.visible = owner >= 0;
        if (owner >= 0) {
          (stud.material as MeshStandardMaterial).color = new Color(
            state.mortgaged[i] ? "#666" : PLAYER_COLORS[owner % PLAYER_COLORS.length],
          );
          // park the ownership stud at the inner corner of the tile
          const inX = p.side === 3 ? -1 : p.side === 1 ? 1 : 0;
          const inZ = p.side === 0 ? -1 : p.side === 2 ? 1 : 0;
          stud.position.set(p.x + inX * T * 0.32, 0.58, p.z + inZ * T * 0.32);
        }
      }
      this.syncHouses(i, state.houses[i]!, owner);
    }

    this.syncDice(state.dice);
    this.core.invalidate();
  }

  /** Spin both dice and settle them on the rolled values. */
  private rollDice(values: [number, number]): void {
    // yaw each settled cube differently so three faces show (axis-aligned
    // cubes read as flat "domino" strips from the 3/4 camera)
    const yawed = (v: number, yaw: number): Euler => {
      const q = new Quaternion()
        .setFromEuler(faceUp(v))
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw));
      return new Euler().setFromQuaternion(q);
    };
    const to: [Euler, Euler] = [yawed(values[0], 0.45), yawed(values[1], -0.32)];
    if (this.reduceMotion || this.dice.length < 2) {
      this.dice.forEach((d, n) => d.rotation.copy(to[n]!));
      this.diceAnim = null;
      return;
    }
    this.diceAnim = {
      start: performance.now(),
      from: [this.dice[0]!.rotation.clone(), this.dice[1]!.rotation.clone()],
      to,
    };
  }

  private syncHouses(i: number, count: number, owner: number): void {
    const color = PLAYER_COLORS[Math.max(0, owner) % PLAYER_COLORS.length]!;
    const key = `${count}:${color}`; // знамето следва собственика (търговия/фалит)
    if (this.houseKey[i] === key) return; // only rebuild when it changed
    this.houseKey[i] = key;
    if (this.houseGroups[i]) {
      // free only the old buildings' geometry — facade/structural materials are
      // shared across every tower and live for the scene's lifetime.
      disposeGeoms(this.houseGroups[i]!);
      this.scene.remove(this.houseGroups[i]!);
      this.houseGroups[i] = null;
    }
    if (count <= 0) return;
    const p = this.place[i]!;
    const g = this.kit.build(count, color, i + 1);

    // seat the tower toward the inner edge so the tile's name/price stays visible
    const inX = p.side === 3 ? -1 : p.side === 1 ? 1 : 0;
    const inZ = p.side === 0 ? -1 : p.side === 2 ? 1 : 0;
    g.position.set(p.x + inX * 0.45, 0.5, p.z + inZ * 0.45);
    // лицето (вратата, знамето) гледа навън от дъската — към играчите
    g.rotation.y = p.side === 0 ? 0 : p.side === 2 ? Math.PI : p.side === 1 ? -Math.PI / 2 : Math.PI / 2;
    g.scale.setScalar(BUILDING_SCALE);
    // контактна сянка: приземява сградата върху картона (сенките от лампата са меки и далечни)
    this.blobMat ??= new MeshStandardMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1, metalness: 0 });
    const blob = new Mesh(new PlaneGeometry(1.8, 1.8), this.blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.012;
    blob.renderOrder = 1;
    g.add(blob);
    this.scene.add(g);
    this.houseGroups[i] = g;
    if (!this.reduceMotion) {
      g.scale.setScalar(0.01); // pop in
      this.housePops.push({ g, born: performance.now() });
    }
  }

  private syncDice(dice: [number, number] | null): void {
    if (!dice) {
      this.dice.forEach((d) => (d.visible = false));
      this.prevDice = "";
      this.diceAnim = null;
      return;
    }
    if (this.dice.length === 0) {
      // слонова кост със заоблени ръбове и издълбани точки; шестте лица са общи за двата зара
      const faces = dieFaces(this.tier === "low" ? 128 : 256);
      const order = [0, 5, 1, 4, 2, 3]; // +X,-X,+Y,-Y,+Z,-Z → 1..6
      const mats = order.map((f) => {
        const f2 = faces[f]!;
        return this.tier === "low"
          ? new MeshStandardMaterial({ map: f2.map, normalMap: f2.normalMap, normalScale: new Vector2(1, -1), roughness: 0.4 })
          : new MeshPhysicalMaterial({ map: f2.map, normalMap: f2.normalMap, normalScale: new Vector2(1, -1), roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.12 });
      });
      for (let n = 0; n < 2; n++) {
        const die = new Mesh(new RoundedBoxGeometry(1.1, 1.1, 1.1, this.tier === "low" ? 2 : 4, 0.16), mats);
        die.position.set(n === 0 ? -1.5 : 1.5, DICE_Y, 2.6);
        die.castShadow = true;
        this.scene.add(die);
        this.dice.push(die);
      }
    }
    this.dice.forEach((d) => (d.visible = true));
    const key = dice.join(",");
    if (key !== this.prevDice) {
      this.prevDice = key;
      this.rollDice(dice);
    }
  }

  /** Apply an equipped board-felt cosmetic (ESTATE) — recolours base + bg. */
  setFelt(a: string, b: string): void {
    // масата под дъската следва тона на фона от козметиката (по-тъмна, за да не спори с дъската)
    this.tableMat?.color.set(b).multiplyScalar(0.22);
    if (this.baseMat) this.baseMat.color = new Color(a);
    this.core.invalidate();
  }

  resize(width: number): void {
    this.core.setSize(width);
  }

  /** Къде на платното (клиентски координати) е пулът на `seat` — за тестовата
   *  кука `window.__asoE2E.magnat` (само под автоматизиран браузър). */
  tokenClientPos(seat: number): { x: number; y: number } | null {
    const g = this.tokens[seat];
    if (!g || !g.visible) return null;
    const v = g.position.clone().project(this.camera);
    const r = this.canvasEl.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Зарове или пулове още се движат. */
  isAnimating(): boolean {
    return this.diceAnim !== null || this.walks.some((w) => w !== null) || this.housePops.length > 0;
  }

  destroy(): void {
    // RenderCore frees the renderer, env map and post pipeline; we free the
    // scene graph (geometries, materials, ~50 CanvasTextures) + pawn geometry.
    this.core.dispose();
    disposeObject(this.scene);
    this.pawnGeo.dispose();
    this.pawnTrim.dispose();
    this.blobMat?.map?.dispose();
    this.blobMat?.dispose();
    // общите материали на сградите не винаги са закачени в живата сцена
    this.kit.dispose();
  }
}
