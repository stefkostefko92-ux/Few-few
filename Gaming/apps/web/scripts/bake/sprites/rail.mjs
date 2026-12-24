// Рамката на DOM масите като 9-slice спрайт: орехов борд с обла предна част (булнос), равен
// лакиран гръб с ковани нитове, месингова инкрустация и вътрешен оджив, който слиза в сукното
// и хвърля мека сянка върху него. Ъглите са на фаска 45° (както се сглобява истинска рамка),
// жилката върви по дължината на всеки борд. Средните сегменти са безшевни по дължината —
// CSS ги повтаря с `border-image-repeat: round`, затова светлината по борда е постоянна:
// лампата е над центъра на масата, т.е. винаги „навътре“ спрямо борда.
import { clamp01, smoothstep, shadePixel, heightNormal, toBytes, writeWebp, norm3 } from './shade.mjs';

export const RAIL = {
  /** Ширина на борда в CSS px (спрайтът е 2×). */
  width: 36,
  /** Сянката върху сукното отвъд борда, CSS px. */
  shadow: 8,
  /** Външен радиус на ъгъла, CSS px. */
  radius: 30,
  /** Дължина на безшевния сегмент, CSS px. */
  segment: 256,
};

export async function bakeRail({ tex, outFile, ss = 2 }) {
  const K = 2 * ss; // CSS px → пиксели на рендера
  const W = RAIL.width * K;
  const SH = RAIL.shadow * K;
  const Ro = RAIL.radius * K;
  const C = W + SH;
  const L = RAIL.segment * K;
  const N = 2 * C + L;
  const P = L / 5; // разстояние между нитовете (~51 px)
  const hf = new Float32Array(N * N);
  const alpha = new Float32Array(N * N);
  const tArr = new Float32Array(N * N);
  const info = new Array(N * N);
  const half = N / 2;

  const sdf = (x, y) => {
    const qx = Math.abs(x - half) - (half - Ro);
    const qy = Math.abs(y - half) - (half - Ro);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - Ro;
  };

  // Профил на борда, t = навътре / W (0 = външният ръб, 1 = сукното).
  const profile = (t) => {
    if (t < 0.28) return 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - ((0.28 - t) / 0.28) ** 2));
    if (t < 0.6) return 1 - 0.03 * ((t - 0.44) / 0.16) ** 2;
    if (t < 0.66) {
      const g = Math.min(t - 0.6, 0.66 - t);
      return 0.985 - 0.03 * (1 - smoothstep(0, 0.008, g));
    }
    if (t <= 1) return 0.12 + 0.85 * (Math.cos((Math.PI * (t - 0.66)) / 0.34) * 0.5 + 0.5) ** 1.4;
    return 0;
  };

  // Центровете на нитовете по средата на гърба (t = 0.44).
  const studs = [];
  const ds = 0.44 * W;
  for (let a = C + P / 2 - 3 * P; a < C + L + 3 * P; a += P) {
    if (a < Ro || a > N - Ro) continue;
    studs.push([a, ds], [a, N - ds], [ds, a], [N - ds, a]);
  }
  const rc = Ro - ds;
  for (const [cx, cy, sx, sy] of [[Ro, Ro, -1, -1], [N - Ro, Ro, 1, -1], [Ro, N - Ro, -1, 1], [N - Ro, N - Ro, 1, 1]]) {
    studs.push([cx + sx * rc * Math.SQRT1_2, cy + sy * rc * Math.SQRT1_2]);
  }
  const rs = 0.105 * W;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const d = -sdf(x + 0.5, y + 0.5);
      const t = d / W;
      tArr[i] = t;
      alpha[i] = clamp01(d + 0.5);
      let h = profile(Math.min(t, 1.0001)) * 0.6 * W;
      let stud = 0;
      if (t > 0.2 && t < 0.7) {
        for (const [sx, sy] of studs) {
          const r = Math.hypot(x + 0.5 - sx, y + 0.5 - sy);
          if (r < rs * 1.6) {
            const dome = r < rs ? Math.sqrt(1 - (r / rs) ** 2) : 0;
            h += 0.2 * 0.6 * W * dome;
            if (r < rs) stud = 1;
            else stud = Math.max(stud, -(1 - (r - rs) / (0.6 * rs)));
          }
        }
      }
      hf[i] = h;
      // Кой борд: най-близката страна (фаската на ъгъла е диагоналът).
      const dl = x;
      const dr = N - 1 - x;
      const dt = y;
      const db = N - 1 - y;
      const m = Math.min(dl, dr, dt, db);
      const side = m === dt ? 0 : m === dr ? 1 : m === db ? 2 : 3;
      const along = side === 0 || side === 2 ? x - C : y - C;
      const mitre = Math.abs(Math.min(dl, dr) - Math.min(dt, db)) < 1.2 && Math.min(dl, dr) < C && Math.min(dt, db) < C;
      info[i] = { side, u: along / L, stud, mitre };
    }
  }

  const hdr = new Float32Array(N * N * 3);
  const albedo = [0, 0, 0, 0];
  const nrm = [0, 0, 0, 0];
  const orm = [0, 0, 0, 0];
  const brassOrm = [0, 0, 0, 0];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const t = tArr[i];
      if (alpha[i] <= 0) continue;
      if (t > 1) {
        // Сянката на борда върху сукното: черно с плавно падаща алфа.
        const k = clamp01(1 - (t - 1) / (SH / W));
        alpha[i] = 0.62 * k ** 1.7;
        continue;
      }
      const { side, u, stud, mitre } = info[i];
      const v = t * 0.14 + side * 0.25;
      let n = heightNormal(hf, N, N, x, y, 1);
      // Посока навътре (към лампата над центъра) от градиента на SDF.
      const gx = -(sdf(x + 1.5, y + 0.5) - sdf(x - 0.5, y + 0.5));
      const gy = -(sdf(x + 0.5, y + 1.5) - sdf(x + 0.5, y - 0.5));
      const gl = Math.hypot(gx, gy) || 1;
      const light = norm3([(gx / gl) * 0.5, (-gy / gl) * 0.5, 0.85]);
      let s;
      if (stud > 0) {
        s = { albedo: [0.05, 0.048, 0.046], rough: 0.42, metal: 0.9, coat: 0, ao: 1 };
      } else if (t >= 0.6 && t < 0.66) {
        tex.brassOrm.sample(u * 6, v * 4, brassOrm);
        s = { albedo: [0.86, 0.6, 0.27], rough: 0.32 + 0.25 * brassOrm[1], metal: 1, coat: 0, ao: 0.9, specOcclusion: 0.75 };
      } else {
        tex.walnutAlbedo.sample(u, v, albedo);
        tex.walnutNormal.sample(u, v, nrm);
        tex.walnutOrm.sample(u, v, orm);
        const dxn = (nrm[0] * 2 - 1) * 0.22;
        const dyn = (nrm[1] * 2 - 1) * 0.22;
        const [px, py] = side === 0 || side === 2 ? [dxn, dyn] : [dyn, dxn];
        n = norm3([n[0] + px, n[1] + py, n[2]]);
        const seam = mitre ? 0.55 : 1;
        // Кухинна AO там, където оджива среща сукното, и около основата на нитовете.
        const ao = (0.55 + 0.45 * smoothstep(0.98, 0.8, t)) * (stud < 0 ? 1 + 0.45 * stud : 1);
        s = {
          albedo: [albedo[0] * seam, albedo[1] * seam, albedo[2] * seam],
          rough: clamp01(0.55 * orm[1] + 0.2),
          metal: 0,
          coat: 0.75,
          coatRough: 0.2,
          specOcclusion: 0.55 + 0.45 * smoothstep(0.98, 0.7, t),
          ao: ao * (0.6 + 0.4 * orm[0]),
        };
      }
      s.n = n;
      s.light = light;
      const c = shadePixel(s);
      hdr[i * 3] = c[0];
      hdr[i * 3 + 1] = c[1];
      hdr[i * 3 + 2] = c[2];
    }
  }
  const bytes = toBytes(hdr, alpha, N, N, 0.62);
  const out = N / ss;
  await writeWebp(bytes, N, N, out, out, outFile, 90);
  return { size: out, slice: C / ss, width: RAIL.width, shadow: RAIL.shadow, radius: RAIL.radius };
}
