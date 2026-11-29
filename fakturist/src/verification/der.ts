/**
 * Малък четец на ASN.1 (DER и BER с неопределена дължина) — само колкото трябва за подписа в PDF
 * (CMS SignedData, RFC 5652) и сертификата (X.509). Входът е недоверен: всяка дължина се сверява с
 * буфера, дълбочината е ограничена, грешката е `DerError`, никога четене извън буфера.
 */
export class DerError extends Error {}

export type Node = {
  /** Целият първи байт на етикета (клас + конструиран + номер; номерата над 30 не ни трябват). */
  tag: number;
  constructed: boolean;
  /** Началото на целия елемент (етикетът) и на стойността. */
  start: number;
  valueStart: number;
  /** Краят на стойността (без 00 00 при неопределена дължина) и на целия елемент. */
  valueEnd: number;
  end: number;
  buf: Buffer;
};

const MAX_DEPTH = 40;

export function readNode(buf: Buffer, offset = 0, depth = 0): Node {
  if (depth > MAX_DEPTH) throw new DerError('твърде дълбоко');
  if (offset + 2 > buf.length) throw new DerError('кратко');
  const tag = buf[offset]!;
  if ((tag & 0x1f) === 0x1f) throw new DerError('дълъг етикет');
  const constructed = (tag & 0x20) !== 0;
  let pos = offset + 1;
  const first = buf[pos++]!;
  if (first === 0x80) {
    // Неопределена дължина (BER) — само при конструиран елемент; краят е 00 00 след децата.
    if (!constructed) throw new DerError('неопределена дължина на прост елемент');
    const valueStart = pos;
    let cursor = pos;
    for (;;) {
      if (cursor + 2 > buf.length) throw new DerError('няма край');
      if (buf[cursor] === 0 && buf[cursor + 1] === 0) {
        return {
          tag,
          constructed,
          start: offset,
          valueStart,
          valueEnd: cursor,
          end: cursor + 2,
          buf,
        };
      }
      cursor = readNode(buf, cursor, depth + 1).end;
    }
  }
  let length = first;
  if (first & 0x80) {
    const count = first & 0x7f;
    if (count === 0 || count > 4) throw new DerError('дължина');
    if (pos + count > buf.length) throw new DerError('кратко');
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + buf[pos++]!;
  }
  const valueEnd = pos + length;
  if (valueEnd > buf.length) throw new DerError('извън буфера');
  return { tag, constructed, start: offset, valueStart: pos, valueEnd, end: valueEnd, buf };
}

/** Децата на конструиран елемент. */
export function children(node: Node, depth = 0): Node[] {
  if (!node.constructed) throw new DerError('не е конструиран');
  const out: Node[] = [];
  let cursor = node.valueStart;
  while (cursor < node.valueEnd) {
    const child = readNode(node.buf, cursor, depth + 1);
    out.push(child);
    cursor = child.end;
    if (out.length > 10_000) throw new DerError('твърде много елементи');
  }
  return out;
}

export const value = (node: Node): Buffer => node.buf.subarray(node.valueStart, node.valueEnd);
export const whole = (node: Node): Buffer => node.buf.subarray(node.start, node.end);

/** Стойността на OCTET STRING — и конструиран (BER: парчета). */
export function octets(node: Node): Buffer {
  if ((node.tag & 0x1f) !== 0x04 && node.tag !== 0x80) throw new DerError('не е OCTET STRING');
  if (!node.constructed) return value(node);
  return Buffer.concat(children(node).map(octets));
}

export function oid(node: Node): string {
  if (node.tag !== 0x06) throw new DerError('не е OID');
  const bytes = value(node);
  if (bytes.length === 0) throw new DerError('празен OID');
  const parts: number[] = [];
  const head = bytes[0]!;
  parts.push(Math.min(2, Math.floor(head / 40)), head - Math.min(2, Math.floor(head / 40)) * 40);
  let current = 0;
  for (let i = 1; i < bytes.length; i++) {
    const byte = bytes[i]!;
    current = current * 128 + (byte & 0x7f);
    if (current > Number.MAX_SAFE_INTEGER) throw new DerError('OID');
    if ((byte & 0x80) === 0) {
      parts.push(current);
      current = 0;
    }
  }
  return parts.join('.');
}

/** Текстовите видове в имената на сертификатите. */
export function text(node: Node): string {
  const bytes = value(node);
  switch (node.tag) {
    case 0x0c: // UTF8String
      return bytes.toString('utf8');
    case 0x13: // PrintableString
    case 0x16: // IA5String
    case 0x14: // T61String — на практика латиница
      return bytes.toString('latin1');
    case 0x1e: {
      // BMPString — UTF-16BE
      const swapped = Buffer.from(bytes);
      if (swapped.length % 2 !== 0) throw new DerError('BMPString');
      swapped.swap16();
      return swapped.toString('utf16le');
    }
    default:
      throw new DerError('непознат текст');
  }
}

/** UTCTime / GeneralizedTime → ISO. */
export function time(node: Node): string | null {
  const raw = value(node).toString('latin1');
  const utc = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(raw);
  const gen = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(raw);
  if (node.tag === 0x17 && utc) {
    const year = Number(utc[1]) < 50 ? 2000 + Number(utc[1]) : 1900 + Number(utc[1]);
    return `${year}-${utc[2]}-${utc[3]}T${utc[4]}:${utc[5]}:${utc[6] ?? '00'}Z`;
  }
  if (node.tag === 0x18 && gen)
    return `${gen[1]}-${gen[2]}-${gen[3]}T${gen[4]}:${gen[5]}:${gen[6] ?? '00'}Z`;
  return null;
}
