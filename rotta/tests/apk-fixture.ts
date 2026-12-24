import { deflateRawSync } from 'node:zlib';

/**
 * Тестови APK: двоичен AndroidManifest.xml (AXML, както го пише aapt2) в истински ZIP. Сървърът чете
 * пакета и версията от него (SPEC инв. 64), затова тестовете не могат да минат с текст.
 */

export interface ManifestFields {
  package: string;
  versionCode: number;
  versionName: string;
}

const ANDROID_NS = 'http://schemas.android.com/apk/res/android';

function stringPool(strings: string[], utf8: boolean): Buffer {
  const data: Buffer[] = [];
  const offsets: number[] = [];
  let at = 0;
  for (const s of strings) {
    offsets.push(at);
    let b: Buffer;
    if (utf8) {
      const bytes = Buffer.from(s, 'utf8');
      // Дължините са до 127 в тестовете — по един байт.
      b = Buffer.concat([Buffer.from([s.length, bytes.length]), bytes, Buffer.from([0])]);
    } else {
      const len = Buffer.alloc(2);
      len.writeUInt16LE(s.length);
      b = Buffer.concat([len, Buffer.from(s, 'utf16le'), Buffer.alloc(2)]);
    }
    data.push(b);
    at += b.length;
  }
  const body = Buffer.concat(data);
  const pad = Buffer.alloc((4 - (body.length % 4)) % 4);
  const headerSize = 28;
  const stringsStart = headerSize + 4 * strings.length;
  const head = Buffer.alloc(stringsStart);
  head.writeUInt16LE(0x0001, 0);
  head.writeUInt16LE(headerSize, 2);
  head.writeUInt32LE(stringsStart + body.length + pad.length, 4);
  head.writeUInt32LE(strings.length, 8);
  head.writeUInt32LE(0, 12);
  head.writeUInt32LE(utf8 ? 0x100 : 0, 16);
  head.writeUInt32LE(stringsStart, 20);
  head.writeUInt32LE(0, 24);
  offsets.forEach((o, i) => head.writeUInt32LE(o, headerSize + 4 * i));
  return Buffer.concat([head, body, pad]);
}

/** Двоичният манифест с `<manifest package versionCode versionName>`. */
export function binaryManifest(m: ManifestFields, opts: { utf8?: boolean } = {}): Buffer {
  // Първите два низа са атрибути с ресурсни id — те са в картата на ресурсите.
  const strings = ['versionCode', 'versionName', 'package', 'manifest', ANDROID_NS, 'android'];
  strings.push(m.versionName, m.package);
  const idx = (s: string): number => strings.lastIndexOf(s);
  const pool = stringPool(strings, opts.utf8 ?? false);

  const resMap = Buffer.alloc(16);
  resMap.writeUInt16LE(0x0180, 0);
  resMap.writeUInt16LE(8, 2);
  resMap.writeUInt32LE(16, 4);
  resMap.writeUInt32LE(0x0101021b, 8);
  resMap.writeUInt32LE(0x0101021c, 12);

  const ns = Buffer.alloc(24);
  ns.writeUInt16LE(0x0100, 0);
  ns.writeUInt16LE(16, 2);
  ns.writeUInt32LE(24, 4);
  ns.writeUInt32LE(1, 8);
  ns.writeInt32LE(-1, 12);
  ns.writeUInt32LE(idx('android'), 16);
  ns.writeUInt32LE(idx(ANDROID_NS), 20);

  const attrs: [number, number, number, number, number][] = [
    // ns, name, raw, type, data
    [idx(ANDROID_NS), 0, -1, 0x10, m.versionCode],
    [idx(ANDROID_NS), 1, idx(m.versionName), 0x03, idx(m.versionName)],
    [-1, 2, idx(m.package), 0x03, idx(m.package)],
  ];
  const el = Buffer.alloc(36 + 20 * attrs.length);
  el.writeUInt16LE(0x0102, 0);
  el.writeUInt16LE(16, 2);
  el.writeUInt32LE(el.length, 4);
  el.writeUInt32LE(1, 8);
  el.writeInt32LE(-1, 12);
  el.writeInt32LE(-1, 16);
  el.writeUInt32LE(idx('manifest'), 20);
  el.writeUInt16LE(20, 24);
  el.writeUInt16LE(20, 26);
  el.writeUInt16LE(attrs.length, 28);
  attrs.forEach(([a, name, raw, type, data], i) => {
    const p = 36 + 20 * i;
    el.writeInt32LE(a, p);
    el.writeUInt32LE(name, p + 4);
    el.writeInt32LE(raw, p + 8);
    el.writeUInt16LE(8, p + 12);
    el.writeUInt8(0, p + 14);
    el.writeUInt8(type, p + 15);
    el.writeUInt32LE(data >>> 0, p + 16);
  });

  const end = Buffer.alloc(24);
  end.writeUInt16LE(0x0103, 0);
  end.writeUInt16LE(16, 2);
  end.writeUInt32LE(24, 4);
  end.writeUInt32LE(1, 8);
  end.writeInt32LE(-1, 12);
  end.writeInt32LE(-1, 16);
  end.writeUInt32LE(idx('manifest'), 20);

  const body = Buffer.concat([pool, resMap, ns, el, end]);
  const head = Buffer.alloc(8);
  head.writeUInt16LE(0x0003, 0);
  head.writeUInt16LE(8, 2);
  head.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/** Истински ZIP; `deflate` компресира записите като в истинско APK. */
export function zip(
  entries: Record<string, Buffer | string>,
  opts: { deflate?: boolean } = {},
): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const n = Buffer.from(name);
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const data = opts.deflate ? deflateRawSync(raw) : raw;
    const method = opts.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** APK на Rotta с дадената версия; `tag` прави байтовете различни. */
export function apk(
  versionCode: number,
  versionName = `0.${versionCode}.0`,
  pkg = 'eu.carbonstealth.rotta',
  tag = '',
): Buffer {
  return zip(
    {
      'AndroidManifest.xml': binaryManifest({ package: pkg, versionCode, versionName }),
      'classes.dex': `dex ${versionCode} ${tag}`.repeat(40),
    },
    { deflate: true },
  );
}
