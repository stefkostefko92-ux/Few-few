/**
 * Шах (chess) 3D дъска (three.js) — „продуктова снимка“ на истински комплект:
 * Staunton от чимшир (клен) и абанос с френски политур, кече под основите,
 * инкрустирана дъска (клен/абанос, месингова линия, ореховa рамка с гравирани
 * координати), перспективна камера като погледа на седнал играч, IBL като
 * основен пълнеж + мека топла ключова светлина със сенки.
 * Raycast към клетка (фигурите първо, после равнината), плъзгане на хода,
 * render-on-demand, зачита prefers-reduced-motion, пълно освобождаване на GPU.
 * React изгледът пази логиката за избор/цел/ход.
 */
import {
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { upgradeMaterial } from "../gl/baked.js";
import { contactShadow, disposeObject, easeInOut } from "../gl/helpers.js";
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
} from "./boardKit.js";
import { BASE_R, buildPieceGeo, type PieceGeo, type PieceType } from "./pieceGeo.js";
import { parseFen, type Orientation } from "./types.js";

const SCENE_RATIO = 0.82;
const MOVE_MS = 380;

export class ChessScene {
  private core!: RenderCore;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private ray = new Raycaster();
  private boardPlane = new Plane(new Vector3(0, 1, 0), -SURF);
  private pieceLayer = new Group();
  private hiLayer = new Group();
  private prevFen = "";
  private anim: { mesh: Group; from: Vector3; to: Vector3; start: number } | null = null;
  private reduceMotion = false;
  private readonly hi: boolean;
  private board: BoardHandle;
  private geos = new Map<string, PieceGeo>();
  private woodMat: { w: MeshPhysicalMaterial; b: MeshPhysicalMaterial };
  private feltMat: MeshPhysicalMaterial;
  private eyeMat: MeshPhysicalMaterial;
  private eyeGeo: BufferGeometry;
  private contactTpl: Mesh;

  /**
   * Тема на дъската (козметика BOARD, както в 2D): светлите полета стават
   * `a`, тъмните `b` (без дървената текстура — иначе цветът се губи в нея).
   * `null` връща клена и абаноса.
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
    // Телефоните (tier "low") не плащат за clearcoat, плътна геометрия и сяната на кечето.
    const hi = (this.hi = params.tier !== "low");
    const zside = orientation === "white" ? 1 : -1;
    this.camera = makeCamera(zside, {
      fov: 30,
      elev: 50,
      aspect: 1 / SCENE_RATIO,
      fill: 0.95,
      headroom: 1.5,
    });
    addLights(this.scene, zside, hi);
    const invalidate = () => this.core?.invalidate();
    this.board = buildBoard(this.scene, { zside, hi, labels: true, invalidate });

    // чимшир (светли) и абанос (тъмни): албедото носи тона, цветът само го подхлажда
    const wood = (color: string, rough: number, ccR: number) =>
      new MeshPhysicalMaterial({
        color: new Color(color),
        roughness: rough,
        clearcoat: hi ? 0.9 : 0,
        clearcoatRoughness: ccR,
      });
    this.woodMat = { w: wood("#d9bd86", 0.55, 0.14), b: wood("#1d1814", 0.5, 0.1) };
    upgradeMaterial(this.woodMat.w, "maple", {
      repeat: [1, 1],
      albedo: true,
      color: "#eee2c8",
      roughness: 0.75,
      normalScale: 0.45,
      ao: 0.5,
      onReady: invalidate,
    });
    upgradeMaterial(this.woodMat.b, "ebony", {
      repeat: [1, 1],
      albedo: true,
      color: 0xffffff,
      roughness: 0.8,
      normalScale: 0.4,
      ao: 0.5,
      onReady: invalidate,
    });
    this.feltMat = new MeshPhysicalMaterial({
      color: new Color("#1b3a27"),
      roughness: 0.95,
      sheen: hi ? 1 : 0,
      sheenColor: new Color("#5d8f6c"),
      sheenRoughness: 0.55,
    });
    upgradeMaterial(this.feltMat, "felt", {
      repeat: [2, 2],
      roughness: 0.95,
      normalScale: 0.6,
      ao: 0.4,
      onReady: invalidate,
    });
    this.eyeMat = new MeshPhysicalMaterial({
      color: new Color("#0b0908"),
      roughness: 0.15,
      clearcoat: hi ? 1 : 0,
    });
    this.eyeGeo = new SphereGeometry(0.028, 12, 8);
    this.contactTpl = contactShadow(0.5, 0.42);

    this.scene.add(this.pieceLayer, this.hiLayer);
    // Пълнежът е IBL (1.0), ключовата светлина е само акцент → по-малко блум на светлите части.
    params.environment = 1.0;
    params.bloom = { enabled: params.bloom.enabled, strength: 0.05, radius: 0.45, threshold: 1.4 };
    this.core = new RenderCore({
      canvas,
      scene: this.scene,
      camera: this.camera,
      width,
      ratio: SCENE_RATIO,
      params,
      onFrame: (now) => this.frame(now),
    });
  }

  /** Per-frame hook from RenderCore's loop: advance the move glide. Returns true
   *  while animating so the loop renders at full rate (else it idles to save power). */
  private frame(now: number): boolean {
    const a = this.anim;
    if (!a) return false;
    const t = (now - a.start) / MOVE_MS;
    if (t >= 1) {
      a.mesh.position.copy(a.to);
      this.setDiscLift(a.mesh, 0);
      this.anim = null;
    } else {
      a.mesh.position.lerpVectors(a.from, a.to, easeInOut(t));
      const lift = Math.sin(Math.PI * t) * 0.45;
      a.mesh.position.y = SURF + lift;
      this.setDiscLift(a.mesh, lift);
    }
    return true;
  }

