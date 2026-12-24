// Слоят върху гърба на картите: печатна гилошировка (две преплетени семейства вълнообразни
// пръстени, както на банкнотите и казино тестетата) и щамповано златно фолио — двойна рамка с
// ромбове по ъглите. Фонът е прозрачен: цвета (вкл. козметиката CARDBACK) дава CSS отдолу,
// гербът също остава от CSS. Фолиото е релефно, затова отразява лампата като истински печат.
import { smoothstep, shadePixel, heightNormal, toBytes, writeWebp, norm3 } from './shade.mjs';

export async function bakeCardBack({ outFile, ss = 2, w = 300, h = 420 }) {
  const W = w * ss;
  const H = h * ss;
  const hf = new Float32Array(W * H);
  const alpha = new Float32Array(W * H);
  const kind = new Uint8Array(W * H); // 0 нищо, 1 мастило, 2 фолио
  const u = W; // мерна единица = ширината на картата
  const rr = (x, y, inset, rad) => {
    // SDF на заоблен правоъгълник, вписан с отстъп `inset` (в части от ширината).
    const hx = W / 2 - inset * u;
    const hy = H / 2 - inset * u;
    const qx = Math.abs(x - W / 2) - (hx - rad * u);
    const qy = Math.abs(y - H / 2) - (hy - rad * u);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad * u;
  };
  const band = (d, half) => 1 - smoothstep(half - 0.6 * ss, half + 0.6 * ss, Math.abs(d));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Фолио: външна линия (по-дебела) и вътрешна тънка.
      const outer = band(rr(x, y, 0.07, 0.05), 0.011 * u);
      const inner = band(rr(x, y, 0.1, 0.03), 0.004 * u);
      // Ромбове по ъглите на вътрешната рамка.
      let diamond = 0;
      for (const [cx, cy] of [[0.1, 0.1], [1 - 0.1, 0.1], [0.1, H / u - 0.1], [1 - 0.1, H / u - 0.1]]) {
        const dx = Math.abs(x / u - cx);
        const dy = Math.abs(y / u - cy);
        diamond = Math.max(diamond, 1 - smoothstep(0.022 - 0.6 / u * ss, 0.022 + 0.6 / u * ss, dx + dy));
      }
      const foil = Math.max(outer, inner, diamond);
      // Гилошировка вътре във вътрешната рамка, избледняваща към герба в центъра.
      const inside = rr(x, y, 0.115, 0.025) < 0 ? 1 : 0;
      const px = (x - W / 2) / u;
      const py = (y - H / 2) / u;
      const r = Math.hypot(px, py);
      const th = Math.atan2(py, px);
      const v1 = r * 32 + 1.15 * Math.sin(14 * th);
      const v2 = r * 32 - 1.15 * Math.sin(14 * th + 0.5);
      const line = (v) => 1 - smoothstep(0.07, 0.15, Math.abs(v - Math.round(v)));
      const lattice = Math.max(line(v1), line(v2)) * 0.8 + 0.2 * line(px * 40 + 0.4 * Math.sin(py * 30));
      const ink = inside * lattice * smoothstep(0.2, 0.3, r);
      if (foil > 0.01) {
        kind[i] = 2;
        alpha[i] = foil;
        hf[i] = foil * 1.4 * ss;
      } else if (ink > 0.01) {
        kind[i] = 1;
        alpha[i] = ink * 0.42;
        hf[i] = ink * 0.25 * ss;
      }
    }
  }
  const hdr = new Float32Array(W * H * 3);
  const light = norm3([-0.3, 0.45, 0.84]);
  for (let i = 0; i < W * H; i++) {
    if (!kind[i]) continue;
    const x = i % W;
    const y = (i / W) | 0;
    const n = heightNormal(hf, W, H, x, y, 0.8);
    const s =
      kind[i] === 2
        ? { n, light, albedo: [0.92, 0.7, 0.36], rough: 0.28, metal: 1, ao: 1, lightIntensity: 3 }
        : { n, light, albedo: [0.62, 0.46, 0.2], rough: 0.55, metal: 0.4, ao: 1, lightIntensity: 3 };
    const c = shadePixel(s);
    hdr[i * 3] = c[0];
    hdr[i * 3 + 1] = c[1];
    hdr[i * 3 + 2] = c[2];
  }
  await writeWebp(toBytes(hdr, alpha, W, H, 0.95), W, H, w, h, outFile, 80);
  return { w, h };
}
