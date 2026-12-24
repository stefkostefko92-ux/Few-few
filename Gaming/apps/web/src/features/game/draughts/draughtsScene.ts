/**
 * Дама (draughts) 3D дъска (three.js) — „продуктова снимка“: струговани
 * дискове (канали по ръба, вдлъбнато лице с концентрични канали) от слонова
 * кост и абанос с лак, царе с месингова корона, инкрустирана дъска от клен и
 * абанос, перспективна камера като погледа на седнал играч. Raycast към клетка
 * (фигурите първо), стъпка/кацане на промененото, render-on-demand, зачита
 * prefers-reduced-motion. Клетките са абсолютни (0..63); камерата се обръща за
 * черния. React изгледът пази логиката за избор/цел/ход.
 */
import {
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  type PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { upgradeMaterial } from "../gl/baked.js";
import { contactShadow, disposeObject, easeInOut, easeOutBack } from "../gl/helpers.js";
import { defaultGfxParams } from "../gl/gfxRegistry.js";
import { RenderCore } from "../gl/render.js";
import { clientToNdc } from "../board/projection.js";
import {
  addLights,
  buildBoard,
  clickPoint,
  makeCamera,
  pickGrid,
  SQ,
  SURF,
  type BoardHandle,
} from "../chess/boardKit.js";
import { FELT, turn, woodUvLathe, type Prof } from "../chess/pieceGeo.js";

type Piece = "w" | "W" | "b" | "B" | null;
type Orientation = "white" | "black";

const SCENE_RATIO = 0.82;
const POP_MS = 320;
const MOVE_MS = 280; // man glide between squares
const MAN_H = 0.2;

/** Стругован пул: заоблен ръб, два канала по периферията, вдлъбнато лице с концентрични канали. */
const MAN: Prof = [
  [0, 0],
  [0.38, 0],
  [0.41, 0.02],
  [0.42, 0.06],
  [0.42, 0.075],
  [0.405, 0.085],
  [0.405, 0.095],
  [0.42, 0.105],
  [0.42, 0.125],
  [0.405, 0.135],
  [0.405, 0.145],
  [0.42, 0.155],
  [0.415, 0.185],
  [0.39, 0.2],
  [0.33, 0.2],
  [0.31, 0.19],
  [0.29, 0.175],
  [0.25, 0.172],
  [0.235, 0.182],
  [0.22, 0.172],
  [0.17, 0.17],
  [0.155, 0.18],
  [0.14, 0.17],
  [0.09, 0.168],
  [0, 0.168],
];

export class DraughtsScene {
  private core!: RenderCore;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private ray = new Raycaster();
  private boardPlane = new Plane(new Vector3(0, 1, 0), -SURF);
  private pieceLayer = new Group();
  private hiLayer = new Group();
  private prev: Piece[] = [];
  private pops: { g: Group; born: number }[] = [];
  private glide: { g: Group; from: Vector3; to: Vector3; start: number; lift: number } | null =
    null;
  private reduceMotion = false;
  private board: BoardHandle;
  private manGeo: BufferGeometry;
  private kingGeo: BufferGeometry;
  private crownGeo: BufferGeometry;
  private mats: { w: MeshPhysicalMaterial; b: MeshPhysicalMaterial; brass: MeshPhysicalMaterial };
  private contactTpl: Mesh;

  /**
   * Тема на дъската (козметика BOARD, както в 2D): светлите полета стават
   * `a`, тъмните (игралните) `b` без дървената текстура. `null` = клен/абанос.
   */
  setBoardTheme(theme: { a: string; b: string } | null): void {
    this.board.setTheme(theme);
    this.core?.invalidate();
  }

  constructor(canvas: HTMLCanvasElement, width: number, orientation: Orientation) {
    this.reduceMotion =
      globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.scene.background = new Color("#0d1024");

    const params = defaultGfxParams();
    const hi = params.tier !== "low";
    const zside = orientation === "white" ? 1 : -1;
    this.camera = makeCamera(zside, {
      fov: 30,
      elev: 52,
      aspect: 1 / SCENE_RATIO,
      fill: 0.95,
      headroom: 0.75,
    });
    addLights(this.scene, zside, hi);
    const invalidate = () => this.core?.invalidate();
    this.board = buildBoard(this.scene, { zside, hi, labels: false, invalidate });

    const lacquer = (color: string, rough: number) =>
      new MeshPhysicalMaterial({
        color: new Color(color),
        roughness: rough,
        clearcoat: hi ? 0.8 : 0,
        clearcoatRoughness: 0.14,
      });
    const w = lacquer("#efe4cb", 0.5);
    const b = lacquer("#1d1814", 0.5);
    upgradeMaterial(w, "ivory", {
      repeat: [1, 1],
      albedo: true,
      color: "#f6edd6",
      roughness: 0.7,
      normalScale: 0.4,
      ao: 0.5,
      onReady: invalidate,
    });
    upgradeMaterial(b, "ebony", {
      repeat: [1, 1],
      albedo: true,
      color: 0xffffff,
      roughness: 0.8,
      normalScale: 0.4,
      ao: 0.5,
      onReady: invalidate,
    });
    const brass = new MeshPhysicalMaterial({
      color: new Color("#d2ac5e"),
      roughness: 0.32,
      metalness: 1,
    });
    upgradeMaterial(brass, "brass", {
      repeat: [1, 1],
      metalness: true,
      roughness: 0.4,
      normalScale: 0.3,
      color: "#d2ac5e",
      onReady: invalidate,
    });
    this.mats = { w, b, brass };

    // геометрии: един слят пул, цар = два дъска + месингова корона (пръстен и мъниста)
    const seg = hi ? 56 : 28;
    const disc = () => {
      const g = turn(MAN, seg, 1);
      g.translate(0, -FELT, 0);
      return g;
    };
    this.manGeo = disc();
    woodUvLathe(this.manGeo, 0.13, 0.31);
    const top = disc();
    top.translate(0, MAN_H, 0);
    const base = disc();
    woodUvLathe(top, 0.57, 0.71);
    woodUvLathe(base, 0.13, 0.31);
    this.kingGeo = mergeGeometries([base, top])!;
    base.dispose();
    top.dispose();
    const ring = new TorusGeometry(0.2, 0.03, hi ? 12 : 8, hi ? 48 : 24).toNonIndexed();
    ring.rotateX(Math.PI / 2);
    ring.translate(0, MAN_H + 0.185, 0);
    const parts: BufferGeometry[] = [ring];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const s = new SphereGeometry(0.045, hi ? 14 : 8, hi ? 10 : 6).toNonIndexed();
      s.translate(Math.cos(a) * 0.2, MAN_H + 0.235, Math.sin(a) * 0.2);
      parts.push(s);
    }
    this.crownGeo = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    this.contactTpl = contactShadow(0.5, 0.42);

    this.scene.add(this.pieceLayer, this.hiLayer);
    params.exposure = 0.98;
    // Пълнежът е IBL; слонова кост + светли полета не бива да светят в блум.
    params.environment = 1.0;
    params.bloom = { enabled: params.bloom.enabled, strength: 0.05, radius: 0.45, threshold: 1.4 };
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

  /** Per-frame hook from RenderCore: piece pop-ins + the move glide. Returns
   *  true while animating so the loop renders at full rate (else it idles). */
  private frame(): boolean {
    if (this.pops.length === 0 && !this.glide) return false;
    const now = performance.now();
    this.pops = this.pops.filter((p) => {
      const t = (now - p.born) / POP_MS;
      if (t >= 1) {
        p.g.scale.setScalar(1);
        return false;
      }
      p.g.scale.setScalar(Math.max(0.01, easeOutBack(t)));
      return true;
    });
    if (this.glide) {
      const gl = this.glide;
      const t = (now - gl.start) / MOVE_MS;
      let lift = 0;
      if (t >= 1) {
        gl.g.position.copy(gl.to);
        this.glide = null;
      } else {
        gl.g.position.lerpVectors(gl.from, gl.to, easeInOut(t));
        lift = Math.sin(Math.PI * t) * gl.lift;
        gl.g.position.y += lift;
      }
      const d = gl.g.userData.disc as Mesh | undefined;
      if (d) d.position.y = 0.006 - lift; // контактната сянка остава на дъската
    }
    return true;
  }

  private cellWorld(i: number): [number, number] {
    return [(i % 8) - 3.5, Math.floor(i / 8) - 3.5];
  }

  private buildPiece(piece: Exclude<Piece, null>, i: number): Group {
    const white = piece === "w" || piece === "W";
    const king = piece === "W" || piece === "B";
    const g = new Group();
    g.userData.grid = { ix: i % 8, iz: Math.floor(i / 8) };
    const disc = new Mesh(king ? this.kingGeo : this.manGeo, white ? this.mats.w : this.mats.b);
    disc.castShadow = true;
    disc.receiveShadow = true;
    disc.rotation.y = (i * 2.399) % 6.28; // жилката не се повтаря еднакво
    // мека контактна сянка под пула (общи геометрия и материал; не се пипа от лъча)
    const ground = new Mesh(this.contactTpl.geometry, this.contactTpl.material);
    ground.renderOrder = this.contactTpl.renderOrder;
    ground.rotation.copy(this.contactTpl.rotation);
    ground.scale.setScalar(1.45 * 0.9);
    ground.position.y = 0.006;
    ground.raycast = () => {};
    g.userData.disc = ground;
    g.add(disc, ground);
    if (king) {
      const crown = new Mesh(this.crownGeo, this.mats.brass);
      crown.castShadow = true;
      crown.rotation.y = disc.rotation.y;
      g.add(crown);
    }
    return g;
  }

  setState(board: Piece[], highlight?: { selected: number | null; targets: Set<number> }): void {
    // Detect a single-man move (same colour left one square, arrived on one) so
    // it glides there instead of popping in — jumps lift in an arc over the
    // captured man. Anything else (promotion mid-air, multi-diffs) pops as before.
    let move: { from: number; to: number } | null = null;
    if (this.prev.length === 64 && !this.reduceMotion) {
      const colorOf = (p: Piece) =>
        p === "w" || p === "W" ? "w" : p === "b" || p === "B" ? "b" : null;
      const srcs: number[] = [];
      const dsts: number[] = [];
      for (let i = 0; i < 64; i++) {
        const a = this.prev[i] ?? null;
        const b = board[i] ?? null;
        if (a && !b) srcs.push(i);
        if (b && colorOf(a) !== colorOf(b)) dsts.push(i);
      }
      if (dsts.length === 1) {
        const dst = dsts[0]!;
        const c = colorOf(board[dst]!);
        const from = srcs.filter((i) => colorOf(this.prev[i]!) === c);
        if (from.length === 1) move = { from: from[0]!, to: dst };
      }
    }

    // геометрии и материали са общи за сесията — слоят само се изпразва
    this.pieceLayer.clear();
    this.pops = [];
    this.glide = null;

    for (let i = 0; i < 64; i++) {
      const piece = board[i];
      if (!piece) continue;
      const g = this.buildPiece(piece, i);
      const [x, z] = this.cellWorld(i);
      g.position.set(x, SURF, z);
      this.pieceLayer.add(g);
      if (move && i === move.to) {
        const [fx, fz] = this.cellWorld(move.from);
        const jump = Math.abs(Math.floor(move.from / 8) - Math.floor(move.to / 8)) >= 2;
        this.glide = {
          g,
          from: new Vector3(fx, SURF, fz),
          to: g.position.clone(),
          start: performance.now(),
          lift: jump ? 0.55 : 0.12,
        };
        g.position.set(fx, SURF, fz);
        continue;
      }
      // pop a piece that just appeared or changed (capture/promotion)
      if (!this.reduceMotion && this.prev.length === 64 && this.prev[i] !== piece) {
        g.scale.setScalar(0.01);
        this.pops.push({ g, born: performance.now() });
      }
    }
    this.prev = board.slice();

    disposeObject(this.hiLayer);
    this.hiLayer.clear();
    if (highlight) {
      if (highlight.selected !== null) this.addCellHi(highlight.selected, "#3a9bd0", 0.55);
      for (const t of highlight.targets) this.addCellHi(t, "#3ad07a", 0.45);
    }
    this.core.invalidate();
  }

  private addCellHi(i: number, color: string, opacity: number): void {
    const [x, z] = this.cellWorld(i);
    const m = new Mesh(
      new BoxGeometry(SQ * 0.96, 0.04, SQ * 0.96),
      new MeshPhysicalMaterial({
        color: new Color(color),
        emissive: new Color(color),
        emissiveIntensity: 0.8,
        transparent: true,
        opacity,
      }),
    );
    m.position.set(x, SURF + 0.01, z);
    this.hiLayer.add(m);
  }

  /** Raycast a screen point to a cell index (0..63) or null. */
  pick(clientX: number, clientY: number, rect: DOMRect): number | null {
    this.ray.setFromCamera(clientToNdc(clientX, clientY, rect), this.camera);
    const c = pickGrid(this.ray, this.boardPlane, this.pieceLayer, 0.22);
    return c ? c.iz * 8 + c.ix : null;
  }

  /** Тестова кука (board/e2eHook): client координати на центъра на поле 0..63. */
  screenPoint(i: number, rect: DOMRect): { x: number; y: number } | null {
    if (!Number.isInteger(i) || i < 0 || i > 63) return null;
    return clickPoint(this.ray, this.camera, this.boardPlane, this.pieceLayer, 0.22, rect, i % 8, Math.floor(i / 8));
  }

  resize(width: number): void {
    this.core.setSize(width);
  }

  destroy(): void {
    this.core.dispose();
    disposeObject(this.scene);
    this.manGeo.dispose();
    this.kingGeo.dispose();
    this.crownGeo.dispose();
    this.contactTpl.geometry.dispose();
    (
      this.contactTpl.material as { map?: { dispose(): void } | null; dispose(): void }
    ).map?.dispose();
    (this.contactTpl.material as { dispose(): void }).dispose();
  }
}