  /** Контактната сянка остава на дъската, докато фигурата се вдига. */
  private setDiscLift(g: Group, lift: number): void {
    const d = g.userData.disc as Mesh | undefined;
    if (d) d.position.y = 0.006 - lift;
  }

  /** File (0..7) + rank (0..7) → world XZ (white plays from +Z). */
  private squareWorld(file: number, rank: number): [number, number] {
    return [file - 3.5, 3.5 - rank];
  }
  private squareIdWorld(square: string): [number, number] {
    return this.squareWorld(square.charCodeAt(0) - 97, Number(square[1]) - 1);
  }

  private geo(type: PieceType, variant: number): PieceGeo {
    const key = `${type}${variant}`;
    let g = this.geos.get(key);
    if (!g) {
      g = buildPieceGeo(type, variant, this.hi);
      this.geos.set(key, g);
    }
    return g;
  }

  private buildPiece(piece: string, variant: number, ix: number, iz: number): Group {
    const type = piece[1] as PieceType;
    const white = piece[0] === "w";
    const geo = this.geo(type, variant);
    const g = new Group();
    g.userData.grid = { ix, iz };
    const wood = new Mesh(geo.wood, white ? this.woodMat.w : this.woodMat.b);
    wood.castShadow = true;
    wood.receiveShadow = true;
    const felt = new Mesh(geo.felt, this.feltMat);
    felt.castShadow = true;
    felt.receiveShadow = true;
    // мека контактна сянка под основата (общи геометрия и материал; не се пипа от лъча)
    const disc = new Mesh(this.contactTpl.geometry, this.contactTpl.material);
    disc.renderOrder = this.contactTpl.renderOrder;
    disc.rotation.copy(this.contactTpl.rotation);
    disc.scale.setScalar((BASE_R[type] * 1.5) / 0.5);
    disc.position.y = 0.006;
    disc.raycast = () => {};
    g.userData.disc = disc;
    g.add(wood, felt, disc);
    if (geo.eyes) {
      for (const [x, y, z] of geo.eyes) {
        const e = new Mesh(this.eyeGeo, this.eyeMat);
        e.position.set(x, y, z);
        g.add(e);
      }
    }
    if (type === "N")
      g.rotation.y = white ? 0.5 : Math.PI + 0.5; // конете гледат към противника
    else if (type === "P") g.rotation.y = (ix * 1.7 + iz * 0.9) % 6.28; // жилката не се повтаря еднакво
    return g;
  }

