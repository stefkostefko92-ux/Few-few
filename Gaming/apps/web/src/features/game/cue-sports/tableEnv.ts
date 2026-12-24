/**
 * Среда за отраженията: тъмна билярдна зала с три правоъгълни абажура над
 * масата. Рисува се еднократно на процесора като HDR еквиректангулярна
 * текстура (половин float) — топките, лакът на дървото и месингът получават
 * ясни правоъгълни отражения на лампите вместо замъглено отражение на замък.
 * Нищо не струва на кадър: three я превръща в PMREM веднъж при първата употреба.
 */
import {
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
} from "three";

/** Височина на лампите над сукното и X на трите абажура (единици на масата). */
export const LAMP_H = 1.25;
export const LAMP_X = [-0.66, 0, 0.66] as const;
/** Половин размери на един абажур (по дължината и по ширината на масата). */
export const SHADE_HW = 0.3;
export const SHADE_HD = 0.19;

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Излъчване (линейно RGB) по посока dir (единична): таван, стени, под, лампи. */
function radiance(dx: number, dy: number, dz: number, lampL: number, out: [number, number, number]): void {
  // зала: почти тъмно; лека топла мараня при хоризонта (светлината, която се разлива от масата)
  const haze = 0.07 * Math.exp(-((dy * 3.2) ** 2));
  let r = 0.012 + haze;
  let g = 0.01 + haze * 0.85;
  let b = 0.009 + haze * 0.65;
  if (dy < 0) {
    // отражение на сукното под топката — приглушено зелено-синьо
    const k = Math.min(1, -dy * 2);
    r += 0.012 * k;
    g += 0.05 * k;
    b += 0.04 * k;
  }
  if (dy > 0.1) {
    const t = LAMP_H / dy;
    const px = dx * t;
    const pz = dz * t;
    let m = 0;
    for (const cx of LAMP_X) {
      const ax = Math.abs(px - cx);
      const az = Math.abs(pz);
      const mask =
        smooth(SHADE_HW + 0.012, SHADE_HW - 0.012, ax) *
        smooth(SHADE_HD + 0.012, SHADE_HD - 0.012, az);
      // вътре е най-ярко в средата, към ръба на абажура отслабва
      m = Math.max(m, mask * (0.72 + 0.28 * (1 - ax / SHADE_HW)));
    }
    r += 1.0 * lampL * m;
    g += 0.93 * lampL * m;
    b += 0.78 * lampL * m;
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
}

/** Еквиректангулярна HDR текстура (mapping е зададен — пригодна за scene.environment). */
export function lampEnvironment(width: number, lampL: number): DataTexture {
  const W = width;
  const H = width / 2;
  const data = new Uint16Array(W * H * 4);
  const px: [number, number, number] = [0, 0, 0];
  const half = DataUtils.toHalfFloat;
  for (let j = 0; j < H; j++) {
    const el = ((j + 0.5) / H - 0.5) * Math.PI; // v=0 е долу
    const dy = Math.sin(el);
    const c = Math.cos(el);
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W - 0.5) * Math.PI * 2;
      radiance(c * Math.cos(phi), dy, c * Math.sin(phi), lampL, px);
      const o = (j * W + i) * 4;
      data[o] = half(px[0]);
      data[o + 1] = half(px[1]);
      data[o + 2] = half(px[2]);
      data[o + 3] = half(1);
    }
  }
  const tex = new DataTexture(data, W, H, RGBAFormat, HalfFloatType);
  tex.mapping = EquirectangularReflectionMapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
