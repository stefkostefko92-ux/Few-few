// Предварителна компресия на уеба за офиса (SPEC инв. 49): до всеки скрипт и стил над 1 KB в папката — `.br`
// (Brotli, качество 11) и `.gz` (gzip, ниво 9). Сървърът ги дава по Accept-Encoding, без да компресира при всяка
// заявка. Пуска се след `vite build`: node scripts/precompress.mjs ../dist/web/assets
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const MIN_BYTES = 1024;
const TYPES = /\.(js|css)$/;

const dir = process.argv[2];
if (!dir) {
  process.stderr.write('употреба: node scripts/precompress.mjs <папка>\n');
  process.exit(2);
}

let count = 0;
for (const name of readdirSync(dir)) {
  const file = join(dir, name);
  if (!TYPES.test(name) || !statSync(file).isFile()) continue;
  const data = readFileSync(file);
  if (data.length < MIN_BYTES) continue;
  const br = brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    },
  });
  writeFileSync(`${file}.br`, br);
  writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
  count += 1;
}
process.stdout.write(`precompress: ${count} файла в ${dir}\n`);
