// Офлайн „студио“ за DOM спрайтовете: шейдва поле на височината (изглед отгоре, ортографски)
// с PBR модел — Ламбертов дифузен + GGX спекуляр от лампа над масата, отражение на средата
// (зала с огън и софтбокс) и прозрачен лак (clearcoat) — после ACES и sRGB. Без GPU и без мрежа:
// детерминистично, изходът се комитва като WebP с алфа, а клиентът само го рисува.
/* global Buffer */
import sharp from 'sharp';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSRGB = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Изпечена текстура (тайлируема) за семплиране: albedo линейно, нормали, ORM. */
export async function loadTexture(file, kind) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = kind === 'albedo' ? toLinear(i / 255) : i / 255;
  return {
    w,
    h,
    /** Билинейно семплиране с повторение; връща масив [c0, c1, c2, c3]. */
    sample(u, v, out = [0, 0, 0, 0]) {
      const x = (((u % 1) + 1) % 1) * w - 0.5;
      const y = (((v % 1) + 1) % 1) * h - 0.5;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const xa = ((x0 % w) + w) % w;
      const xb = (xa + 1) % w;
      const ya = ((y0 % h) + h) % h;
      const yb = (ya + 1) % h;
      for (let c = 0; c < ch; c++) {
        const a = lut[data[(ya * w + xa) * ch + c]];
        const b = lut[data[(ya * w + xb) * ch + c]];
        const d = lut[data[(yb * w + xa) * ch + c]];
        const e = lut[data[(yb * w + xb) * ch + c]];
        out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
      }
      return out;
    },
  };
}

const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ACES (Нарковиц) — същата крива като ACESFilmic на three, за да пасва на 3D масите.
const aces = (x) => clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));

/**
 * Средата: тъмна зала с топъл отблясък от огнищата встрани и голям софтбокс (лампата над
 * масата) по посока `lampDir`. `rough` размива: гланцът вижда лампата като ярко петно,
 * матовото — само меко сияние.
 */
function envRadiance(r, lampDir, rough) {
  const base = [0.03, 0.022, 0.016];
  const up = clamp01(r[2]);
  const k = dot(r, lampDir);
  const spread = 0.04 + 0.9 * rough * rough;
  const lamp = Math.exp((k - 1) / spread) * (1.6 / (1 + 6 * rough));
  const fire = Math.exp(-((Math.abs(r[0]) - 0.85) ** 2) / 0.08) * (1 - up) * 0.35;
  return [
    base[0] + 0.05 * up + lamp * 1.0 + fire * 1.0,
    base[1] + 0.045 * up + lamp * 0.86 + fire * 0.55,
    base[2] + 0.04 * up + lamp * 0.68 + fire * 0.25,
  ];
}

function ggx(nh, a) {
  const a2 = a * a;
  const d = nh * nh * (a2 - 1) + 1;
  return a2 / (Math.PI * d * d);
}
function smithG(nv, nl, a) {
  const k = (a + 1) ** 2 / 8;
  return (nv / (nv * (1 - k) + k)) * (nl / (nl * (1 - k) + k));
}

/**
 * Шейдва един пиксел. `s` = { n: нормала, albedo: [r,g,b] линейно, rough, metal, coat,
 * coatRough, ao, light: посока към лампата, lightColor, exposure }.
 * Връща линейно HDR [r,g,b].
 */
export function shadePixel(s) {
  const n = s.n;
  const L = s.light;
  const nl = Math.max(0, dot(n, L));
  const nv = Math.max(1e-3, n[2]);
  const H = norm3([L[0], L[1], L[2] + 1]);
  const nh = Math.max(0, dot(n, H));
  const vh = Math.max(0, H[2]);
  const R = [2 * n[2] * n[0], 2 * n[2] * n[1], 2 * n[2] * n[2] - 1];
  const a = Math.max(0.03, s.rough * s.rough);
  const lc = s.lightColor ?? [1, 0.9, 0.78];
  const li = s.lightIntensity ?? 3.2;
  const out = [0, 0, 0];
  const ao = s.ao ?? 1;
  const env = envRadiance(R, L, s.rough);
  for (let c = 0; c < 3; c++) {
    const f0 = s.metal * s.albedo[c] + (1 - s.metal) * 0.04;
    const F = f0 + (1 - f0) * (1 - vh) ** 5;
    const Fr = f0 + (Math.max(1 - s.rough, f0) - f0) * (1 - nv) ** 5;
    const spec = (ggx(nh, a) * smithG(nv, nl, a) * F) / (4 * nv * Math.max(nl, 1e-3));
    const diffuse = (s.albedo[c] * (1 - s.metal)) / Math.PI;
    const direct = (diffuse * (1 - F) + spec) * nl * li * lc[c] * (s.shadow ?? 1);
    // Дифузната околна: полусфера + отскок от сукното, с кухинната AO.
    const amb = s.albedo[c] * (1 - s.metal) * (0.09 + 0.07 * n[2]) * ao;
    const envSpec = env[c] * Fr * ao * (s.specOcclusion ?? 1);
    out[c] = direct + amb + envSpec;
  }
  if (s.coat) {
    const ca = Math.max(0.02, s.coatRough * s.coatRough);
    const Fc = 0.04 + 0.96 * (1 - vh) ** 5;
    const Fcv = 0.04 + 0.96 * (1 - nv) ** 5;
    const cspec = (ggx(nh, ca) * smithG(nv, nl, ca) * Fc) / (4 * nv * Math.max(nl, 1e-3));
    const cenv = envRadiance(R, L, s.coatRough);
    for (let c = 0; c < 3; c++) {
      out[c] = out[c] * (1 - s.coat * Fcv) + s.coat * (cspec * nl * li * lc[c] * (s.shadow ?? 1) + cenv[c] * Fcv * ao);
    }
  }
  return out;
}

/** Нормала от поле на височината (в пиксели) с централни разлики. */
export function heightNormal(hf, w, h, x, y, scale = 1) {
  const at = (xx, yy) => hf[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
  const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * scale;
  const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * scale;
  // y на изображението расте надолу; нормалата е в координати x→дясно, y→нагоре, z→към окото.
  return norm3([-dx, dy, 1]);
}

/** HDR → sRGB байтове с ACES и експозиция; алфата се пази отделно (непредумножена). */
export function toBytes(hdr, alpha, w, h, exposure = 1) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(clamp01(toSRGB(aces(hdr[i * 3 + c] * exposure))) * 255);
    out[i * 4 + 3] = Math.round(clamp01(alpha[i]) * 255);
  }
  return out;
}

/** Записва RGBA, смалено от суперсемплирания размер до крайния (Lanczos в sharp). */
export async function writeWebp(bytes, w, h, outW, outH, file, quality = 90) {
  await sharp(Buffer.from(bytes.buffer), { raw: { width: w, height: h, channels: 4 } })
    .resize(outW, outH, { kernel: 'lanczos3' })
    .webp({ quality, alphaQuality: 90, effort: 6, smartSubsample: true })
    .toFile(file);
}

export { norm3, dot, toLinear };
