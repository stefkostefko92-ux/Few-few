// Макасарски абанос за тъмните полета, тъмните фигури и инкрустациите, една плочка = 1 m.
// Почти черно-кафяво с тесни по-светли ивици и огледален френски политур — най-тъмното дърво
// на масата, но никога плоско черно: ивиците и порите дават релеф под светлината.
import { fbm, perlin, hash2, smoothstep, clamp01, lerp } from '../field.mjs';

const BOARDS = 3;

export default {
  name: 'ebony',
  size: 1024,
  tile: 1,
  seed: 157,
  normalStrength: 0.5,
  aoRadii: [0.001, 0.004],
  aoWeights: [0.3, 0.2],

  setup(seed) {
    return { seed };
  },

  shade(ctx, uu, vv, o) {
    const u = vv;
    const v = uu;
    const s = ctx.seed;
    const px = u * BOARDS;
    const inBoard = px - Math.floor(px);
    const board = ((Math.floor(px) % BOARDS) + BOARDS) % BOARDS;
    const k = hash2(board, 0, s);
    const warp = 0.06 * fbm(u, v, 2, 4, s + 1) + 0.015 * fbm(u, v, 3, 3, s + 9, 0.5, 8);
    const d = (inBoard + 1 + 3 * k) * 9 + warp * 26 + 1.4 * perlin(u * 5, v * 2, 5, 2, s + 3);
    const ring = d - Math.floor(d);
    // Макасарските ивици: широки тъмни зони с тесни медено-кафяви жилки.
    // Ивиците са различно широки и на места избледняват — иначе изглеждат като изолинии.
    const strength = smoothstep(-0.25, 0.45, fbm(u, v, 3, 3, s + 14, 0.5, 1));
    const stripe = strength * smoothstep(0.55, 0.8, ring) * (1 - smoothstep(0.86, 0.99, ring)) ** 0.7;
    const pores = smoothstep(0.66, 0.92, perlin(u * BOARDS * 80, v * 5, BOARDS * 80, 5, s + 4)) * 0.5;
    o.h = 0.00012 * stripe + 0.00005 * fbm(u, v, 40, 3, s + 6, 0.5, 4) - 0.00005 * pores;
    const tone = 0.9 + 0.2 * k + 0.08 * fbm(u, v, 2, 3, s + 7, 0.5, 14);
    o.r = lerp(0.028, 0.11, stripe) * tone * (1 - 0.3 * pores);
    o.g = lerp(0.019, 0.062, stripe) * tone * (1 - 0.3 * pores);
    o.b = lerp(0.013, 0.033, stripe) * tone * (1 - 0.3 * pores);
    o.rough = clamp01(0.16 + 0.05 * stripe + 0.18 * pores + 0.03 * fbm(u, v, 10, 3, s + 8));
    o.metal = 0;
    o.mask = stripe;
  },
};
