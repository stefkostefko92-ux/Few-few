/**
 * Табла (backgammon) 3D — фотореалистичен комплект: кутия от орех с месингови ъгли и панти,
 * кожена игрална повърхност, инкрустирани фурнирни полета (клен + волска кожа), струговани
 * пулове от слонова кост и абанос и зарове с издълбани точки. Светлината е IBL (залата на
 * RenderCore) + една мека топла ключова; камерата е перспективна, като погледа на седнал
 * играч. Render-on-demand (rAF само докато зарът се търкаля) и спазва reduced-motion.
 * Raycast изборът и тестовата кука `screenPoint` са непроменени.
 */
import { grainUv, upgradeMaterial } from "../gl/baked.js";
import {
  BoxGeometry,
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

export interface BgState {
  points: number[]; // 24 signed (+seat0/white, -seat1/black)
  bar: [number, number];
  off: [number, number];
  turn: number;
  dice: number[];
  remaining: number[];
}

export type PointId = number | "BAR" | "OFF";

const PW = 1.15; // ширина на основата на полето
const PLEN = 4.2; // дължина на полето (триъгълника)
const BARW = 1.4; // централна лайсна
const HALF = 6 * PW; // половин игрално поле (6 полета)
const RAIL = 0.9; // предна и задна страница на кутията
const SIDE = 1.62; // странични страници — в тях са подносите за изнесените пулове
const W = 2 * HALF + BARW; // ширина на кожената повърхност
const D = 2 * PLEN; // дълбочина на кожената повърхност
const WO = W + 2 * SIDE; // външна ширина на кутията
const DO = D + 2 * RAIL; // външна дълбочина на кутията
const SCENE_RATIO = 0.52;
const DICE_MS = 760;
const GLIDE_MS = 300; // движение на пул

const BED_TOP = 0.08; // кожената повърхност
const RAIL_TOP = 0.34; // страниците на кутията
const BAR_TOP = 0.36; // централната лайсна (шарнирът на кутията)
const PT = 0.116; // горна повърхност на инкрустираните полета
const PH = 0.2; // височина на пул
const PR = PW * 0.42; // радиус на пул
const TRAY_X0 = HALF + BARW / 2 + 0.2; // вътрешен ръб на подноса
const TRAY_W = 1.12;
const DICE_Y = BAR_TOP + DIE_SIZE / 2;

const colX = (col: number): number =>
  col < 6 ? -BARW / 2 - (6 - col - 0.5) * PW : BARW / 2 + (col - 6 + 0.5) * PW;

/** Engine point index → board column (0..11) + row. */
function place(i: number): { x: number; z: number; top: boolean } {
  const top = i >= 12;
  const col = top ? i - 12 : 11 - i;
  return { x: colX(col), z: top ? -1 : 1, top };
}

/** Геометрия → непроиндексирана, с приложена матрица (за сливане в един drawcall). */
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

/**
 * Стругован пул: заоблен ръб, V-канал по ръба и два концентрични канала + лека вдлъбнатина
 * на лицето — РЕАЛНА геометрия (lathe), не карта. Горните UV са планарни (зърното на
 * слонова кост/абанос не се опъва по радиуса).
 */
function puckGeometry(detailed: boolean): LatheGeometry {
  const H = PH / 2;
  const f = 0.035;
  const pts: Vector2[] = [new Vector2(0, -H), new Vector2(PR - f, -H)];
  const arc = (cx: number, cy: number, a0: number, a1: number, n: number) => {
    for (let i = 1; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push(new Vector2(cx + f * Math.cos(a), cy + f * Math.sin(a)));
    }
  };
  arc(PR - f, -H + f, -Math.PI / 2, 0, 4);
  pts.push(new Vector2(PR, -0.02), new Vector2(PR - 0.024, 0), new Vector2(PR, 0.02));
  arc(PR - f, H - f, 0, Math.PI / 2, 4);
  const g = (r: number, c: number, w: number, d: number) => d * Math.exp(-(((r - c) / w) ** 2));
  const topH = (r: number) =>
    H - g(r, 0.375, 0.026, 0.014) - g(r, 0.265, 0.02, 0.011) - g(r, 0, 0.1, 0.014);
  const step = detailed ? 0.012 : 0.034;
  for (let r = PR - f - step; r > 0.001; r -= step) pts.push(new Vector2(r, topH(r)));
  pts.push(new Vector2(0, topH(0)));
  const geo = new LatheGeometry(pts, detailed ? 56 : 28);
  const pos = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, pos.getX(i) / (2 * PR) + 0.5, pos.getZ(i) / (2 * PR) + 0.5);
  return geo;
}

