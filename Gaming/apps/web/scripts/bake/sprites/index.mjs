// Изпичане на DOM спрайтовете (офлайн студио): `pnpm --filter @aso/web bake:sprites`.
// Изходът се комитва; билдът не изпича нищо. Шейдърът е в shade.mjs.
/* global process */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { loadTexture } from './shade.mjs';
import { bakeRail } from './rail.mjs';
import { bakeCardBack } from './cardback.mjs';
import { bakeDice } from './dice.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', '..', '..');
const texDir = join(web, 'src', 'features', 'game', 'gl', 'tex');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const want = (n) => !only || only.includes(n);
const log = (s) => process.stdout.write(`${s}\n`);

const tex = {
  walnutAlbedo: await loadTexture(join(texDir, 'walnut_albedo.webp'), 'albedo'),
  walnutNormal: await loadTexture(join(texDir, 'walnut_normal.webp'), 'data'),
  walnutOrm: await loadTexture(join(texDir, 'walnut_orm.webp'), 'data'),
  brassOrm: await loadTexture(join(texDir, 'brass_orm.webp'), 'data'),
  ivoryAlbedo: await loadTexture(join(texDir, 'ivory_albedo.webp'), 'albedo'),
};

if (want('rail')) {
  const dir = join(web, 'src', 'features', 'game', 'table', 'img');
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const r = await bakeRail({ tex, outFile: join(dir, 'rail.webp') });
  log(`  rail ${r.size}px, slice ${r.slice} за ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
if (want('cardback')) {
  const t0 = Date.now();
  const r = await bakeCardBack({ w: 240, h: 336, outFile: join(web, 'src', 'features', 'game', 'cards', 'img', 'back-foil.webp') });
  log(`  cardback ${r.w}×${r.h} за ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
if (want('dice')) {
  const t0 = Date.now();
  const dir = join(web, 'src', 'features', 'game', 'dice', 'img');
  mkdirSync(dir, { recursive: true });
  const f = await bakeDice({ tex, outDir: dir });
  log(`  dice ${f.length} лица за ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
log('✓ sprites');
