/**
 * Файлът от картата на шофьора (.DDD, .C1B, .TGD, .ESM) — SPEC инв. 69. Формат по Рег. за изпълнение (ЕС)
 * 2016/799, Приложение IC, допълнение 7 (за първо поколение — Рег. (ЕИО) 3821/85, Приложение IB): поредица TLV с
 * етикет FID(2) + приложение(1: 00 данни, 01 подпис; 02/03 — второ поколение) и дължина(2), big-endian.
 * Четем само: идентификацията (EF 0520), последното сваляне (EF 050E) и дейностите (EF 0504). Подписите не се
 * проверяват — файлът е за анализ в офиса, не за контрол.
 */

export type TachoKind = 'DRIVING' | 'WORK' | 'AVAILABLE' | 'REST' | 'UNKNOWN';
export interface Activity {
  start: Date;
  end: Date;
  kind: TachoKind;
  crew: boolean;
}
export interface CardData {
  generation: 1 | 2;
  cardNumber: string | null;
  expiry: Date | null;
  surname: string | null;
  firstNames: string | null;
  lastDownload: Date | null;
  activities: Activity[];
}

export class CardFileError extends Error {
  constructor(readonly code: 'NOT_DRIVER_CARD' | 'TRUNCATED' | 'CORRUPT') {
    super(code);
  }
}

const KINDS: TachoKind[] = ['REST', 'AVAILABLE', 'WORK', 'DRIVING'];
const MAX_FILE = 2 * 1024 * 1024;

function readTlv(buf: Buffer): Map<string, Buffer> {
  if (buf.length > MAX_FILE) throw new CardFileError('CORRUPT');
  const out = new Map<string, Buffer>();
  let off = 0;
  while (off < buf.length) {
    if (buf.length - off < 5) throw new CardFileError('TRUNCATED');
    const fid = buf.readUInt16BE(off);
    const app = buf[off + 2]!;
    const len = buf.readUInt16BE(off + 3);
    if (app > 3) throw new CardFileError('NOT_DRIVER_CARD');
    if (off + 5 + len > buf.length) throw new CardFileError('TRUNCATED');
    const key = `${fid.toString(16).padStart(4, '0')}:${app}`;
    if (!out.has(key)) out.set(key, buf.subarray(off + 5, off + 5 + len));
    off += 5 + len;
  }
  return out;
}

const time = (b: Buffer, at: number): Date | null => {
  const s = b.readUInt32BE(at);
  return s === 0 || s === 0xffffffff ? null : new Date(s * 1000);
};

/** Name: кодова таблица (1 байт, ISO/IEC 8859-N) + 35 знака. */
function name(b: Buffer, at: number): string | null {
  const cp = b[at]!;
  const raw = b.subarray(at + 1, at + 36);
  let text: string;
  try {
    text =
      cp >= 1 && cp <= 16 ? new TextDecoder(`iso-8859-${cp}`).decode(raw) : raw.toString('latin1');
  } catch {
    text = raw.toString('latin1');
  }
  const t = text.replace(/[\u0000-\u001f]/g, ' ').trim();
  return t === '' ? null : t;
}

/** EF Driver_Activity_Data: указатели към най-стария и най-новия запис в цикличния буфер. */
function activities(v: Buffer): Activity[] {
  if (v.length < 4 + 12) throw new CardFileError('CORRUPT');
  const oldest = v.readUInt16BE(0);
  const newest = v.readUInt16BE(2);
  const ring = v.subarray(4);
  const size = ring.length;
  if (oldest >= size || newest >= size) throw new CardFileError('CORRUPT');
  const byte = (p: number) => ring[((p % size) + size) % size]!;
  const u16 = (p: number) => (byte(p) << 8) | byte(p + 1);
  const u32 = (p: number) => ((u16(p) << 16) >>> 0) + u16(p + 2);

  const days: { date: number; changes: number[] }[] = [];
  // Ден има най-много 1440 промени (по една на минута); запис, който се връща на вече видяна позиция, е повреда
  // — иначе един файл върти хиляди промени и изяжда паметта (ревюто от 02.12.2026).
  const MAX_DAY = 12 + 2 * 1440;
  const seen = new Set<number>();
  let pos = newest;
  for (let guard = 0; guard < 400; guard += 1) {
    if (seen.has(pos)) throw new CardFileError('CORRUPT');
    seen.add(pos);
    const prevLen = u16(pos);
    const len = u16(pos + 2);
    if (len < 12 || len > Math.min(size, MAX_DAY) || (len - 12) % 2 !== 0) {
      throw new CardFileError('CORRUPT');
    }
    const changes: number[] = [];
    for (let i = 12; i < len; i += 2) changes.push(u16(pos + i));
    days.push({ date: u32(pos + 4), changes });
    if (pos === oldest || prevLen === 0) break;
    pos = (((pos - prevLen) % size) + size) % size;
  }
  days.reverse();

  const out: Activity[] = [];
  for (const d of days) {
    const midnight = d.date * 1000;
    const parsed = d.changes
      .map((c) => {
        const out = (c >> 13) & 1;
        const known = (c >> 14) & 1;
        const kind: TachoKind = out && !known ? 'UNKNOWN' : KINDS[(c >> 11) & 3]!;
        return { min: c & 0x7ff, kind, crew: !out && known === 1 };
      })
      .filter((c) => c.min < 1440)
      .sort((a, b) => a.min - b.min);
    parsed.forEach((c, i) => {
      const next = parsed[i + 1]?.min ?? 1440;
      if (next > c.min) {
        out.push({
          start: new Date(midnight + c.min * 60_000),
          end: new Date(midnight + next * 60_000),
          kind: c.kind,
          crew: c.crew,
        });
      }
    });
  }
  return merge(out);
}

/** Съседни отрязъци със същата дейност стават един (почивката през полунощ е една). */
export function merge(list: Activity[]): Activity[] {
  const sorted = [...list].sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: Activity[] = [];
  for (const a of sorted) {
    const last = out.at(-1);
    if (last && a.start.getTime() < last.end.getTime()) continue; // overlapping day records: keep the first
    if (
      last &&
      last.kind === a.kind &&
      last.crew === a.crew &&
      last.end.getTime() === a.start.getTime()
    ) {
      last.end = a.end;
    } else out.push({ ...a });
  }
  return out;
}

export function parseDriverCard(buf: Buffer): CardData {
  const tlv = readTlv(buf);
  const gen2 = tlv.has('0504:2');
  const app = gen2 ? 2 : 0;
  const act = tlv.get(`0504:${app}`);
  if (!act) throw new CardFileError('NOT_DRIVER_CARD');
  const ident = tlv.get(`0520:${app}`) ?? tlv.get('0520:0');
  const dl = tlv.get(`050e:${app}`) ?? tlv.get('050e:0');
  const ok = ident !== undefined && ident.length >= 137;
  return {
    generation: gen2 ? 2 : 1,
    cardNumber: ok ? ident.subarray(1, 17).toString('latin1').trim() || null : null,
    expiry: ok ? time(ident, 61) : null,
    surname: ok ? name(ident, 65) : null,
    firstNames: ok ? name(ident, 101) : null,
    lastDownload: dl && dl.length >= 4 ? time(dl, 0) : null,
    activities: activities(act),
  };
}
