// Galvanised-steel materials. Group 0 of every part is the zinc coat (faces, bends, bevels), group
// 1 the cut edges. UVs are flat-pattern millimetres, so the baked detail runs continuously over
// the bends as it would on the real sheet. Panev plates the brackets cold, after cutting and
// bending: bright zinc with a clear (blue) passivation, a thin film whose thickness varies in broad
// patches (baked). The zinc covers the cut edges too, a touch duller over the laser's striations.
// The fasteners are zinc-plated to match, with the same baked detail at a finer scale; the rail
// clips' forged heads have their own pebbled grain (set `forged`, loaded with the first assembly).
import * as THREE from 'three/webgpu';
import { uv, vec2, float, mix, texture, normalMap, materialColor, materialRoughness } from 'three/tsl';

const FILM = [250, 330]; // the passivation film's thickness, nanometres
const coat = (name, color, roughness, iridescence) =>
  new THREE.MeshPhysicalNodeMaterial({ name, color, metalness: 1, roughness, iridescence, iridescenceIOR: 1.55, iridescenceThicknessRange: FILM });

// sets: baked texture sets by name { albedo, normal, orm, tile in mm } (see textures.js) or null.
export function createMaterials(sets) {
  const zinc = coat('zinc', 0xd2d7de, 0.3, 0.12);
  const edge = new THREE.MeshStandardNodeMaterial({ name: 'edge', color: 0xd0d5dc, metalness: 1, roughness: 0.36 });
  if (sets?.zinc) applySet(zinc, sets.zinc, { film: FILM });
  if (sets?.edge) applySet(edge, sets.edge);
  return [zinc, edge];
}

// Baked set on a node material: albedo tints the colour, ORM modulates roughness and cavity AO
// (and, in its blue channel, the passivation film's thickness), the normal map adds the relief.
// `scale` shrinks the detail (fasteners), `swap` turns it a quarter (lines along v).
function applySet(mat, set, { scale = 1, swap = false, film = null } = {}) {
  const [tu, tv] = Array.isArray(set.tile) ? set.tile : [set.tile, set.tile];
  const base = swap ? uv().yx : uv();
  const st = base.mul(scale).div(vec2(tu, tv));
  const orm = texture(set.orm, st);
  mat.colorNode = materialColor.mul(texture(set.albedo, st).rgb);
  mat.roughnessNode = materialRoughness.mul(orm.g.mul(2));
  mat.aoNode = orm.r;
  mat.normalNode = normalMap(texture(set.normal, st));
  if (film) mat.iridescenceThicknessNode = mix(float(film[0]), float(film[1]), orm.b);
}

// The rail clips' forged heads (their shanks take the bolts' material).
export function createForged(sets = null) {
  const m = coat('forged', 0xc9ced6, 0.38, 0.12);
  if (sets?.forged) applySet(m, sets.forged, { film: FILM });
  return m;
}

// Assembly hardware: zinc-plated M10 bolts, nuts, washers and the clips' shanks, the clips' heads
// (`forged`); and the counterweight guide rail in bright drawn steel, its drawing lines along it.
export function createHardware(sets = null) {
  const hw = coat('hardware', 0xd9dee6, 0.24, 0.18);
  const rail = new THREE.MeshStandardNodeMaterial({ name: 'rail', color: 0x9fa5ac, metalness: 1, roughness: 0.3 });
  if (sets?.zinc) {
    applySet(hw, sets.zinc, { scale: 2.5, film: FILM });
    applySet(rail, sets.zinc, { swap: true });
  }
  return { hw, rail, forged: createForged(sets) };
}
