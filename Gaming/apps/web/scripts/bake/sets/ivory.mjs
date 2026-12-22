// Костна слонова кост (смола тип „айвъри“) за плочките на доминото, светлите пулове и топките
// за билярд, една плочка = 10 см. Топло бяло с бавни облачни петна, фини напречни линии
// (Шрегерови дъги, много меко) и висок полиран блясък. Албедото носи цвета.
import { fbm, perlin, clamp01, lerp } from '../field.mjs';

export default {
  name: 'ivory',
  size: 512,
  tile: 1,
  seed: 281,
  normalStrength: 0.3,
  aoRadii: [0.002, 0.008],
  aoWeights: [0.15, 0.1],

  setup(seed) {
    return { seed };
  },

  shade(ctx, u, v, o) {
    const s = ctx.seed;
    const cloud = fbm(u, v, 3, 5, s + 1);
    const arcs = 0.5 + 0.5 * Math.sin((u * 18 + 1.6 * fbm(u, v, 2, 3, s + 2)) * Math.PI * 2);
    const speck = fbm(u, v, 64, 2, s + 3);
    o.h = 0.00003 * arcs + 0.00002 * speck;
    const t = clamp01(0.5 + 0.6 * cloud);
    o.r = lerp(0.86, 0.78, t) * (1 - 0.015 * arcs);
    o.g = lerp(0.8, 0.7, t) * (1 - 0.02 * arcs);
    o.b = lerp(0.66, 0.54, t) * (1 - 0.03 * arcs);
    o.rough = clamp01(0.2 + 0.05 * speck + 0.03 * (1 - arcs) + 0.04 * cloud);
    o.metal = 0;
    o.mask = arcs;
  },
};
