// Шестте лица на зара отгоре: кубче от слонова смола със заоблени ръбове (виждат се като
// светъл ръб горе-вляво и сянка долу-вдясно), вдлъбнати сферични точки, запълнени с черна
// боя, лек лак. Всяко лице е отделен WebP с прозрачен фон — glDice.ts ги ползва вместо
// canvas текстурите (и пада обратно към тях, ако не се заредят).
import { clamp01, smoothstep, shadePixel, heightNormal, toBytes, writeWebp, norm3 } from './shade.mjs';

const PIP_ON = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export async function bakeDice({ tex, outDir, ss = 2, size = 256 }) {
  const S = size * ss;
  const files = [];
  const light = norm3([-0.35, 0.5, 0.8]);
  const m = 0.03 * S; // поле около силуета
  const half = S / 2 - m;
  const rc = 0.2 * S; // радиус на ъглите отгоре
  const rb = 0.16 * S; // радиус на заобляне на ръба
  const rp = 0.082 * S; // радиус на точката
  for (let v = 1; v <= 6; v++) {
    const hf = new Float32Array(S * S);
    const alpha = new Float32Array(S * S);
    const pipMask = new Float32Array(S * S);
    const on = PIP_ON[v];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const qx = Math.abs(x + 0.5 - S / 2) - (half - rc);
        const qy = Math.abs(y + 0.5 - S / 2) - (half - rc);
        const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
        const d = -sd;
        alpha[i] = clamp01(d + 0.5);
        if (d <= 0) continue;
        const t = Math.min(1, d / rb);
        let h = rb * Math.sqrt(Math.max(0, 1 - (1 - t) ** 2));
        for (const p of on) {
          const px = S / 2 + ((p % 3) - 1) * 0.27 * S;
          const py = S / 2 + (Math.floor(p / 3) - 1) * 0.27 * S;
          const r = Math.hypot(x + 0.5 - px, y + 0.5 - py);
          if (r < rp + 1.5) {
            const k = clamp01((rp - r) / rp);
            h -= 0.45 * rp * Math.sqrt(Math.max(0, 1 - (1 - k) ** 2)) * (r < rp ? 1 : 0);
            pipMask[i] = Math.max(pipMask[i], 1 - smoothstep(rp - 1.2, rp + 0.6, r));
          }
        }
        hf[i] = h;
      }
    }
    const hdr = new Float32Array(S * S * 3);
    const alb = [0, 0, 0, 0];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        if (alpha[i] <= 0) continue;
        const n = heightNormal(hf, S, S, x, y, 1);
        tex.ivoryAlbedo.sample((x / S) * 0.35 + v * 0.13, (y / S) * 0.35, alb);
        const pm = pipMask[i];
        // Боята в точката е тъмна, а отворът сам засенчва своя горен-ляв склон (кухинна AO).
        const albedo = [
          alb[0] * 1.08 * (1 - pm) + 0.018 * pm,
          alb[1] * 1.08 * (1 - pm) + 0.017 * pm,
          alb[2] * 1.06 * (1 - pm) + 0.016 * pm,
        ];
        const edge = smoothstep(0, 0.6, (S / 2 - Math.max(Math.abs(x - S / 2), Math.abs(y - S / 2))) / rb);
        const c = shadePixel({
          n,
          light,
          albedo,
          rough: 0.32 * (1 - pm) + 0.4 * pm,
          metal: 0,
          coat: 0.6,
          coatRough: 0.12,
          ao: (1 - 0.35 * pm) * (0.7 + 0.3 * edge),
          lightIntensity: 3.1,
        });
        hdr[i * 3] = c[0];
        hdr[i * 3 + 1] = c[1];
        hdr[i * 3 + 2] = c[2];
      }
    }
    const file = `${outDir}/die-${v}.webp`;
    await writeWebp(toBytes(hdr, alpha, S, S, 1.0), S, S, size, size, file, 88);
    files.push(file);
  }
  return files;
}