  setState(
    fen: string,
    highlight?: {
      selected: string | null;
      targets: Set<string>;
      last: { from: string; to: string } | null;
    },
  ): void {
    const last = highlight?.last ?? null;
    const animate =
      !this.reduceMotion && last !== null && fen !== this.prevFen && this.prevFen !== "";
    this.prevFen = fen;

    // геометрии и материали са общи за сесията — слоят само се изпразва
    this.pieceLayer.clear();
    this.anim = null;

    const counts: Record<string, number> = {};
    for (const row of parseFen(fen)) {
      for (const cell of row) {
        if (!cell.piece) continue;
        const k = cell.piece;
        const n = (counts[k] = (counts[k] ?? 0) + 1);
        const [x, z] = this.squareIdWorld(cell.square);
        const node = this.buildPiece(
          cell.piece,
          n % (k[1] === "P" ? 4 : 2),
          Math.round(x + 3.5),
          Math.round(z + 3.5),
        );
        if (animate && last && cell.square === last.to) {
          const [fx, fz] = this.squareIdWorld(last.from);
          node.position.set(fx, SURF, fz);
          this.anim = {
            mesh: node,
            from: new Vector3(fx, SURF, fz),
            to: new Vector3(x, SURF, z),
            start: performance.now(),
          };
        } else {
          node.position.set(x, SURF, z);
        }
        this.pieceLayer.add(node);
      }
    }

    // highlights
    disposeObject(this.hiLayer);
    this.hiLayer.clear();
    if (highlight) {
      if (last) {
        this.addSquareHi(last.from, "#e8c531", 0.3);
        this.addSquareHi(last.to, "#e8c531", 0.38);
      }
      if (highlight.selected) this.addSquareHi(highlight.selected, "#3a9bd0", 0.5);
      for (const tg of highlight.targets) this.addSquareHi(tg, "#3ad07a", 0.45);
    }
    this.core.invalidate();
  }

  private addSquareHi(square: string, color: string, opacity: number): void {
    const [x, z] = this.squareIdWorld(square);
    const m = new Mesh(
      new BoxGeometry(SQ * 0.96, 0.04, SQ * 0.96),
      new MeshStandardMaterial({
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

  /** Тестова кука (board/e2eHook): client координати на центъра на поле "e4". */
  screenPoint(square: string, rect: DOMRect): { x: number; y: number } | null {
    if (!/^[a-h][1-8]$/.test(square)) return null;
    // iz = 7 − ранг; точката е видима (не закрита от по-висока фигура пред полето)
    return clickPoint(this.ray, this.camera, this.boardPlane, this.pieceLayer, 0.45, rect, square.charCodeAt(0) - 97, 8 - Number(square[1]));
  }

  /** Raycast a screen point to a square id (e.g. "e4") or null. */
  pick(clientX: number, clientY: number, rect: DOMRect): string | null {
    this.ray.setFromCamera(clientToNdc(clientX, clientY, rect), this.camera);
    const c = pickGrid(this.ray, this.boardPlane, this.pieceLayer, 0.45);
    if (!c) return null;
    return `${String.fromCharCode(97 + c.ix)}${7 - c.iz + 1}`;
  }

  resize(width: number): void {
    this.core.setSize(width);
  }

  destroy(): void {
    this.core.dispose();
    disposeObject(this.scene);
    for (const g of this.geos.values()) {
      g.wood.dispose();
      g.felt.dispose();
    }
    this.geos.clear();
    this.eyeGeo.dispose();
    this.contactTpl.geometry.dispose();
    (
      this.contactTpl.material as { map?: { dispose(): void } | null; dispose(): void }
    ).map?.dispose();
    (this.contactTpl.material as { dispose(): void }).dispose();
  }
}
