/**
 * 3D cue-table renderer (three.js, on the shared RenderCore). Билярдна зала:
 * три лампи над масата (прожектори с меки сенки), турнирно камгарно сукно
 * (`worsted`), лакирана рамка с фаска и седефени ромбове, бордове с нос,
 * кожени джобове с месингови/хромирани плочки и топки от фенолна смола с
 * отражение на лампите. IBL (отраженията) е процедурната зала от `tableEnv`,
 * ACES и пост-стекът идват от RenderCore.
 *
 * Публичното API е непроменено, за да работят React слоят (CueTableGL), играта
 * (CueView) и демото (glDemo):
 *   create() · canvasHeight · resize() · toWorld() · render() · addSink() ·
 *   poseDrop() · destroy()
 * Всички координати, които вика/получава извикващият, са в единици на сукното
 * (x ∈ [0, TABLE.w], y ∈ [0, TABLE.h]); вътре те се нанасят върху равнината XZ.
 *
 * Цената по класове (core.params.tier): low — една лампа със сянка, без контактни
 * сенки и с по-малко сегменти на сферите (както преди); mid — три лампи, една
 * хвърля сянка; high — три сенки, по-детайлни топки и седеф с преливане.
 */
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  type PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  Shape,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import { TABLE, type CueVariant } from "@aso/shared";
import { upgradeMaterial } from "../gl/baked.js";
import type { QualityTier } from "../gl/gfxRegistry.js";
import { clothNormal, disposeObject, woodNormal, woodTexture } from "../gl/helpers.js";
import { RenderCore } from "../gl/render.js";
import { ballTexture } from "./ballArt.js";
import { ballColor, isStripe } from "./cueColors.js";
import { clothColor, markingsTexture, railClothColor } from "./clothArt.js";
import { makeCueCamera, RAIL, SCENE_RATIO } from "./cueCamera.js";
import { addLampReflection } from "./lampSpec.js";
import { LAMP_H, LAMP_X, lampEnvironment } from "./tableEnv.js";
import { CAP_M, CAP_TOP, cushionGeometry, frameGeometry, pocketSpecs } from "./tableGeo.js";

export interface SceneBall {
  id: number;
  x: number;
  y: number;
}
export interface CueScene {
  variant: CueVariant;
  cloth: { a: string; b: string };
  balls: SceneBall[];
  /** Aim ray from the cue ball, in world coords. */
  aim?: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Translucent ball-in-hand preview. */
  ghost?: { x: number; y: number } | null;
  /** 8-ball: обявеният за осмицата джоб — светещ пръстен около него. */
  called?: { x: number; y: number } | null;
}

const R = TABLE.ballR;

/** Дървото на рамката по вид игра: орех, абанос (девятка), махагонов орех (снукър). */
const FRAME: Record<CueVariant, { set: "walnut" | "ebony"; tint: string }> = {
  EIGHTBALL: { set: "walnut", tint: "#f2d2b4" },
  NINEBALL: { set: "ebony", tint: "#ffffff" },
  SNOOKER: { set: "walnut", tint: "#e59a7c" },
};

/* world (felt) coords → scene XZ (felt centred on the origin, +Y up) */
const wx = (x: number): number => x - TABLE.w / 2;
const wz = (y: number): number => y - TABLE.h / 2;

/** Устойчив „случаен“ ъгъл по номера на топката (без Math.random — кадърът е повторяем). */
const spinOf = (id: number): number => (((Math.sin(id * 12.9898) * 43758.5453) % 1) + 1) % 1;

/** Меко затъмнение върху сукното под топката (контактна сянка). */
function contactTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, "rgba(0,0,0,0.85)");
  g.addColorStop(0.45, "rgba(0,0,0,0.38)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/** Тъмната „уста“ на джоба: почти черна в средата, с кожен нюанс към ръба. */
function mouthTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, "#020202");
  g.addColorStop(0.7, "#060403");
  g.addColorStop(1, "#1d120c");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface BallNode {
  mesh: Mesh;
  kind: string;
  shadow: Mesh | null;
}

