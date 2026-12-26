/**
 * Фотореалистичен зар за таблата и лудото: куб със заоблени ръбове (RoundedBoxGeometry от
 * three/examples — без нови зависимости) и ИЗДЪЛБАНИ точки. Точките са вдлъбнатина в normal
 * картата (купа с мек ръб) плюс потъмнен албедо кръг, така че светлината реално „влиза“ в
 * тях. Картите се чертаят веднъж на 2D платно (кеш по цвят) и се споделят между зарове.
 *
 * Ползва се и от `ludo/` — когато се наложи трета игра, мястото му е в `gl/`.
 */
import { CanvasTexture, Mesh, MeshPhysicalMaterial, SRGBColorSpace, Vector2 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DICE_FACE_ORDER } from "./helpers.js";

/** Ръб на зара (световни единици). */
export const DIE_SIZE = 0.86;
const RADIUS = 0.11;
const TEX = 256;

/** Подредба на точките като отместване от центъра на лицето в световни единици. */
const G = 0.215;
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-G, -G],
    [G, G],
  ],
  3: [
    [-G, -G],
    [0, 0],
    [G, G],
  ],
  4: [
    [-G, -G],
    [G, -G],
    [-G, G],
    [G, G],
  ],
  5: [
    [-G, -G],
    [G, -G],
    [0, 0],
    [-G, G],
    [G, G],
  ],
  6: [
    [-G, -G],
    [G, -G],
    [-G, 0],
    [G, 0],
    [-G, G],
    [G, G],
  ],
};

/** RoundedBoxGeometry дава на плоската част [a, 1-a] от UV-то (а = дял на дъгите). */
const ARC = (2 * Math.PI * RADIUS) / 4;
const CENTER = DIE_SIZE - 2 * RADIUS;
const ARC_UV = (0.5 * ARC) / (ARC + CENTER);
const UV_PER_UNIT = (1 - 2 * ARC_UV) / CENTER;
const PIP_R = 0.078; // радиус на точката (свят)

export interface DieLook {
  /** Тон на тялото (слонова кост). */
  body: string;
  /** Тон на точките. */
  pip: string;
}

export const BONE_DIE: DieLook = { body: "#efe5cc", pip: "#17120e" };

interface FaceCanvas {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
}
const cache = new Map<string, FaceCanvas[]>();

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function drawFace(value: number, look: DieLook): FaceCanvas {
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = TEX;
    return c;
  };
  const albedo = mk();
  const normal = mk();
  const actx = albedo.getContext("2d")!;
  const nctx = normal.getContext("2d")!;

  // тяло: мека гама + фини петънца (костта не е еднороден цвят)
  actx.fillStyle = look.body;
  actx.fillRect(0, 0, TEX, TEX);
  const img = actx.getImageData(0, 0, TEX, TEX);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const n = (hash(x * 0.18, y * 0.18) - 0.5) * 14 + (hash(x * 1.7, y * 1.3) - 0.5) * 7;
      const i = (y * TEX + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n * 0.85));
    }
  }
  actx.putImageData(img, 0, 0);

  // точки: тъмно оцветяване с мек ръб (боя в дупката)
  const pr = PIP_R * UV_PER_UNIT * TEX;
  const pips = PIPS[value]!.map(
    ([dx, dy]) => [TEX / 2 + dx * UV_PER_UNIT * TEX, TEX / 2 + dy * UV_PER_UNIT * TEX] as const,
  );
  for (const [cx, cy] of pips) {
    const g = actx.createRadialGradient(cx, cy, pr * 0.2, cx, cy, pr * 1.08);
    g.addColorStop(0, look.pip);
    g.addColorStop(0.86, look.pip);
    g.addColorStop(1, "rgba(0,0,0,0)");
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(cx, cy, pr * 1.08, 0, Math.PI * 2);
    actx.fill();
  }

  // normal карта: сферична купа с мек преход към равното
  const nimg = nctx.createImageData(TEX, TEX);
  const depth = 0.55; // силата на наклона
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      let nx = 0;
      let ny = 0;
      for (const [cx, cy] of pips) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d < pr) {
          // h = -(1 - (d/R)^2) → dh/dx = 2 x / R^2; гладко избледняване при ръба
          const k = (2 / pr) * Math.max(0, 1 - Math.max(0, (d / pr - 0.82) / 0.18));
          nx += (dx / pr) * k * depth;
          ny += (dy / pr) * k * depth;
        }
      }
      const len = Math.hypot(nx, ny, 1);
      const i = (y * TEX + x) * 4;
      // Вдлъбнатина: нормалата на стената сочи към центъра на точката, т.е. срещу
      // наклона dh (иначе точката свети като куполче). Платното е с flipY, затова
      // +v в текстурата е нагоре по екрана: n = (−dh/dx, +dh/dy_изобр.).
      nimg.data[i] = (-nx / len) * 127.5 + 127.5;
      nimg.data[i + 1] = (ny / len) * 127.5 + 127.5;
      nimg.data[i + 2] = (1 / len) * 127.5 + 127.5;
      nimg.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  return { albedo, normal };
}

function faces(look: DieLook): FaceCanvas[] {
  const key = `${look.body}|${look.pip}`;
  let f = cache.get(key);
  if (!f) {
    f = [1, 2, 3, 4, 5, 6].map((v) => drawFace(v, look));
    cache.set(key, f);
  }
  return f;
}

/** Зар от слонова кост със заоблени ръбове и издълбани точки (6 материала по реда на BoxGeometry). */
export function makeDie(look: DieLook = BONE_DIE): Mesh {
  const f = faces(look);
  const mats = DICE_FACE_ORDER.map((idx) => {
    const albedo = new CanvasTexture(f[idx]!.albedo);
    albedo.colorSpace = SRGBColorSpace;
    albedo.anisotropy = 8;
    const normal = new CanvasTexture(f[idx]!.normal);
    normal.anisotropy = 8;
    return new MeshPhysicalMaterial({
      map: albedo,
      normalMap: normal,
      normalScale: new Vector2(1, 1),
      roughness: 0.34,
      metalness: 0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });
  });
  const die = new Mesh(new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, RADIUS), mats);
  die.castShadow = true;
  return die;
}
