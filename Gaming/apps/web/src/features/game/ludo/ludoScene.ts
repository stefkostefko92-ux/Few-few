/**
 * Не се сърди човече (Ludo) 3D — фотореалистична дървена дъска: орехова рамка, поле от клен,
 * лакирани хартиени полета в ленена рамка, къщи и домашни колони от оцветен (боядисан) клен,
 * струговани дървени пешки с лак и месингов щифт в центъра. Зарът и чекмеджето му са от
 * същия комплект като в таблата. Светлината е IBL + една мека топла ключова; камерата е
 * перспективна. Геометрията на дъската идва от board.ts; raycast изборът не се променя.
 * Render-on-demand; reduced-motion.
 */
import { grainUv, upgradeMaterial } from "../gl/baked.js";
import {
  type BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  ShadowMaterial,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { contactShadow, disposeObject, easeInOut, faceUp } from "../gl/helpers.js";
import { defaultGfxParams } from "../gl/gfxRegistry.js";
import { RenderCore } from "../gl/render.js";
import { clientToNdc, worldToClient } from "../board/projection.js";
import { DIE_SIZE, makeDie } from "../gl/dice3d.js";
import { fitCamera } from "../gl/fitCamera.js";
import { BASE, CENTER, HOME, N, TRACK, tokenCoord } from "./board.js";
import { pickToken, type LudoToken } from "./pickToken.js";

const SCENE_RATIO = 0.84;
const DICE_MS = 760;
const HOP_MS = 230; // per-cell pawn hop
const H = (N - 1) / 2; // 5
const FIELD_TOP = 0.26; // кленовото поле
const CELL_TOP = 0.3; // горна повърхност на полетата/къщите
const TOKEN_Y = CELL_TOP - 0.08; // групата на пешката; тялото е +0.08 над нея
const TRAY_Z = H + 1.6; // чекмеджето на зара
const PAD_TOP = 0.315;
const DICE_Y = PAD_TOP + DIE_SIZE / 2;

/** Реални тонове на боята върху клен (множител на албедото): наситени, но не неонови. */
const STAIN = ["#c6402f", "#44a463", "#f0b834", "#4786c8"] as const;

const gx = (col: number) => col - H;
const gz = (row: number) => row - H;

function bake(g: BufferGeometry, m: Matrix4): BufferGeometry {
  const c = g.index ? g.toNonIndexed() : g.clone();
  c.applyMatrix4(m);
  return c;
}
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Matrix4 => {
  const o = new Object3D();
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.updateMatrix();
  return o.matrix;
};

export type { LudoToken };

/** Стругована дървена пешка: основа със закръглен ръб → вдлъбнато стъбло → пръстен → яка → топка. */
function pawnGeometry(detailed: boolean): LatheGeometry {
  const prof: [number, number][] = [
    [0, 0], [0.3, 0], [0.318, 0.012], [0.322, 0.03], [0.315, 0.05], [0.29, 0.062],
    [0.23, 0.085], [0.17, 0.13], [0.13, 0.2], [0.11, 0.28], [0.105, 0.34],
    [0.12, 0.37], [0.152, 0.395], [0.158, 0.415], [0.14, 0.44], [0.108, 0.462],
    [0.1, 0.5], [0.108, 0.53], [0.14, 0.552], [0.15, 0.572], [0.125, 0.585],
  ];
  const R = 0.18;
  const cy = 0.72;
  const a0 = -0.85;
  const n = detailed ? 16 : 8;
  for (let i = 1; i <= n; i++) {
    const a = a0 + ((Math.PI / 2 - a0) * i) / n;
    prof.push([Math.cos(a) * R, cy + Math.sin(a) * R]);
  }
  const k = 0.92;
  return new LatheGeometry(prof.map(([r, y]) => new Vector2(r * k, y * k)), detailed ? 40 : 22);
}

export class LudoScene {
  private core!: RenderCore;
  private lastFrame = 0;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private ray = new Raycaster();
  private tokenLayer = new Group();
  private pawnGeo: LatheGeometry;
  private blob!: Mesh;
  private tier: "low" | "mid" | "high";
  // Persistent pawns keyed `${seat}:${token}` so moves can animate instead of
  // the whole layer being rebuilt (which teleported every pawn).
  private tokenMap = new Map<string, Group>();
  private prevProg = new Map<string, number>();
  private walks = new Map<string, { pts: Vector3[]; from: Vector3; seg: number; t: number }>();
  private die: Mesh | null = null;
  private dieShadow: Mesh | null = null;
  private diceAnim: { start: number; from: Euler; to: Euler } | null = null;
  private prevDie = -1;
  private reduceMotion = false;
  private pawnMats: MeshPhysicalMaterial[] = [];

  constructor(canvas: HTMLCanvasElement, width: number) {
    this.reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.scene.background = new Color("#0d1024");
    const params = defaultGfxParams();
    this.tier = params.tier;
    this.pawnGeo = pawnGeometry(this.tier === "high");

    // Перспективна камера (~28°), като погледа на седнал играч; fitCamera събира дъската и чекмеджето.
    this.camera = new PerspectiveCamera(28, 1 / SCENE_RATIO, 1, 300);
    const half = H + 0.95;
    const corners: Vector3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-0.5, 0.5]) for (const sz of [-half, TRAY_Z + 1.1]) corners.push(new Vector3(sx * half, sy, sz));
    fitCamera(this.camera, new Vector3(0, 0, 0.8), new Vector3(0, 0.9, 0.45), corners, 0.03);

    // IBL е основният пълнеж (без ambient/hemisphere); мека топла ключова + слаб топъл отскок.
    const key = new DirectionalLight(0xffe2b8, 2.5);
    key.position.set(-6, 16, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 4;
    const sc = key.shadow.camera;
    const R = 11;
    sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = 50;
    this.scene.add(key);
    const bounce = new DirectionalLight(0xff9a5a, 0.4);
    bounce.position.set(8, 4, -9);
    this.scene.add(bounce);

    this.scene.add(this.tokenLayer);
    params.environment = 1.15;
    params.exposure = 1.1;
    this.build();
    // Същата настройка като в Магнат: само истинските блясъци (лак, месинг) светят.
    params.bloom = { enabled: params.bloom.enabled, strength: 0.06, radius: 0.45, threshold: 1.35 };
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

  /** Per-frame hook from RenderCore: tumble the die toward its face. Returns true
   *  while animating so the loop renders at full rate (else it idles to save power). */
  private frame(): boolean {
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(now - this.lastFrame, 50) : 16;
    this.lastFrame = now;
    let active = false;

    if (this.diceAnim && this.die) {
      active = true;
      const t = (now - this.diceAnim.start) / DICE_MS;
      if (t >= 1) {
        this.die.rotation.copy(this.diceAnim.to);
        this.diceAnim = null;
        this.die.position.y = DICE_Y;
      } else {
        const to = this.diceAnim.to;
        if (t < 0.7) {
          this.die.rotation.x += 0.5 * (dt / 16);
          this.die.rotation.y += 0.6 * (dt / 16);
        } else {
          this.die.rotation.x += (to.x - this.die.rotation.x) * 0.25;
          this.die.rotation.y += (to.y - this.die.rotation.y) * 0.25;
          this.die.rotation.z += (to.z - this.die.rotation.z) * 0.25;
        }
        this.die.position.y = DICE_Y + Math.abs(Math.sin(t * Math.PI * 3)) * 0.4 * (1 - t);
      }
      this.placeDieShadow();
    }

    // pawn hops: cell-by-cell arcs along the token's own path
    for (const [id, w] of this.walks) {
      const g = this.tokenMap.get(id);
      if (!g) {
        this.walks.delete(id);
        continue;
      }
      active = true;
      w.t += dt / HOP_MS;
      while (w.t >= 1 && w.seg < w.pts.length - 1) {
        w.seg += 1;
        w.t -= 1;
      }
      const to = w.pts[w.seg]!;
      const from = w.seg === 0 ? w.from : w.pts[w.seg - 1]!;
      if (w.seg >= w.pts.length - 1 && w.t >= 1) {
        g.position.copy(to);
        this.walks.delete(id);
      } else {
        const tt = Math.min(w.t, 1);
        g.position.lerpVectors(from, to, easeInOut(tt));
        g.position.y = TOKEN_Y + Math.sin(Math.PI * tt) * 0.34;
      }
    }
    return active;
  }

  private placeDieShadow(): void {
    const s = this.dieShadow;
    const d = this.die;
    if (!s || !d) return;
    s.position.set(d.position.x, PAD_TOP + 0.004, d.position.z);
    s.visible = d.visible;
    const lift = Math.max(0, d.position.y - DICE_Y);
    s.scale.setScalar(1 + lift * 0.9);
    (s.material as { opacity: number }).opacity = Math.max(0.1, 0.5 - lift * 0.6);
  }

  private build(): void {
    const ready = () => this.core.invalidate();
    const high = this.tier !== "low";
    const add = (m: Mesh, cast = false, recv = true) => {
      m.castShadow = cast;
      m.receiveShadow = recv;
      this.scene.add(m);
      return m;
    };
    const merged = (geos: BufferGeometry[], mat: MeshStandardMaterial, cast = false) => {
      if (!geos.length) return;
      add(new Mesh(mergeGeometries(geos, false)!, mat), cast);
      geos.forEach((g) => g.dispose());
    };

    // ── орех: основа и рамка ──
    const wood = (repeat: [number, number], rotate = false) => {
      const m = new MeshStandardMaterial({ color: new Color("#5a3a22"), roughness: 0.55, metalness: 0.02 });
      upgradeMaterial(m, "walnut", { repeat, albedo: true, color: "#ffffff", roughness: 0.82, normalScale: 0.9, rotate, onReady: ready });
      return m;
    };
    const woodBase = wood([3, 3]);
    const woodRailX = wood([4, 1]);
    const woodRailZ = wood([1, 4], true);
    const woodSmall = wood([1, 1]);
    const OUT = N + 0.9; // 11.9
    const RW = 0.45; // ширина на рамката
    add(new Mesh(new RoundedBoxGeometry(OUT, 0.5, OUT, 2, 0.1), woodBase), true).position.y = -0.25;
    const railTop = 0.36;
    for (const s of [-1, 1]) {
      add(new Mesh(new RoundedBoxGeometry(OUT, railTop, RW, 2, 0.07), woodRailX), true).position.set(0, railTop / 2, s * (OUT / 2 - RW / 2));
      add(new Mesh(new RoundedBoxGeometry(RW, railTop, OUT - 2 * RW, 2, 0.07), woodRailZ), true).position.set(s * (OUT / 2 - RW / 2), railTop / 2, 0);
    }

    // ── поле от клен (естествено дърво под лака) ──
    const mapleField = new MeshPhysicalMaterial({ color: new Color("#d9bf8d"), roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    upgradeMaterial(mapleField, "maple", { repeat: [2, 2], albedo: true, color: "#e6dac2", roughness: 0.8, normalScale: 0.7, onReady: ready });
    const field = add(new Mesh(new RoundedBoxGeometry(OUT - 2 * RW + 0.1, 0.3, OUT - 2 * RW + 0.1, 2, 0.05), mapleField));
    field.position.y = FIELD_TOP - 0.15;

    // ── месинг: жичен кант, пръстени на гнездата, щифт в центъра ──
    const brass = new MeshPhysicalMaterial({ color: new Color("#e6c36e"), metalness: 0.92, roughness: 0.28, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    const brassGeos: BufferGeometry[] = [];
    const inner = OUT / 2 - RW - 0.04;
    for (const s of [-1, 1]) {
      brassGeos.push(bake(new RoundedBoxGeometry(2 * inner, 0.02, 0.04, 1, 0.009), at(0, FIELD_TOP + 0.01, s * inner)));
      brassGeos.push(bake(new RoundedBoxGeometry(0.04, 0.02, 2 * inner, 1, 0.009), at(s * inner, FIELD_TOP + 0.01, 0)));
    }

    // ── полета: ленена хартия с лак в тъмна рамка; домашни и стартови — оцветен клен ──
    const stain = [0, 1, 2, 3].map((s) => {
      const m = new MeshPhysicalMaterial({ color: new Color(STAIN[s]!), roughness: 0.45, clearcoat: 0.7, clearcoatRoughness: 0.18 });
      upgradeMaterial(m, "maple", { repeat: [1.3, 1.3], albedo: true, color: STAIN[s]!, roughness: 0.85, normalScale: 0.6, onReady: ready });
      return m;
    });
    const paper = new MeshPhysicalMaterial({ color: new Color("#e9dcbc"), roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.25 });
    upgradeMaterial(paper, "linen", { repeat: [2, 2], normalScale: 0.8, roughness: 0.95, ao: 0.4, onReady: ready });
    const bezelMat = new MeshStandardMaterial({ color: new Color("#2a1d14"), roughness: 0.7 });
    const plateMats = [0, 1, 2, 3].map((s) => {
      const m = new MeshPhysicalMaterial({ color: new Color(STAIN[s]!).lerp(new Color("#f3ead4"), 0.62), roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.25 });
      upgradeMaterial(m, "linen", { repeat: [3, 3], normalScale: 0.8, roughness: 0.95, ao: 0.4, onReady: ready });
      return m;
    });

    const startCell = new Map<string, number>();
    for (const s of [0, 1, 2, 3]) {
      const abs = (s * 10) % 40;
      startCell.set(`${TRACK[abs]![0]},${TRACK[abs]![1]}`, s);
    }
    const trackSet = new Set(TRACK.map(([c, r]) => `${c},${r}`));
    const homeMap = new Map<string, number>();
    for (const s of [0, 1, 2, 3]) for (const [c, r] of HOME[s]!) homeMap.set(`${c},${r}`, s);

    const bezelGeo = new RoundedBoxGeometry(0.97, 0.05, 0.97, 1, 0.02);
    const tileGeo = new RoundedBoxGeometry(0.89, 0.06, 0.89, 1, 0.025);
    const bezels: BufferGeometry[] = [];
    const paperTiles: BufferGeometry[] = [];
    const stainTiles: BufferGeometry[][] = [[], [], [], []];
    let seed = 1;
    for (let row = 0; row < N; row++) {
      for (let col = 0; col < N; col++) {
        const k = `${col},${row}`;
        if (k === `${CENTER[0]},${CENTER[1]}`) continue;
        const seat = homeMap.get(k) ?? startCell.get(k);
        if (seat === undefined && !trackSet.has(k)) continue;
        bezels.push(bake(bezelGeo, at(gx(col), CELL_TOP - 0.038, gz(row))));
        const tile = bake(grainUv(tileGeo, seed++), at(gx(col), CELL_TOP - 0.03, gz(row)));
        (seat === undefined ? paperTiles : stainTiles[seat]!).push(tile);
      }
    }
    merged(bezels, bezelMat);
    merged(paperTiles, paper);
    stainTiles.forEach((g, s) => merged(g, stain[s]!));

    // ── къщите: оцветена рамка (клен) + пастелна лакирана плоча + гнезда с месингов пръстен ──
    const wellGeos: BufferGeometry[] = [];
    for (const s of [0, 1, 2, 3]) {
      const cells = BASE[s]!;
      const cx = gx(cells.reduce((a, [c]) => a + c, 0) / 4);
      const cz = gz(cells.reduce((a, [, r]) => a + r, 0) / 4);
      const frame: BufferGeometry[] = [];
      frame.push(bake(grainUv(new RoundedBoxGeometry(3.8, 0.13, 0.3, 1, 0.03), s * 7 + 1), at(cx, CELL_TOP - 0.02, cz - 1.75)));
      frame.push(bake(grainUv(new RoundedBoxGeometry(3.8, 0.13, 0.3, 1, 0.03), s * 7 + 2), at(cx, CELL_TOP - 0.02, cz + 1.75)));
      frame.push(bake(grainUv(new RoundedBoxGeometry(0.3, 0.13, 3.2, 1, 0.03), s * 7 + 3), at(cx - 1.75, CELL_TOP - 0.02, cz)));
      frame.push(bake(grainUv(new RoundedBoxGeometry(0.3, 0.13, 3.2, 1, 0.03), s * 7 + 4), at(cx + 1.75, CELL_TOP - 0.02, cz)));
      merged(frame, stain[s]!, true);
      const plate = bake(new RoundedBoxGeometry(3.2, 0.08, 3.2, 2, 0.03), at(cx, CELL_TOP - 0.04, cz));
      add(new Mesh(plate, plateMats[s]!));
      for (const [c, r] of cells) {
        wellGeos.push(bake(new CylinderGeometry(0.36, 0.36, 0.02, 28), at(gx(c), CELL_TOP + 0.004, gz(r))));
        brassGeos.push(bake(new TorusGeometry(0.37, 0.028, 8, 32), at(gx(c), CELL_TOP + 0.012, gz(r), Math.PI / 2, 0, 0)));
      }
    }
    const ebony = new MeshPhysicalMaterial({ color: new Color("#2a1d14"), roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 });
    upgradeMaterial(ebony, "ebony", { repeat: [1, 1], albedo: true, color: "#ffffff", roughness: 0.85, normalScale: 0.6, onReady: ready });
    merged(wellGeos, ebony);

    // ── център: четири оцветени триъгълника и стругован месингов щифт ──
    const tri: [number, number][][] = [
      [[-0.5, -0.5], [-0.5, 0.5], [0, 0]],
      [[-0.5, 0.5], [0.5, 0.5], [0, 0]],
      [[0.5, -0.5], [0.5, 0.5], [0, 0]],
      [[-0.5, -0.5], [0.5, -0.5], [0, 0]],
    ];
    tri.forEach((v, s) => {
      const sh = new Shape();
      sh.moveTo(v[0]![0], v[0]![1]);
      sh.lineTo(v[1]![0], v[1]![1]);
      sh.lineTo(v[2]![0], v[2]![1]);
      const g = new ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
      const m = add(new Mesh(grainUv(g, s + 40), stain[s]!));
      m.rotation.x = -Math.PI / 2;
      m.position.set(gx(CENTER[0]), CELL_TOP - 0.04, gz(CENTER[1]));
      g.dispose();
    });
    const dome: Vector2[] = [new Vector2(0, 0), new Vector2(0.24, 0), new Vector2(0.25, 0.02), new Vector2(0.2, 0.04)];
    for (let i = 1; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      dome.push(new Vector2(Math.cos(a) * 0.17, 0.04 + Math.sin(a) * 0.15));
    }
    brassGeos.push(bake(new LatheGeometry(dome, 28), at(gx(CENTER[0]), CELL_TOP + 0.0, gz(CENTER[1]))));
    merged(brassGeos, brass, true);

    // ── чекмедже за зара: орех, стени и кожена подплата ──
    add(new Mesh(new RoundedBoxGeometry(3.0, 0.34, 2.0, 2, 0.08), woodSmall), true).position.set(0, 0.13, TRAY_Z);
    for (const s of [-1, 1]) {
      add(new Mesh(new RoundedBoxGeometry(3.0, 0.14, 0.2, 2, 0.05), woodSmall), true).position.set(0, 0.37, TRAY_Z + s * 0.9);
      add(new Mesh(new RoundedBoxGeometry(0.2, 0.14, 1.6, 2, 0.05), woodSmall), true).position.set(s * 1.4, 0.37, TRAY_Z);
    }
    const padMat = new MeshStandardMaterial({ color: new Color("#2a5a3a"), roughness: 0.85 });
    upgradeMaterial(padMat, "leather", { repeat: [3, 2], normalScale: 1.0, roughness: 0.92, ao: 0.5, onReady: ready });
    add(new Mesh(new RoundedBoxGeometry(2.5, 0.03, 1.6, 1, 0.012), padMat)).position.set(0, PAD_TOP - 0.015, TRAY_Z);

    // ── земя и контактна сянка ──
    if (high) {
      const ground = new Mesh(new PlaneGeometry(80, 50), new ShadowMaterial({ opacity: 0.5 }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.5;
      ground.receiveShadow = true;
      this.scene.add(ground);
    }
    const under = contactShadow(1, 0.55);
    under.scale.set(OUT / 2 + 0.8, OUT / 2 + 1.4, 1);
    under.position.set(0, -0.49, 0.9);
    this.scene.add(under);
    this.blob = contactShadow(0.36, 0.3);
  }

  private buildToken(seat: number): Group {
    const mat = new MeshPhysicalMaterial({ color: new Color(STAIN[seat]!), roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.12 });
    upgradeMaterial(mat, "maple", { repeat: [1.5, 1], albedo: true, color: STAIN[seat]!, roughness: 0.85, normalScale: 0.5, onReady: () => this.core.invalidate() });
    this.pawnMats.push(mat);
    const g = new Group();
    const body = new Mesh(this.pawnGeo, mat);
    body.position.y = 0.08; // group sits at tile centre plane; tile top = +0.08
    body.castShadow = true;
    // мека контактна сянка под пешката
    const ground = this.blob.clone();
    ground.position.y = 0.085;
    g.add(body, ground);
    return g;
  }

  /** Toggle the "your move" affordance: seat-colour glow + gold ring. */
  private setMovable(g: Group, seat: number, on: boolean): void {
    const mat = (g.children[0] as Mesh).material as MeshPhysicalMaterial;
    mat.emissive = new Color(on ? STAIN[seat]! : "#000000");
    mat.emissiveIntensity = on ? 0.3 : 0;
    const existing = g.getObjectByName("hi-ring") as Mesh | undefined;
    if (on && !existing) {
      const ring = new Mesh(
        new TorusGeometry(0.42, 0.05, 12, 28),
        new MeshStandardMaterial({ color: new Color("#fff7d6"), emissive: new Color("#e8c531"), emissiveIntensity: 0.8 }),
      );
      ring.name = "hi-ring";
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1;
      g.add(ring);
    } else if (!on && existing) {
      existing.geometry.dispose();
      (existing.material as MeshStandardMaterial).dispose();
      g.remove(existing);
    }
  }

  setState(progress: number[][], seats: number, mySeat: number, movable: Set<number>, die: number | null): void {
    // Two-pass fan layout: count cell occupancy first so a lone pawn sits
    // dead-centre on its cell/slot and only shared cells fan out.
    const coords = new Map<string, readonly [number, number]>();
    const counts = new Map<string, number>();
    for (let s = 0; s < seats; s++) {
      for (let tk = 0; tk < 4; tk++) {
        const cr = tokenCoord(s, progress[s]![tk]!, tk);
        coords.set(`${s}:${tk}`, cr);
        const k = `${cr[0]},${cr[1]}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }

    const placed = new Map<string, number>();
    for (let s = 0; s < seats; s++) {
      for (let tk = 0; tk < 4; tk++) {
        const id = `${s}:${tk}`;
        const [c, r] = coords.get(id)!;
        const k = `${c},${r}`;
        const idx = placed.get(k) ?? 0;
        placed.set(k, idx + 1);
        const fan = counts.get(k)! > 1;
        const target = new Vector3(
          gx(c) + (fan ? (idx % 2) * 0.26 - 0.13 : 0),
          TOKEN_Y,
          gz(r) + (fan ? Math.floor(idx / 2) * 0.26 - 0.13 : 0),
        );

        let g = this.tokenMap.get(id);
        if (!g) {
          g = this.buildToken(s);
          g.userData.tk = { seat: s, token: tk } as LudoToken;
          g.position.copy(target);
          this.tokenMap.set(id, g);
          this.tokenLayer.add(g);
        }
        this.setMovable(g, s, s === mySeat && movable.has(tk));

        const prog = progress[s]![tk]!;
        const prev = this.prevProg.get(id);
        if (prev !== undefined && prev !== prog && !this.reduceMotion) {
          // hop cell-by-cell along the token's own path for forward moves;
          // base entries/exits and captures arc back in a single hop
          const pts: Vector3[] = [];
          if (prev >= 0 && prog > prev && prog - prev <= 6) {
            for (let p = prev + 1; p <= prog; p++) {
              const [cc, rr] = tokenCoord(s, p, tk);
              pts.push(new Vector3(gx(cc), TOKEN_Y, gz(rr)));
            }
            pts[pts.length - 1] = target;
          } else {
            pts.push(target);
          }
          this.walks.set(id, { pts, from: g.position.clone(), seg: 0, t: 0 });
        } else if (this.walks.has(id)) {
          // walk in flight — retarget its landing cell (fan may have shifted)
          const w = this.walks.get(id)!;
          w.pts[w.pts.length - 1] = target;
        } else {
          g.position.copy(target);
        }
        this.prevProg.set(id, prog);
      }
    }
    this.syncDie(die);
    this.core.invalidate();
  }

  private syncDie(value: number | null): void {
    if (value === null) {
      if (this.die) this.die.visible = false;
      if (this.dieShadow) this.dieShadow.visible = false;
      this.prevDie = -1;
      return;
    }
    if (!this.die) {
      this.die = makeDie();
      // на кожената подплата на чекмеджето
      this.die.position.set(0, DICE_Y, TRAY_Z);
      this.scene.add(this.die);
      this.dieShadow = contactShadow(DIE_SIZE * 0.78, 0.5);
      this.scene.add(this.dieShadow);
    }
    this.die.visible = true;
    this.placeDieShadow();
    if (value !== this.prevDie) {
      this.prevDie = value;
      // yaw the settled cube ~30° so three faces show (a straight-on cube at
      // this steep camera collapses into a two-face "domino" strip)
      const q = new Quaternion()
        .setFromEuler(faceUp(value))
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.52));
      const to = new Euler().setFromQuaternion(q);
      if (this.reduceMotion) this.die.rotation.copy(to);
      else this.diceAnim = { start: performance.now(), from: this.die.rotation.clone(), to };
    }
  }

  /** Тестова кука (board/e2eHook): client координати на средата на пула
   *  `"<място>:<пул>"` — където е СЕГА (и по време на ход). */
  screenPoint(id: string, rect: DOMRect): { x: number; y: number } | null {
    const g = this.tokenMap.get(id);
    if (!g) return null;
    // Средата на тялото: групата е на плочката, тялото е +0.08 … +0.91 над нея.
    return worldToClient(new Vector3(g.position.x, g.position.y + 0.45, g.position.z), this.camera, rect);
  }

  /** Пулът под точката; `prefer` (напр. „мой и може да се мести“) печели пред
   *  пул, застанал пред него на лъча. */
  pick(clientX: number, clientY: number, rect: DOMRect, prefer?: (tk: LudoToken) => boolean): LudoToken | null {
    this.ray.setFromCamera(clientToNdc(clientX, clientY, rect), this.camera);
    return pickToken(this.ray, this.tokenLayer, prefer);
  }

  resize(width: number): void {
    this.core.setSize(width);
  }

  destroy(): void {
    this.core.dispose();
    disposeObject(this.scene);
    this.pawnGeo.dispose();
    this.blob.geometry.dispose();
  }
}