export class GLTable {
  private core!: RenderCore;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private ray = new Raycaster();
  private aimPlane = new Plane(new Vector3(0, 1, 0), -R); // y = ballR

  private staticLayer = new Group();
  private ballLayer = new Group();
  private fxLayer = new Group();
  private aimGroup = new Group();
  private ghostMesh!: Mesh;
  private calledMesh!: Mesh;
  private ballGeo!: SphereGeometry;
  private contactGeo = new PlaneGeometry(R * 3.4, R * 3.4);
  private contactMat!: MeshBasicMaterial;
  private envTex: DataTexture | null = null;
  private tier: QualityTier = "high";
  private nodes = new Map<number, BallNode>();
  private sinks: { mesh: Mesh; born: number; dur: number; from: Vector3 }[] = [];
  private clothKey = "";
  private fh: number;

  private constructor(cssWidth: number) {
    this.fh = cssWidth / (TABLE.w + 2 * RAIL);
    this.camera = makeCueCamera();
    this.scene.add(this.staticLayer, this.ballLayer, this.fxLayer, this.aimGroup);
  }

  static async create(canvas: HTMLCanvasElement, cssWidth: number): Promise<GLTable> {
    const t = new GLTable(cssWidth);
    t.core = new RenderCore({
      canvas,
      scene: t.scene,
      camera: t.camera,
      width: cssWidth,
      ratio: SCENE_RATIO,
      exposure: 1.0,
      onFrame: (now) => t.frame(now),
    });
    await t.core.ready;
    t.setup();
    return t;
  }

  /** Всичко, което зависи от класа на устройството (core.params.tier) — след `core.ready`. */
  private setup(): void {
    const params = this.core.params;
    this.tier = params.tier;
    const low = this.tier === "low";
    const high = this.tier === "high";

    // Осветление: почти без ambient; светлината идва от лампите над масата.
    this.scene.add(new AmbientLight(0xfff1de, 0.07));
    const lamps = low ? [0] : [...LAMP_X];
    lamps.forEach((lx, i) => {
      const lamp = new SpotLight(0xffe8c6, low ? 11 : 5.6, 0, low ? 0.86 : 0.6, 1, 2);
      lamp.position.set(lx, LAMP_H, -0.02);
      lamp.target.position.set(lx, 0, 0);
      // low: единствената лампа хвърля сянка (както преди); mid: само средната; high: и трите
      lamp.castShadow = high || i === (low ? 0 : 1);
      if (lamp.castShadow) {
        lamp.shadow.mapSize.set(params.shadowSize, params.shadowSize);
        lamp.shadow.bias = -0.0003;
        lamp.shadow.normalBias = 0.012;
        lamp.shadow.camera.near = 0.5;
        lamp.shadow.camera.far = 2.4;
      }
      this.scene.add(lamp, lamp.target);
    });

    // Отражения: залата с три абажура вместо замъка на RenderCore.
    this.envTex = lampEnvironment(low ? 256 : 512, low ? 12 : 4);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = (low ? 0.3 : 0.6) * params.environment;

    const seg: [number, number] = high ? [96, 64] : low ? [48, 32] : [64, 40];
    this.ballGeo = new SphereGeometry(R, seg[0], seg[1]);
    this.contactMat = new MeshBasicMaterial({
      map: contactTexture(),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.contactGeo.rotateX(-Math.PI / 2);

    this.ghostMesh = new Mesh(
      this.ballGeo,
      new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 }),
    );
    this.ghostMesh.visible = false;
    this.calledMesh = new Mesh(
      new RingGeometry(TABLE.pocketR * 1.3, TABLE.pocketR * 1.6, 32),
      new MeshBasicMaterial({ color: 0xf2cf7a, transparent: true, opacity: 0.85 }),
    );
    this.calledMesh.rotation.x = -Math.PI / 2;
    this.calledMesh.position.y = 0.004;
    this.calledMesh.visible = false;
    this.scene.add(this.ghostMesh, this.calledMesh);
  }

