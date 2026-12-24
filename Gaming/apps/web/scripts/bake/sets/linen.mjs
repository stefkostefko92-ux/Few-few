// Ленен релеф на картонените карти (каре от фини вдлъбнати линии, както на казино тестетата),
// една плочка = ~3 см картон. Почти бяло, едва забележима вариация; грапавостта е сатенена —
// картите хвърлят мек отблясък, не гланц. Ползва се в 3D и като осветен слой върху DOM картите.
import { fbm, perlin, clamp01 } from '../field.mjs';

const LINES = 48;

export default {
  name: 'linen',
  size: 512,
  tile: 1,
  seed: 263,
  normalStrength: 0.5,
  aoRadii: [0.002, 0.008],
  aoWeights: [0.2, 0.1],
  lit: true,
  litSize: 256,

  setup(seed) {
    return { seed };
  },

  shade(ctx, u, v, o) {
    const s = ctx.seed;
    const jx = 0.15 * perlin(u * 6, v * 6, 6, 6, s + 1);
    const jy = 0.15 * perlin(u * 6, v * 6, 6, 6, s + 2);
    const gx = Math.abs(Math.sin(Math.PI * (u * LINES + jx)));
    const gy = Math.abs(Math.sin(Math.PI * (v * LINES + jy)));
    const weave = Math.min(gx, gy) ** 0.6;
    const fibre = fbm(u, v, 128, 2, s + 3);
    o.h = 0.0006 * weave + 0.00015 * fibre;
    const tone = 0.93 + 0.02 * fbm(u, v, 3, 2, s + 4) + 0.015 * weave;
    o.r = o.g = o.b = tone;
    o.rough = clamp01(0.55 + 0.1 * (1 - weave) + 0.04 * fibre);
    o.metal = 0;
    o.mask = weave;
  },
};
