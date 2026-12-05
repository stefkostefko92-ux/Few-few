/**
 * Синтетичен файл от карта на шофьора (Рег. (ЕС) 2016/799, Приложение IC; за първо поколение — IB): TLV с
 * етикет FID(2) + приложение(1) и дължина(2). Дейностите — цикличен буфер от дневни записи (EF 0504).
 */
export type Act = 'REST' | 'AVAILABLE' | 'WORK' | 'DRIVING';
const CODE: Record<Act, number> = { REST: 0, AVAILABLE: 1, WORK: 2, DRIVING: 3 };

const tlv = (fid: number, app: number, value: Buffer): Buffer => {
  const h = Buffer.alloc(5);
  h.writeUInt16BE(fid, 0);
  h[2] = app;
  h.writeUInt16BE(value.length, 3);
  return Buffer.concat([h, value]);
};

const name = (s: string): Buffer => {
  const b = Buffer.alloc(36, 0x20);
  b[0] = 1;
  b.write(s, 1, 'latin1');
  return b;
};

export interface DayPlan {
  /** Полунощ UTC на деня. */
  date: Date;
  /** Промени: от минута `at` (от полунощ UTC) нататък — `act`; `out` — картата не е в тахографа. */
  changes: { at: number; act: Act; out?: boolean; crew?: boolean }[];
}

function dailyRecord(prevLen: number, day: DayPlan): Buffer {
  const len = 12 + 2 * day.changes.length;
  const b = Buffer.alloc(len);
  b.writeUInt16BE(prevLen, 0);
  b.writeUInt16BE(len, 2);
  b.writeUInt32BE(Math.floor(day.date.getTime() / 1000), 4);
  b.writeUInt16BE(0x0001, 8);
  b.writeUInt16BE(250, 10);
  day.changes.forEach((c, i) => {
    const v = (c.crew ? 1 << 14 : 0) | (c.out ? 1 << 13 : 0) | (CODE[c.act] << 11) | c.at;
    b.writeUInt16BE(v, 12 + 2 * i);
  });
  return b;
}

/**
 * Цикличен буфер с размер `size`: записите се пишат от `start` нататък и се увиват около края — като в картата.
 */
export function activityEf(days: DayPlan[], size = 13_776, start = 0): Buffer {
  const buf = Buffer.alloc(size);
  let pos = start;
  let prevLen = 0;
  let oldest = start;
  let newest = start;
  days.forEach((d, i) => {
    const rec = dailyRecord(prevLen, d);
    for (let k = 0; k < rec.length; k += 1) buf[(pos + k) % size] = rec[k]!;
    if (i === 0) oldest = pos;
    newest = pos;
    prevLen = rec.length;
    pos = (pos + rec.length) % size;
  });
  const head = Buffer.alloc(4);
  head.writeUInt16BE(oldest, 0);
  head.writeUInt16BE(newest, 2);
  return Buffer.concat([head, buf]);
}

export function driverCardFile(o: {
  days: DayPlan[];
  cardNumber?: string;
  surname?: string;
  firstNames?: string;
  expiry?: Date;
  lastDownload?: Date;
  generation?: 1 | 2;
  bufferStart?: number;
  bufferSize?: number;
  /** Суров EF 0504 (за повредени файлове в тестовете). */
  activityRaw?: Buffer;
}): Buffer {
  const app = o.generation === 2 ? 2 : 0;
  const ident = Buffer.alloc(143);
  ident[0] = 0x16; // Italy (NationNumeric)
  ident.write((o.cardNumber ?? 'I100000123456700').padEnd(16, ' '), 1, 'latin1');
  name('MOTORIZZAZIONE CIVILE').copy(ident, 17);
  ident.writeUInt32BE(Math.floor(Date.UTC(2024, 0, 10) / 1000), 53);
  ident.writeUInt32BE(Math.floor(Date.UTC(2024, 0, 10) / 1000), 57);
  ident.writeUInt32BE(
    Math.floor((o.expiry ?? new Date(Date.UTC(2029, 0, 9))).getTime() / 1000),
    61,
  );
  name(o.surname ?? 'ROSSI').copy(ident, 65);
  name(o.firstNames ?? 'MARIO').copy(ident, 101);
  const dl = Buffer.alloc(4);
  dl.writeUInt32BE(
    Math.floor((o.lastDownload ?? new Date(Date.UTC(2026, 11, 1))).getTime() / 1000),
    0,
  );
  return Buffer.concat([
    tlv(0x0002, 0, Buffer.alloc(25)),
    tlv(0x0005, 0, Buffer.alloc(8)),
    tlv(0x0501, app, Buffer.alloc(10)),
    tlv(0x0520, app, ident),
    tlv(0x0520, app + 1, Buffer.alloc(128)),
    tlv(0x050e, app, dl),
    tlv(0x0504, app, o.activityRaw ?? activityEf(o.days, o.bufferSize, o.bufferStart)),
    tlv(0x0504, app + 1, Buffer.alloc(128)),
  ]);
}

export const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
