// Твърд клен (явор) за светлите полета и светлите фигури, една плочка = 1 m. Плътна, едва
// видима жилка, сатенен блясък и „огнени“ лъчеви петна (ray flecks), които под ъгъл хващат
// светлината — както при истинските турнирни дъски. Албедото носи цвета (меден крем).
import { fbm, perlin, hash2, smoothstep, clamp01, lerp } from '../field.mjs';

const BOARDS = 4;

export default {
  name: 'maple',
  size: 1024,
  tile: 1,
  seed: 131,
  normalStrength: 0.6,
  aoRadii: [0.001, 0.004],
  aoWeights: [0.25, 0.2],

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
    const warp = 0.03 * fbm(u, v, 3, 4, s + 1) + 0.008 * fbm(u, v, 2, 3, s + 9, 0.5, 6);
    const d = (inBoard + 2 + 4 * k) * 22 + warp * 40 + 0.8 * perlin(u * 8, v * 2, 8, 2, s + 3);
    const ring = d - Math.floor(d);
    const late = smoothstep(0.62, 0.97, ring);
    // Лъчеви петна: къси светли черти напреко на жилката.
    const fleck = smoothstep(0.55, 0.85, perlin(u * BOARDS * 40, v * 160, BOARDS * 40, 160, s + 4)) *
      smoothstep(0.2, 0.7, fbm(u, v, 6, 2, s + 12));
    // Къдрица („тигрова“ шарка): бавна вълна напреко, едва видима — дава дълбочина под лака.
    const curl = 0.5 + 0.5 * Math.sin((v * 90 + 3 * fbm(u, v, 3, 2, s + 13)) * Math.PI * 2);
    o.h = 0.00018 * late + 0.00006 * fbm(u, v, 48, 3, s + 6, 0.5, 4) + 0.00004 * fleck;
    const tone = (0.92 + 0.12 * k) * (1 + 0.05 * fbm(u, v, 2, 3, s + 7, 0.5, 12) + 0.04 * (curl - 0.5));
    o.r = lerp(0.6, 0.47, late) * tone * (1 + 0.06 * fleck);
    o.g = lerp(0.46, 0.34, late) * tone * (1 + 0.05 * fleck);
    o.b = lerp(0.27, 0.19, late) * tone;
    o.rough = clamp01(0.3 + 0.08 * late - 0.06 * fleck + 0.04 * fbm(u, v, 12, 3, s + 8));
    o.metal = 0;
    o.mask = fleck;
  },
};