  get canvasHeight(): number {
    return (TABLE.h + 2 * RAIL) * this.fh;
  }

  resize(cssWidth: number): void {
    this.fh = cssWidth / (TABLE.w + 2 * RAIL);
    this.core.setSize(cssWidth); // aspect is fixed by SCENE_RATIO; no camera change
  }

  /** Canvas CSS pixels → world (felt) coords via a raycast onto the ball plane. */
  toWorld(clientX: number, clientY: number, rect: DOMRect): { x: number; y: number } {
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new Vector3();
    if (!this.ray.ray.intersectPlane(this.aimPlane, hit)) return { x: TABLE.w / 2, y: TABLE.h / 2 };
    return { x: hit.x + TABLE.w / 2, y: hit.z + TABLE.h / 2 };
  }

  /** Inverse of `toWorld`: a felt point on the ball plane → canvas client px. */
  toClient(x: number, y: number, rect: DOMRect): { x: number; y: number } {
    const v = new Vector3(wx(x), R, wz(y)).project(this.camera);
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
    };
  }

  /* ── static table geometry (rebuilt only when cloth/variant changes) ──────── */
  private buildStatic(scene: CueScene): void {
    const key = `${scene.cloth.a}|${scene.cloth.b}|${scene.variant}`;
    if (key === this.clothKey) return;
    this.clothKey = key;
    disposeObject(this.staticLayer);
    this.staticLayer.clear();

    const W = TABLE.w;
    const H = TABLE.h;
    const inval = () => this.core.invalidate();
    const add = (m: Object3D) => this.staticLayer.add(m);
    const shadowed = <T extends Mesh>(m: T, cast = true): T => {
      m.castShadow = cast;
      m.receiveShadow = true;
      return m;
    };
    const snooker = scene.variant === "SNOOKER";

    // ── сукно: камгарно турнирно (worsted), цветът идва от материала ──────────
    const base = clothColor(scene.variant, scene.cloth);
    const clothProps = () =>
      new MeshPhysicalMaterial({
        color: base,
        normalMap: clothNormal(),
        normalScale: new Vector2(0.3, 0.3),
        roughness: 0.96,
        sheen: 0.7,
        sheenColor: base.clone().lerp(new Color(0xffffff), 0.35),
        sheenRoughness: 0.55,
      });
    const feltMat = clothProps();
    upgradeMaterial(feltMat, "worsted", {
      repeat: [10, 5],
      normalScale: 0.5,
      roughness: 1,
      onReady: inval,
    });
    const felt = new Mesh(new BoxGeometry(W, 0.04, H), feltMat);
    felt.position.y = -0.02;
    felt.receiveShadow = true;
    add(felt);

    // печат: точки и линии като тебешир
    const marks = new Mesh(
      new PlaneGeometry(W, H),
      new MeshPhysicalMaterial({
        map: markingsTexture(scene.variant, W, H),
        transparent: true,
        roughness: 0.95,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    marks.rotation.x = -Math.PI / 2;
    marks.position.y = 0.0007;
    marks.receiveShadow = true;
    add(marks);

    // ── джобове: спецификация и дървена рамка с отвори ───────────────────────
    const pockets = pocketSpecs(W, H, TABLE.pocketR * 1.2, TABLE.pocketR * 1.12);
    const wood = FRAME[scene.variant];
    const woodMat = new MeshPhysicalMaterial({
      color: wood.tint,
      map: woodTexture(),
      normalMap: woodNormal(),
      normalScale: new Vector2(0.4, 0.4),
      roughness: 0.55,
      metalness: 0,
      clearcoat: 0.3,
      clearcoatRoughness: 0.5,
    });
    upgradeMaterial(woodMat, wood.set, {
      repeat: [2.2, 2.2],
      albedo: true,
      color: wood.tint,
      roughness: 0.75,
      normalScale: 0.6,
      onReady: inval,
    });
    add(shadowed(new Mesh(frameGeometry(W, H, RAIL, pockets, 0.16), woodMat)));

    // ── бордове: сукно със същия цвят, нос и скосени краища ──────────────────
    const cushMat = clothProps();
    cushMat.color.copy(railClothColor(scene.variant, scene.cloth));
    upgradeMaterial(cushMat, "worsted", {
      repeat: [1, 1],
      normalScale: 0.5,
      roughness: 1,
      onReady: inval,
    });
    const gm = TABLE.pocketR * 1.35;
    const gc = TABLE.pocketR * 1.5;
    const longLen = W / 2 - gc - gm;
    const longC = (gm + W / 2 - gc) / 2;
    for (const [sz, theta] of [
      [1, 0],
      [-1, Math.PI],
    ] as const) {
      for (const sx of [-1, 1])
        add(shadowed(new Mesh(cushionGeometry(longLen, theta, sx * longC, sz * (H / 2)), cushMat)));
    }
    for (const [sx, theta] of [
      [1, Math.PI / 2],
      [-1, -Math.PI / 2],
    ] as const) {
      add(shadowed(new Mesh(cushionGeometry(H - 2 * gc, theta, sx * (W / 2), 0), cushMat)));
    }

    // ── джобове: уста, кожена обшивка и месингови/хромирани плочки ────────────
    const mouthTex = mouthTexture();
    const leatherMat = new MeshPhysicalMaterial({
      color: "#2b160d",
      roughness: 0.55,
      side: DoubleSide,
    });
    upgradeMaterial(leatherMat, "leather", {
      repeat: [3, 1],
      normalScale: 0.8,
      roughness: 0.9,
      onReady: inval,
    });
    const plateMat = snooker
      ? new MeshPhysicalMaterial({ color: 0x8a6a34, roughness: 0.4, metalness: 1 })
      : new MeshPhysicalMaterial({ color: "#a9adb3", roughness: 0.5, metalness: 1 });
    if (snooker)
      upgradeMaterial(plateMat, "brass", {
        repeat: [3, 1],
        metalness: true,
        ao: 0.4,
        onReady: inval,
      });
    for (const p of pockets) {
      const mouth = new Mesh(
        new CircleGeometry(p.rp, 40),
        new MeshBasicMaterial({ map: mouthTex }),
      );
      mouth.rotation.x = -Math.PI / 2;
      mouth.position.set(p.cx, 0.0012, p.cz);
      add(mouth);
      const lining = new Mesh(
        new CylinderGeometry(
          p.rp - 0.002,
          p.rp - 0.002,
          CAP_TOP,
          26,
          1,
          true,
          Math.PI / 2 - p.psi - p.delta,
          2 * p.delta,
        ),
        leatherMat,
      );
      lining.position.set(p.cx, CAP_TOP / 2, p.cz);
      add(lining);
      const plate = new Mesh(
        new RingGeometry(p.rp - 0.001, p.rp + 0.016, 28, 1, -p.psi - p.delta, 2 * p.delta),
        plateMat,
      );
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(p.cx, CAP_TOP + 0.0006, p.cz);
      add(shadowed(plate, false));
    }

    // ── ромбове (diamonds): седеф в дървената капачка, една инстанцирана група ──
    const dShape = new Shape();
    dShape.moveTo(-0.011, 0);
    dShape.lineTo(0, 0.0075);
    dShape.lineTo(0.011, 0);
    dShape.lineTo(0, -0.0075);
    dShape.closePath();
    const dGeo = new ExtrudeGeometry(dShape, {
      depth: 0.002,
      bevelEnabled: true,
      bevelThickness: 0.0007,
      bevelSize: 0.0007,
      bevelSegments: 2,
    });
    dGeo.rotateX(-Math.PI / 2);
    const pearl = new MeshPhysicalMaterial({
      color: "#ece6d6",
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      ...(this.tier === "low" ? {} : { iridescence: 0.7, iridescenceIOR: 1.4 }),
    });
    const du = (CAP_M + RAIL) / 2;
    const spots: [number, number, number][] = [];
    for (const f of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
      spots.push([f, -(H / 2 + du), 0], [f, H / 2 + du, 0]);
    }
    for (const f of [-0.25, 0, 0.25]) {
      spots.push([-(W / 2 + du), f, Math.PI / 2], [W / 2 + du, f, Math.PI / 2]);
    }
    const dia = new InstancedMesh(dGeo, pearl, spots.length);
    const o = new Object3D();
    spots.forEach(([x, z, rot], i) => {
      o.position.set(x, CAP_TOP - 0.0004, z);
      o.rotation.set(0, rot, 0);
      o.updateMatrix();
      dia.setMatrixAt(i, o.matrix);
    });
    add(dia);
  }

  /* ── balls ────────────────────────────────────────────────────────────────── */
  private ballKind(id: number, variant: CueVariant): string {
    if (id === 0) return `cue-${variant === "SNOOKER" ? "s" : "p"}`;
    if (variant === "SNOOKER") return `snk-${ballColor(id, variant)}`;
    if (id === 8) return "eight";
    return `${isStripe(id, variant) ? "stripe" : "solid"}-${id}`;
  }

  private buildBall(id: number, variant: CueVariant): Mesh {
    const pool = variant !== "SNOOKER";
    const texH = this.tier === "high" ? 1024 : this.tier === "mid" ? 512 : 256;
    const mat = new MeshPhysicalMaterial({
      ...(pool
        ? { map: ballTexture(id, variant, texH) }
        : { color: new Color(ballColor(id, variant)) }),
      roughness: 0.2,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      ior: 1.55,
      envMapIntensity: 1,
    });
    if (this.tier !== "low") addLampReflection(mat);
    const mesh = new Mesh(this.ballGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = this.tier === "high";
    // Номерът (диск u=.75, към −Z) е обърнат нагоре към камерата, с лек стабилен завой по номера.
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2 - 0.3);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (spinOf(id) - 0.5) * 1.0);
    mesh.quaternion.copy(turn).multiply(tilt);
    return mesh;
  }

  private disposeNode(entry: BallNode): void {
    this.ballLayer.remove(entry.mesh);
    const m = entry.mesh.material as MeshPhysicalMaterial;
    m.map?.dispose();
    m.dispose();
    if (entry.shadow) this.ballLayer.remove(entry.shadow);
  }

  private renderBalls(scene: CueScene): void {
    const present = new Set<number>();
    for (const b of scene.balls) {
      present.add(b.id);
      const kind = this.ballKind(b.id, scene.variant);
      let entry = this.nodes.get(b.id);
      if (!entry || entry.kind !== kind) {
        if (entry) this.disposeNode(entry);
        const mesh = this.buildBall(b.id, scene.variant);
        this.ballLayer.add(mesh);
        let shadow: Mesh | null = null;
        if (this.tier !== "low") {
          shadow = new Mesh(this.contactGeo, this.contactMat);
          shadow.renderOrder = 1;
          this.ballLayer.add(shadow);
        }
        entry = { mesh, kind, shadow };
        this.nodes.set(b.id, entry);
      }
      entry.mesh.visible = true;
      entry.mesh.position.set(wx(b.x), R, wz(b.y));
      if (entry.shadow) {
        entry.shadow.visible = true;
        entry.shadow.position.set(wx(b.x), 0.0016, wz(b.y));
      }
    }
    for (const [id, entry] of this.nodes) {
      if (present.has(id)) continue;
      entry.mesh.visible = false;
      if (entry.shadow) entry.shadow.visible = false;
    }
  }

  render(scene: CueScene): void {
    this.buildStatic(scene);

    // aim ray — dashed segments laid on the ball plane
    disposeObject(this.aimGroup);
    this.aimGroup.clear();
    if (scene.aim) {
      const { x0, y0, x1, y1 } = scene.aim;
      const ax = wx(x0);
      const az = wz(y0);
      const dx = wx(x1) - ax;
      const dz = wz(y1) - az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const dash = 0.022;
      const dashGeo = new BoxGeometry(dash, 0.002, 0.006);
      const dashMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 });
      const ang = Math.atan2(uz, ux);
      for (let d = R + dash; d < len; d += dash * 2) {
        const seg = new Mesh(dashGeo, dashMat);
        seg.position.set(ax + ux * d, R, az + uz * d);
        seg.rotation.y = -ang;
        this.aimGroup.add(seg);
      }
    }

    // ghost (ball-in-hand preview)
    if (scene.ghost) {
      this.ghostMesh.visible = true;
      this.ghostMesh.position.set(wx(scene.ghost.x), R, wz(scene.ghost.y));
    } else {
      this.ghostMesh.visible = false;
    }

    // обявен джоб (8-ball)
    if (scene.called) {
      this.calledMesh.visible = true;
      this.calledMesh.position.set(wx(scene.called.x), 0.004, wz(scene.called.y));
    } else {
      this.calledMesh.visible = false;
    }

    this.renderBalls(scene);
    // Mark dirty; RenderCore's loop draws it on the next frame. A synchronous
    // render here ran the whole post stack inside React's commit for EVERY
    // re-render (one socket message alone causes several), on top of the
    // loop's own frame — a slow GPU blocked the main thread for seconds, and
    // the player's clock ran while the shot replay lagged.
    this.core.invalidate();
  }

  /* ── potted-ball drop animation (driven by RenderCore's loop) ─────────────── */
  private plainBall(color: string): Mesh {
    const mat = new MeshPhysicalMaterial({
      color: new Color(color),
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      transparent: true,
    });
    if (this.tier !== "low") addLampReflection(mat);
    return new Mesh(this.ballGeo, mat);
  }

  addSink(x: number, y: number, color: string): void {
    const mesh = this.plainBall(color);
    const from = new Vector3(wx(x), R, wz(y));
    mesh.position.copy(from);
    this.fxLayer.add(mesh);
    const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.sinks.push({ mesh, born: performance.now(), dur: reduce ? 1 : 340, from });
    this.core.invalidate();
  }

  /** Per-frame hook from RenderCore: advance any pocket-drop animations. Returns
   *  true while a ball is dropping so the loop renders at full rate (else idles). */
  private frame(now: number): boolean {
    if (this.sinks.length === 0) return false;
    this.sinks = this.sinks.filter((s) => {
      const t = (now - s.born) / s.dur;
      if (t >= 1) {
        this.fxLayer.remove(s.mesh);
        (s.mesh.material as MeshPhysicalMaterial).dispose();
        return false;
      }
      const e = 1 - t;
      s.mesh.scale.setScalar(0.1 + e * 0.9);
      s.mesh.position.set(s.from.x, R - (1 - e) * R * 3, s.from.z); // sink below felt
      (s.mesh.material as MeshPhysicalMaterial).opacity = e;
      return true;
    });
    return true;
  }

  /** Frozen pocket-drop pose (no animation) — used by the demo/screenshot harness. */
  poseDrop(items: { x: number; y: number; color: string; progress: number }[]): void {
    disposeObject(this.fxLayer);
    this.fxLayer.clear();
    for (const it of items) {
      const mesh = this.plainBall(it.color);
      const e = 1 - Math.max(0, Math.min(1, it.progress));
      mesh.position.set(wx(it.x), R - (1 - e) * R * 3, wz(it.y));
      mesh.scale.setScalar(0.1 + e * 0.9);
      (mesh.material as MeshPhysicalMaterial).opacity = e;
      this.fxLayer.add(mesh);
    }
    this.core.render();
  }

  destroy(): void {
    this.core.dispose();
    this.envTex?.dispose();
    // контактните сенки делят геометрия и материал — освобождават се веднъж, не при всяка топка
    for (const e of this.nodes.values()) {
      if (e.shadow) this.ballLayer.remove(e.shadow);
    }
    this.contactGeo.dispose();
    this.contactMat?.map?.dispose();
    this.contactMat?.dispose();
    disposeObject(this.scene);
    this.ballGeo.dispose();
    this.nodes.clear();
  }
}
