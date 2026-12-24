// Камгарно билярдно сукно (тип „турнирно“), една плочка = една повторка в сцените. За разлика
// от `felt` е стригано почти до нишката: фин 2/1 кепър без мъх, затова топките се търкалят
// бързо, а светлината дава равен, кадифен отблясък. Албедото е неутрален множител.
import { fbm, perlin, clamp01 } from '../field.mjs';

const THREADS = 64;

export default {
  name: 'worsted',
  size: 512,
  tile: 1,
  seed: 211,
  normalStrength: 0.7,
  aoRadii: [0.002, 0.01],
  aoWeights: [0.3, 0.2],

  setup(seed) {
    return { seed };
  },

  shade(ctx, u, v, o) {
    const s = ctx.seed;
    const x = u * THREADS;
    const y = v * THREADS;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    // 2/1 кепър: диагонални ребра под ~63°.
    const warpOnTop = (((ix - iy) % 3) + 3) % 3 < 2;
    const warp = Math.sin(Math.PI * fx);
    const weft = Math.sin(Math.PI * fy);
    const top = warpOnTop ? warp : weft * 0.85;
    const slub = 0.08 * perlin(u * 12, v * 3, 12, 3, s + 2);
    const fuzz = fbm(u, v, 256, 2, s + 1);
    o.h = 0.0012 * clamp01(0.85 * top + slub) + 0.0003 * fuzz;
    const tone = 0.9 + 0.04 * fbm(u, v, 4, 3, s + 3) + 0.03 * top;
    o.r = o.g = o.b = tone;
    o.rough = clamp01(0.82 + 0.06 * fuzz - 0.04 * top);
    o.metal = 0;
    o.mask = top;
  },
};