export class BackgammonScene {
  private core!: RenderCore;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private ray = new Raycaster();
  private hitZones: Mesh[] = []; // invisible pick targets (userData.pid)
  private checkerLayer = new Group();
  private hiLayer = new Group();
  private dice: Mesh[] = [];
  private diceShadow: Mesh[] = [];
  private diceAnim: { start: number; from: [Euler, Euler]; to: [Euler, Euler] } | null = null;
  private prevDice = "";
  private lastFrame = 0;
  private reduceMotion = false;
  private tier: "low" | "mid" | "high";
  // споделени ресурси на пуловете (създават се веднъж; слоят се чисти без dispose)
  private puckGeos: BufferGeometry[] = [];
  private matW!: MeshPhysicalMaterial;
  private matB!: MeshPhysicalMaterial;
  private blob!: Mesh;
  // previous position snapshot + in-flight checker glides (mover and any hit)
  private prevPts: number[] | null = null;
  private prevBar: [number, number] = [0, 0];
  private moveAnims: { mesh: Mesh; from: Vector3; to: Vector3; start: number }[] = [];
  private mySeat = 0;

  constructor(canvas: HTMLCanvasElement, width: number) {
    this.reduceMotion =
      globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.scene.background = new Color("#0d1024");
    const params = defaultGfxParams();
    this.tier = params.tier;

    // Перспективна камера, като погледа на седнал играч: ~30° FOV, ~51° над масата;
    // fitCamera я отдръпва точно толкова, че кутията да се събере в кадъра.
    this.camera = new PerspectiveCamera(28, 1 / SCENE_RATIO, 1, 300);
    const corners: Vector3[] = [];
    for (const sx of [-1, 1])
      for (const sy of [-0.8, 0.5])
        for (const sz of [-1, 1]) corners.push(new Vector3((sx * WO) / 2, sy, (sz * DO) / 2));
    fitCamera(this.camera, new Vector3(0, 0, 0.2), new Vector3(0, 0.85, 0.53), corners, 0.03);

    // IBL (хол със запален огън) е основният пълнеж; няма ambient/hemisphere.
    // Ключова: мека топла, със стегната сянка. Втора — слаб топъл отскок от огъня отзад.
    const key = new DirectionalLight(0xffe2b8, 2.7);
    key.position.set(-6, 15, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 4;
    const sc = key.shadow.camera;
    const R = Math.hypot(WO / 2, DO / 2) + 1;
    sc.left = -R;
    sc.right = R;
    sc.top = R;
    sc.bottom = -R;
    sc.near = 1;
    sc.far = 50;
    this.scene.add(key);
    const bounce = new DirectionalLight(0xff9a5a, 0.4);
    bounce.position.set(8, 4, -9);
    this.scene.add(bounce);

    this.scene.add(this.checkerLayer, this.hiLayer);
    params.environment = 1.15;
    params.exposure = 1.1;
    this.build();
    // 1.35/0.06 (portal-wide tuning): the ivory checkers/points under the key cross the
    // default 1.3 threshold and halo.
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

  /** Per-frame hook from RenderCore: dice tumble + checker glides. */
  private frame(): boolean {
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(now - this.lastFrame, 50) : 16;
    this.lastFrame = now;
    let active = false;

    if (this.diceAnim) {
      active = true;
      const t = (now - this.diceAnim.start) / DICE_MS;
      if (t >= 1) {
        this.dice.forEach((d, n) => this.diceAnim!.to[n] && d.rotation.copy(this.diceAnim!.to[n]!));
        this.diceAnim = null;
        this.dice.forEach((d, n) => this.placeDieShadow(n, d.position.y));
      } else {
        const spin = t < 0.7;
        this.dice.forEach((d, n) => {
          const to = this.diceAnim!.to[n];
          if (!to) return;
          if (spin) {
            d.rotation.x += (0.5 + n * 0.12) * (dt / 16);
            d.rotation.y += (0.62 - n * 0.1) * (dt / 16);
          } else {
            d.rotation.x += (to.x - d.rotation.x) * 0.25;
            d.rotation.y += (to.y - d.rotation.y) * 0.25;
            d.rotation.z += (to.z - d.rotation.z) * 0.25;
          }
          d.position.y = DICE_Y + Math.abs(Math.sin(t * Math.PI * 3)) * 0.4 * (1 - t);
          this.placeDieShadow(n, d.position.y);
        });
      }
    }

    if (this.moveAnims.length > 0) {
      active = true;
      this.moveAnims = this.moveAnims.filter((a) => {
        const t = (now - a.start) / GLIDE_MS;
        if (t >= 1) {
          a.mesh.position.copy(a.to);
          return false;
        }
        a.mesh.position.lerpVectors(a.from, a.to, easeInOut(t));
        a.mesh.position.y += Math.sin(Math.PI * t) * 0.7; // arc over the board
        return true;
      });
    }
    return active;
  }

  private placeDieShadow(n: number, y: number): void {
    const s = this.diceShadow[n];
    const d = this.dice[n];
    if (!s || !d) return;
    s.position.set(d.position.x, BAR_TOP + 0.004, d.position.z);
    s.visible = d.visible;
    const lift = Math.max(0, y - DICE_Y);
    s.scale.setScalar(1 + lift * 0.9);
    (s.material as { opacity: number }).opacity = Math.max(0.1, 0.5 - lift * 0.6);
  }

  private build(): void {
    const ready = () => this.core.invalidate();
    const high = this.tier !== "low";

    // ── орех: основа, предни/задни страници, странични стени (всяка с подходящи повторки) ──
    const wood = (repeat: [number, number], rotate = false) => {
      const m = new MeshStandardMaterial({
        color: new Color("#5a3a22"),
        roughness: 0.55,
        metalness: 0.02,
      });
      upgradeMaterial(m, "walnut", {
        repeat,
        albedo: true,
        color: "#ffffff",
        roughness: 0.82,
        normalScale: 0.9,
        rotate,
        onReady: ready,
      });
      return m;
    };
    const woodBase = wood([6, 3]);
    const woodRail = wood([5, 1]);
    const woodSide = wood([1, 4], true);
    const woodBar = wood([1, 5], true);
    const woodSmall = wood([1, 1]);

    const base = new Mesh(new RoundedBoxGeometry(WO, 0.8, DO, 2, 0.1), woodBase);
    base.position.y = -0.4;
    base.castShadow = true;
    base.receiveShadow = true;
    this.scene.add(base);

    const rail = (
      geo: BufferGeometry,
      mat: MeshStandardMaterial,
      x: number,
      y: number,
      z: number,
    ) => {
      const m = new Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    const railGeo = new RoundedBoxGeometry(WO, RAIL_TOP, RAIL, 2, 0.08);
    rail(railGeo, woodRail, 0, RAIL_TOP / 2, DO / 2 - RAIL / 2);
    rail(railGeo, woodRail, 0, RAIL_TOP / 2, -(DO / 2 - RAIL / 2));
    const wallGeo = new RoundedBoxGeometry(
      SIDE - TRAY_X0 + HALF + BARW / 2 - 0.2 - TRAY_W + 0.0,
      RAIL_TOP,
      D,
      2,
      0.07,
    );
    void wallGeo;
    for (const sx of [-1, 1]) {
      // външна стена на подноса и вътрешен разделител към игралното поле
      const outerW = 0.3;
      rail(
        new RoundedBoxGeometry(outerW, RAIL_TOP, D, 2, 0.07),
        woodSide,
        sx * (WO / 2 - outerW / 2),
        RAIL_TOP / 2,
        0,
      );
      rail(
        new RoundedBoxGeometry(0.2, RAIL_TOP - 0.04, D, 2, 0.05),
        woodSide,
        sx * (HALF + BARW / 2 + 0.1),
        (RAIL_TOP - 0.04) / 2,
        0,
      );
      // среден разделител между двата поднаса
      rail(
        new RoundedBoxGeometry(TRAY_W + 0.1, RAIL_TOP - 0.1, 0.2, 2, 0.05),
        woodSmall,
        sx * (TRAY_X0 + TRAY_W / 2),
        (RAIL_TOP - 0.1) / 2,
        0,
      );
    }

    // ── игрална повърхност: кожа с релеф (цвят от материала, картата е неутрална) ──
    const bedMat = new MeshStandardMaterial({ color: new Color("#2b5a3e"), roughness: 0.8 });
    upgradeMaterial(bedMat, "leather", {
      repeat: [12, 7],
      normalScale: 1.0,
      roughness: 0.92,
      ao: 0.5,
      onReady: ready,
    });
    const bed = new Mesh(new BoxGeometry(W, 0.16, D), bedMat);
    bed.position.y = BED_TOP - 0.08;
    bed.receiveShadow = true;
    this.scene.add(bed);

    // подноси: тъмна кожа, в тон със слонова кост/абанос за контраст
    const trayMat = new MeshStandardMaterial({ color: new Color("#4a3424"), roughness: 0.85 });
    upgradeMaterial(trayMat, "leather", {
      repeat: [2, 8],
      normalScale: 1.0,
      roughness: 0.95,
      ao: 0.6,
      onReady: ready,
    });
    for (const sx of [-1, 1]) {
      const floor = new Mesh(new BoxGeometry(TRAY_W, 0.16, D), trayMat);
      floor.position.set(sx * (TRAY_X0 + TRAY_W / 2), BED_TOP - 0.08, 0);
      floor.receiveShadow = true;
      this.scene.add(floor);
    }

    // ── централна лайсна — шарнирът на кутията ──
    const bar = new Mesh(new RoundedBoxGeometry(BARW, BAR_TOP, D, 2, 0.1), woodBar);
    bar.position.y = BAR_TOP / 2;
    bar.castShadow = true;
    bar.receiveShadow = true;
    this.scene.add(bar);

    // ── месинг: ъгли, панти, закопчалка и жичен кант по полетата — един drawcall ──
    const brass = new MeshPhysicalMaterial({
      color: new Color("#d9b25f"),
      metalness: 0.95,
      roughness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.25,
    });
    upgradeMaterial(brass, "brass", { repeat: [1, 1], metalness: true, ao: 0.4, onReady: ready });
    const parts: BufferGeometry[] = [];
    const plate = (w: number, h: number, d: number, x: number, y: number, z: number) =>
      parts.push(
        bake(new RoundedBoxGeometry(w, h, d, 1, Math.min(0.02, h / 2 - 0.001)), at(x, y, z)),
      );
    const screw = (x: number, y: number, z: number, axis: "y" | "x" | "z" = "y") =>
      parts.push(
        bake(
          new CylinderGeometry(0.045, 0.045, 0.03, 10),
          at(x, y, z, axis === "z" ? Math.PI / 2 : 0, 0, axis === "x" ? Math.PI / 2 : 0),
        ),
      );
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * (WO / 2 - 0.45 + 0.02);
        const cz = sz * (DO / 2 - 0.45 + 0.02);
        plate(0.9, 0.05, 0.9, cx, RAIL_TOP + 0.02, cz);
        plate(0.05, 0.5, 0.9, sx * (WO / 2 + 0.02), 0.1, cz);
        plate(0.9, 0.5, 0.05, cx, 0.1, sz * (DO / 2 + 0.02));
        screw(cx, RAIL_TOP + 0.06, cz);
      }
      // панта на лайсната (над предната/задната страница)
      const hz = sx * (D / 2 + RAIL / 2 - 0.05);
      plate(BARW * 0.8, 0.03, 1.5, 0, BAR_TOP + 0.015, hz);
      parts.push(
        bake(
          new CylinderGeometry(0.065, 0.065, 1.5, 14),
          at(0, BAR_TOP + 0.05, hz, Math.PI / 2, 0, 0),
        ),
      );
      for (const dx of [-0.38, 0.38])
        for (const dz of [-0.5, 0.5]) screw(dx, BAR_TOP + 0.04, hz + dz);
    }
    // закопчалка на предната стена
    plate(1.0, 0.5, 0.05, 0, 0.12, DO / 2 + 0.025);
    plate(0.34, 0.2, 0.06, 0, 0.0, DO / 2 + 0.05);
    for (const dx of [-0.38, 0.38]) screw(dx, 0.12, DO / 2 + 0.06, "z");
    // жичен кант около двете половини
    for (const sx of [-1, 1]) {
      const cx = sx * (BARW / 2 + HALF / 2);
      const hw = HALF / 2 - 0.04;
      const hd = D / 2 - 0.04;
      plate(2 * hw, 0.014, 0.035, cx, BED_TOP + 0.007, -hd);
      plate(2 * hw, 0.014, 0.035, cx, BED_TOP + 0.007, hd);
      plate(0.035, 0.014, 2 * hd, cx - hw, BED_TOP + 0.007, 0);
      plate(0.035, 0.014, 2 * hd, cx + hw, BED_TOP + 0.007, 0);
    }
    const brassMesh = new Mesh(mergeGeometries(parts, false)!, brass);
    brassMesh.castShadow = true;
    brassMesh.receiveShadow = true;
    this.scene.add(brassMesh);
    parts.forEach((p) => p.dispose());

    // ── 24 инкрустирани фурнира: клен и волска кожа; жичен кант от абанос (не на low) ──
    const tri = (grow: number) => {
      const s = new Shape();
      s.moveTo(-PW / 2 + 0.05 - grow, 0);
      s.lineTo(PW / 2 - 0.05 + grow, 0);
      s.lineTo(0, PLEN * 0.92 + grow * 1.4);
      s.lineTo(-PW / 2 + 0.05 - grow, 0);
      return s;
    };
    const mapleGeos: BufferGeometry[] = [];
    const oxGeos: BufferGeometry[] = [];
    const lineGeos: BufferGeometry[] = [];
    for (let i = 0; i < 24; i++) {
      const p = place(i);
      const baseZ = p.top ? -(D / 2 - 0.1) : D / 2 - 0.1;
      const m = at(p.x, BED_TOP - 0.005, baseZ, -Math.PI / 2, 0, p.top ? Math.PI : 0);
      const veneer = new ExtrudeGeometry(tri(0), {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.014,
        bevelSegments: 2,
      });
      (i % 2 === 0 ? oxGeos : mapleGeos).push(bake(grainUv(veneer, i + 1), m));
      veneer.dispose();
      if (high) {
        const line = new ExtrudeGeometry(tri(0.05), { depth: 0.014, bevelEnabled: false });
        lineGeos.push(
          bake(line, at(p.x, BED_TOP - 0.002, baseZ, -Math.PI / 2, 0, p.top ? Math.PI : 0)),
        );
        line.dispose();
      }
    }
    const mapleMat = new MeshPhysicalMaterial({
      color: new Color("#d6b67f"),
      roughness: 0.5,
      clearcoat: 0.3,
      clearcoatRoughness: 0.35,
    });
    upgradeMaterial(mapleMat, "maple", {
      repeat: [1.4, 1.4],
      albedo: true,
      color: "#e6dac2",
      roughness: 0.8,
      normalScale: 0.7,
      onReady: ready,
    });
    const oxMat = new MeshPhysicalMaterial({
      color: new Color("#6d2226"),
      roughness: 0.6,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    });
    upgradeMaterial(oxMat, "leather", {
      repeat: [1.2, 1.2],
      normalScale: 1.0,
      roughness: 0.9,
      ao: 0.5,
      onReady: ready,
    });
    for (const [geos, mat] of [
      [mapleGeos, mapleMat],
      [oxGeos, oxMat],
    ] as const) {
      const mesh = new Mesh(mergeGeometries(geos, false)!, mat);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      geos.forEach((g) => g.dispose());
    }
    if (lineGeos.length) {
      const ebony = new MeshPhysicalMaterial({
        color: new Color("#1a120d"),
        roughness: 0.5,
        clearcoat: 0.4,
      });
      upgradeMaterial(ebony, "ebony", {
        repeat: [1, 1],
        albedo: true,
        color: "#ffffff",
        roughness: 0.9,
        onReady: ready,
      });
      const mesh = new Mesh(mergeGeometries(lineGeos, false)!, ebony);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      lineGeos.forEach((g) => g.dispose());
    }

    // зони за избор (невидими)
    for (let i = 0; i < 24; i++) {
      const p = place(i);
      const baseZ = p.top ? -(D / 2 - 0.1) : D / 2 - 0.1;
      const hit = new Mesh(
        new BoxGeometry(PW, 0.4, PLEN),
        new MeshStandardMaterial({ visible: false }),
      );
      hit.position.set(p.x, 0.2, baseZ + (p.top ? PLEN / 2 : -PLEN / 2));
      hit.userData.pid = i;
      this.scene.add(hit);
      this.hitZones.push(hit);
    }
    const barHit = new Mesh(
      new BoxGeometry(BARW, 0.5, D),
      new MeshStandardMaterial({ visible: false }),
    );
    barHit.position.set(0, 0.25, 0);
    barHit.userData.pid = "BAR";
    this.scene.add(barHit);
    this.hitZones.push(barHit);
    for (const side of [0, 1] as const) {
      const { x, z } = this.trayCentre(side);
      const offHit = new Mesh(
        new BoxGeometry(TRAY_W * 1.3, 0.8, PLEN),
        new MeshStandardMaterial({ visible: false }),
      );
      offHit.position.set(x, 0.3, z);
      offHit.userData.pid = "OFF";
      this.scene.add(offHit);
      this.hitZones.push(offHit);
    }

    // ── земя: меки сенки на масата (само mid/high; low е с блоб) ──
    if (high) {
      const ground = new Mesh(new PlaneGeometry(80, 50), new ShadowMaterial({ opacity: 0.5 }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.8;
      ground.receiveShadow = true;
      this.scene.add(ground);
    }
    const under = contactShadow(1, 0.55);
    under.scale.set(WO / 2 + 0.7, DO / 2 + 0.7, 1);
    under.position.y = -0.79;
    this.scene.add(under);

    // ── споделени ресурси на пуловете ──
    const detailed = this.tier === "high";
    const g0 = puckGeometry(detailed);
    this.puckGeos = [g0, ...[1, 2, 3].map((s) => grainUv(g0, s * 3.7))];
    this.matW = new MeshPhysicalMaterial({
      color: new Color("#e9dfc6"),
      roughness: 0.4,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
    });
    upgradeMaterial(this.matW, "ivory", {
      repeat: [2, 2],
      albedo: true,
      color: "#ffffff",
      roughness: 0.85,
      normalScale: 0.5,
      onReady: ready,
    });
    this.matB = new MeshPhysicalMaterial({
      color: new Color("#1a1511"),
      roughness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    upgradeMaterial(this.matB, "ebony", {
      repeat: [2, 2],
      albedo: true,
      color: "#ffffff",
      roughness: 0.8,
      normalScale: 0.5,
      onReady: ready,
    });
    this.blob = contactShadow(PW * 0.55, 0.32);
  }

  /** Centre of a seat's bear-off tray (0 = white, bottom-right; 1 = black, top-right). */
  private trayCentre(side: 0 | 1): { x: number; z: number } {
    return { x: TRAY_X0 + TRAY_W / 2, z: (side === 0 ? 1 : -1) * (PLEN / 2 + 0.05) };
  }

  /** Пирамида от пулове: 4 на пода, после 3, 2, 1 (всеки следващ слой седи между долните). */
  private checkerPos(i: number, k: number, _count: number): [number, number, number] {
    const p = place(i);
    const startZ = p.top ? -(D / 2 - 0.1 - PR) : D / 2 - 0.1 - PR;
    const dir = p.top ? 1 : -1;
    const step = PR * 2.03;
    let layer = 0;
    let idx = k;
    let n = 4;
    while (idx >= n && n > 1) {
      idx -= n;
      layer++;
      n--;
    }
    let extra = 0; // над 10 пула — стълбица върху върха
    if (idx >= n) {
      extra = idx;
      idx = 0;
    }
    const y = PT + PH / 2 + 0.004 + (layer + extra) * PH;
    return [p.x, y, startZ + dir * (layer * 0.5 + idx) * step];
  }

  private barPos(side: number, k: number): [number, number, number] {
    return [0, BAR_TOP + PH / 2 + 0.004 + k * (PH + 0.004), (side === 0 ? -1 : 1) * (1 + k * 0.42)];
  }

  setState(
    state: BgState,
    mySeat: number,
    highlight?: { from: Set<PointId>; targets: Set<number | "OFF"> },
  ): void {
    this.mySeat = mySeat;
    // слоят се презарежда при всяко състояние (≤30 мрежи, ресурсите са общи → без dispose)
    this.checkerLayer.clear();
    const variant = (i: number, k: number) => this.puckGeos[(i * 7 + k * 3) & 3]!;
    const makePuck = (
      geo: BufferGeometry,
      mat: MeshPhysicalMaterial,
      withBlob: number | null,
    ): Mesh => {
      const c = new Mesh(geo, mat);
      c.castShadow = true;
      c.receiveShadow = true;
      if (withBlob !== null) {
        const ground = this.blob.clone();
        ground.position.y = PT + 0.003 - withBlob;
        c.add(ground);
      }
      this.checkerLayer.add(c);
      return c;
    };

    const tops = new Map<number, Mesh>(); // topmost checker per point (glide targets)
    const barTops: (Mesh | null)[] = [null, null];
    for (let i = 0; i < 24; i++) {
      const v = state.points[i] ?? 0;
      if (v === 0) continue;
      const count = Math.abs(v);
      const mat = v > 0 ? this.matW : this.matB;
      for (let k = 0; k < count; k++) {
        const [x, y, z] = this.checkerPos(i, k, count);
        const c = makePuck(variant(i, k), mat, k < 4 ? y : null);
        c.position.set(x, y, z);
        if (k === count - 1) tops.set(i, c);
      }
    }
    // bar checkers (на лайсната, на леко припокриваща се стълбица)
    const bars: [number, MeshPhysicalMaterial][] = [
      [state.bar[0], this.matW],
      [state.bar[1], this.matB],
    ];
    bars.forEach(([n, mat], side) => {
      for (let k = 0; k < n; k++) {
        const c = makePuck(this.puckGeos[0]!, mat, null);
        c.position.set(...this.barPos(side, k));
        if (k === n - 1) barTops[side] = c;
      }
    });
    // borne-off checkers: плоски купчини по пет във всеки поднос
    const offs: [number, MeshPhysicalMaterial][] = [
      [state.off[0], this.matW],
      [state.off[1], this.matB],
    ];
    offs.forEach(([n, mat], side) => {
      const { x, z } = this.trayCentre(side as 0 | 1);
      const zDir = side === 0 ? 1 : -1;
      const zStart = z + zDir * (PLEN * 0.46 - PW * 0.45);
      for (let k = 0; k < n; k++) {
        const stack = Math.floor(k / 5);
        const level = k % 5;
        const c = makePuck(this.puckGeos[k & 3]!, mat, null);
        c.position.set(
          x,
          BED_TOP + PH / 2 + 0.004 + level * (PH + 0.004),
          zStart - zDir * stack * (PW * 0.9 + 0.1),
        );
      }
    });

    // Glide the moved checker (and a hit blot heading to the bar) from where it
    // stood to where it landed — the layer rebuild alone teleports everything.
    this.moveAnims = [];
    if (this.prevPts && !this.reduceMotion) {
      const cnt = (v: number, side: number) => (side === 0 ? Math.max(v, 0) : Math.max(-v, 0));
      for (const side of [0, 1] as const) {
        const srcs: number[] = [];
        const dsts: number[] = [];
        for (let i = 0; i < 24; i++) {
          const before = cnt(this.prevPts[i] ?? 0, side);
          const after = cnt(state.points[i] ?? 0, side);
          if (after > before) dsts.push(i);
          if (after < before) srcs.push(i);
        }
        const barDelta = state.bar[side] - this.prevBar[side];
        // ordinary move / bar re-entry → glide the top checker at the target
        if (dsts.length === 1) {
          const mesh = tops.get(dsts[0]!);
          let from: Vector3 | null = null;
          if (srcs.length === 1) {
            const n = cnt(this.prevPts[srcs[0]!] ?? 0, side);
            from = new Vector3(...this.checkerPos(srcs[0]!, n - 1, n));
          } else if (barDelta < 0) {
            from = new Vector3(...this.barPos(side, this.prevBar[side] - 1));
          }
          if (mesh && from) {
            this.moveAnims.push({
              mesh,
              from,
              to: mesh.position.clone(),
              start: performance.now(),
            });
            mesh.position.copy(from);
          }
        }
        // hit blot → glide it from its point onto the bar
        if (barDelta > 0 && srcs.length === 1 && dsts.length === 0) {
          const mesh = barTops[side];
          const n = cnt(this.prevPts[srcs[0]!] ?? 0, side);
          if (mesh) {
            const from = new Vector3(...this.checkerPos(srcs[0]!, n - 1, n));
            this.moveAnims.push({
              mesh,
              from,
              to: mesh.position.clone(),
              start: performance.now(),
            });
            mesh.position.copy(from);
          }
        }
      }
    }
    this.prevPts = state.points.slice();
    this.prevBar = [state.bar[0], state.bar[1]];

    // highlights (movable origins + targets; "OFF" glows the mover's tray)
    disposeObject(this.hiLayer);
    this.hiLayer.clear();
    if (highlight) {
      for (const pid of highlight.from)
        if (typeof pid === "number") this.addHighlight(pid, "#e8c531");
      for (const tg of highlight.targets) {
        if (tg === "OFF") this.addTrayHighlight(mySeat === 1 ? 1 : 0);
        else this.addHighlight(tg, "#3ad07a");
      }
    }

    this.syncDice(state.remaining.length ? state.remaining : state.dice);
    this.core.invalidate();
  }

  /** Glow the bear-off tray when bearing off is a legal landing. */
  private addTrayHighlight(side: 0 | 1): void {
    const { x, z } = this.trayCentre(side);
    const glow = new Mesh(
      new BoxGeometry(TRAY_W * 0.94, 0.05, PLEN * 0.9),
      new MeshStandardMaterial({
        color: new Color("#3ad07a"),
        emissive: new Color("#3ad07a"),
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.3,
      }),
    );
    glow.position.set(x, BED_TOP + 0.04, z);
    this.hiLayer.add(glow);
  }

  private addHighlight(i: number, color: string): void {
    if (i < 0 || i > 23) return; // guard: only real points glow (OFF handled above)
    const p = place(i);
    const ring = new Mesh(
      new BoxGeometry(PW * 0.94, 0.05, PLEN * 0.9),
      new MeshStandardMaterial({
        color: new Color(color),
        emissive: new Color(color),
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.3,
      }),
    );
    const baseZ = p.top ? -(D / 2 - 0.1) : D / 2 - 0.1;
    // над инкрустираните полета, за да остане светенето ясно видимо
    ring.position.set(p.x, PT + 0.03, baseZ + (p.top ? PLEN / 2 : -PLEN / 2) * 0.9);
    this.hiLayer.add(ring);
  }

  private syncDice(values: number[]): void {
    if (!values.length) {
      this.dice.forEach((d) => (d.visible = false));
      this.diceShadow.forEach((s) => (s.visible = false));
      this.prevDice = "";
      return;
    }
    while (this.dice.length < 2) {
      const die = makeDie();
      this.scene.add(die);
      this.dice.push(die);
      const sh = contactShadow(DIE_SIZE * 0.78, 0.5);
      this.scene.add(sh);
      this.diceShadow.push(sh);
    }
    this.dice.forEach((d, n) => {
      d.visible = n < values.length;
      // на лайсната, в колона по нея
      d.position.set(0, DICE_Y, (n - (values.length - 1) / 2) * 1.3);
      this.placeDieShadow(n, DICE_Y);
    });
    const key = values.join(",");
    if (key !== this.prevDice) {
      this.prevDice = key;
      // всеки зар се завърта различно (~26°/-18°): иначе кубовете са „домино“ от две стени
      const yawed = (v: number, yaw: number): Euler => {
        const q = new Quaternion()
          .setFromEuler(faceUp(v))
          .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw));
        return new Euler().setFromQuaternion(q);
      };
      const to = values.map((v, n) => yawed(v, n === 0 ? 0.45 : -0.32)) as [Euler, Euler];
      if (this.reduceMotion) this.dice.forEach((d, n) => to[n] && d.rotation.copy(to[n]!));
      else
        this.diceAnim = {
          start: performance.now(),
          from: [this.dice[0]!.rotation.clone(), this.dice[1]!.rotation.clone()],
          to,
        };
    }
  }

  /** Raycast a screen point to a board point id (or null). */
  pick(clientX: number, clientY: number, rect: DOMRect): PointId | null {
    this.ray.setFromCamera(clientToNdc(clientX, clientY, rect), this.camera);
    const hit = this.ray.intersectObjects(this.hitZones, false)[0];
    return hit ? (hit.object.userData.pid as PointId) : null;
  }

  /** Тестова кука (board/e2eHook): client координати на зоната за клик на
   *  точка 0..23, на бара или на МОЯ поднос за изнасяне ("OFF"). */
  screenPoint(pid: PointId, rect: DOMRect): { x: number; y: number } | null {
    const zone =
      pid === "OFF"
        ? this.hitZones.find(
            (z) =>
              z.userData.pid === "OFF" && Math.sign(z.position.z) === (this.mySeat === 1 ? -1 : 1),
          )
        : this.hitZones.find((z) => z.userData.pid === pid);
    if (!zone) return null;
    const box = (zone.geometry as BoxGeometry).parameters;
    // Центърът на горната стена — там лъчът от камерата влиза първо в зоната.
    return worldToClient(
      new Vector3(zone.position.x, zone.position.y + box.height / 2, zone.position.z),
      this.camera,
      rect,
    );
  }

  resize(width: number): void {
    this.core.setSize(width);
  }

  destroy(): void {
    this.core.dispose();
    // споделените ресурси на пуловете не са в сцената — освобождават се чрез временна група
    const holder = new Group();
    holder.add(new Mesh(this.puckGeos[0], this.matW), new Mesh(this.puckGeos[1], this.matB));
    this.puckGeos.slice(2).forEach((g) => g.dispose());
    disposeObject(holder);
    disposeObject(this.scene);
  }
}
