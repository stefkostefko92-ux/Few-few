// Телешка кожа с естествено зърно за подложките и вътрешността на кутиите (табла, зарове),
// една плочка = една повторка. Тайлируем Вороной дава „камъчетата“, бразди между тях и фини
// пори; лек восъчен блясък по върховете. Албедото е неутрален множител — цвета дава материалът.
import { Cells, fbm, smoothstep, clamp01 } from '../field.mjs';

export default {
  name: 'leather',
  size: 512,
  tile: 1,
  seed: 239,
  normalStrength: 0.9,
  aoRadii: [0.003, 0.012],
  aoWeights: [0.45, 0.3],

  setup(seed) {
    return { seed, cells: new Cells(28, 28, seed, 0.9, true), fine: new Cells(90, 90, seed + 5, 0.9) };
  },

  shade(ctx, u, v, o) {
    const s = ctx.seed;
    const c = ctx.cells.query(u, v);
    const edge = c.edge;
    const crease = 1 - smoothstep(0.0, 0.14, edge);
    const dome = 1 - Math.min(1, c.f1 / 0.75) ** 2;
    const pore = 1 - smoothstep(0.0, 0.08, ctx.fine.query(u, v).f1);
    const wrinkle = fbm(u, v, 3, 4, s + 2);
    o.h = 0.0011 * dome - 0.0009 * crease - 0.00025 * pore + 0.0006 * wrinkle;
    const tone = 0.82 + 0.08 * fbm(u, v, 5, 3, s + 3) + 0.06 * dome - 0.12 * crease;
    o.r = o.g = o.b = tone;
    o.rough = clamp01(0.48 + 0.25 * crease + 0.1 * pore - 0.08 * dome + 0.05 * fbm(u, v, 9, 2, s + 4));
    o.metal = 0;
    o.mask = crease;
  },
};
