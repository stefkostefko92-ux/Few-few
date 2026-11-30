import { inflateSync } from 'node:zlib';

/**
 * Обхождане на обектите в недоверен PDF за проверката за активно съдържание (SPEC 103; Кодаджията,
 * 28.11.2026: пропускът при грешка беше fail-open). Речниците, в които живее активното съдържание
 * (действия, дървото на имената, AcroForm), са или в самия файл, или в обектни потоци — потоци с `/First`,
 * които четецът разбира като обекти. Затова:
 * - обектният поток се чете изцяло (само FlateDecode без предиктор) или файлът е „нечетим“ — никакъв пропуск
 *   при повреда, таван, непознат филтър, верига от филтри или филтър през препратка;
 * - другите потоци (съдържание на страница, снимки, шрифтове) не се разархивират — в тях няма речници;
 * - ключова дума `stream`, която не е от разпознат обект (речник, който не сме разчели), — „нечетим“;
 * - шифрован PDF (`/Encrypt`) — „нечетим“: обектните му потоци не се четат, а мастърът не го отваря;
 * - активното съдържание се търси само в структурата и в обектните потоци: в данните на компресирана
 *   снимка `/JS` се среща случайно (около веднъж на 16 милиона байта).
 * Никакво рендиране и никаква мрежа.
 */
export type PdfInspection = { ok: true; text: string } | { ok: false };

const OBJECT_STREAM_MAX = 8 * 1024 * 1024;
const OBJECT_BUDGET = 32 * 1024 * 1024;
const DICTIONARY_MAX = 64 * 1024;
const HEADER = /\d+\s+\d+\s+obj\s*<</g;
const STREAM_KEYWORD = />>\s*stream(?:\r\n|\n)/g;
const FLATE = new Set(['FlateDecode', 'Fl']);

/** `/J#61vaScript` е същото като `/JavaScript` — разкодира имената, преди да търси. */
export function decodeNames(text: string): string {
  return text.replace(/\/[^\s/<>[\]()%{}]*/g, (name) =>
    name.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  );
}

/** Краят на литерален низ `( … )` с вложени скоби и `\`; `at` е на отварящата скоба. */
function skipString(raw: string, at: number, limit: number): number {
  let depth = 0;
  for (let i = at; i < limit; i++) {
    const c = raw[i];
    if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

/** Краят на речника (след `>>`), започнал преди `from`; -1 — няма край в разумен обем. */
function skipDictionary(raw: string, from: number): number {
  let depth = 1;
  const limit = Math.min(raw.length, from + DICTIONARY_MAX);
  let i = from;
  while (i < limit) {
    const c = raw[i];
    if (c === '(') {
      i = skipString(raw, i, limit);
      if (i < 0) return -1;
    } else if (c === '%') {
      while (i < limit && raw[i] !== '\r' && raw[i] !== '\n') i++;
    } else if (c === '<' && raw[i + 1] === '<') {
      depth++;
      i += 2;
    } else if (c === '<') {
      i = raw.indexOf('>', i);
      if (i < 0 || i >= limit) return -1;
      i++;
    } else if (c === '>' && raw[i + 1] === '>') {
      i += 2;
      if (--depth === 0) return i;
    } else i++;
  }
  return -1;
}

/** Всички стойности на `/Filter` в речника (имената); null — стойност, която не се знае (препратка). */
function filterNames(dictionary: string): string[] | null {
  const names: string[] = [];
  for (const match of dictionary.matchAll(/\/Filter(?![A-Za-z0-9])\s*/g)) {
    const rest = dictionary.slice(match.index + match[0].length);
    const array = /^\[([^\]]*)\]/.exec(rest);
    const single = /^\/([^\s/<>[\]()%{}]+)/.exec(rest);
    if (array) names.push(...[...array[1]!.matchAll(/\/([^\s/<>[\]()%{}]+)/g)].map((m) => m[1]!));
    else if (single) names.push(single[1]!);
    else return null;
  }
  return names;
}

/** Краят на данните на потока: по `/Length`, ако там е `endstream`, иначе до първия `endstream`. */
function streamEnd(raw: string, dictionary: string, start: number): number {
  const length = /\/Length\s+(\d{1,10})(?!\d)(?!\s+\d+\s+R)/.exec(dictionary);
  if (length) {
    const end = start + Number(length[1]);
    if (/^\s*endstream/.test(raw.slice(end, end + 32))) return end;
  }
  return raw.indexOf('endstream', start);
}

/**
 * Текстът за търсене на активно съдържание: структурата на файла (без данните на потоците) +
 * разархивираните обектни потоци, с разкодирани имена. `{ ok: false }` — файлът не може да се провери
 * изцяло (виж горе).
 */
export function inspectPdfObjects(file: Buffer): PdfInspection {
  const raw = file.toString('latin1');
  const decoded: string[] = [];
  const keywords = new Set<number>();
  const data: Array<[number, number]> = [];
  let budget = OBJECT_BUDGET;
  let position = 0;
  for (;;) {
    HEADER.lastIndex = position;
    const header = HEADER.exec(raw);
    if (!header) break;
    const dictionaryStart = header.index + header[0].length;
    // Речник без край — повреден файл (и така обхождането остава линейно).
    const dictionaryEnd = skipDictionary(raw, dictionaryStart);
    if (dictionaryEnd < 0) return { ok: false };
    position = dictionaryEnd;
    const keyword = /^\s*stream(?:\r\n|\n)/.exec(raw.slice(dictionaryEnd, dictionaryEnd + 64));
    if (!keyword) continue;
    keywords.add(dictionaryEnd - 2);
    const dataStart = dictionaryEnd + keyword[0].length;
    const dictionary = decodeNames(raw.slice(dictionaryStart, dictionaryEnd));
    const dataEnd = streamEnd(raw, dictionary, dataStart);
    if (dataEnd < 0) return { ok: false };
    data.push([dataStart, dataEnd]);
    position = dataEnd;
    if (!/\/(First|ObjStm)(?![A-Za-z0-9])/.test(dictionary)) continue;
    // Обектен поток: изцяло или нищо.
    const filters = filterNames(dictionary);
    if (filters === null || filters.length > 1) return { ok: false };
    if (/\/Predictor\s+(?!1(?!\d))/.test(dictionary)) return { ok: false };
    const bytes = file.subarray(dataStart, dataEnd);
    if (filters.length === 0) {
      decoded.push(bytes.toString('latin1'));
      continue;
    }
    if (!FLATE.has(filters[0]!)) return { ok: false };
    try {
      const out = inflateSync(bytes, { maxOutputLength: Math.min(budget, OBJECT_STREAM_MAX) });
      budget -= out.length;
      decoded.push(out.toString('latin1'));
    } catch {
      return { ok: false };
    }
  }
  // Ключова дума `stream` извън разпознатите обекти и извън данните им — речник, който не сме разчели.
  for (const match of raw.matchAll(STREAM_KEYWORD)) {
    if (keywords.has(match.index)) continue;
    if (!data.some(([from, to]) => match.index >= from && match.index < to)) return { ok: false };
  }
  const structure: string[] = [];
  let cursor = 0;
  for (const [from, to] of data) {
    structure.push(raw.slice(cursor, from));
    cursor = to;
  }
  structure.push(raw.slice(cursor));
  const text = decodeNames([...structure, ...decoded].join('\n'));
  if (/\/Encrypt(?![A-Za-z0-9])/.test(text)) return { ok: false };
  return { ok: true, text };
}

/** Текстът за търсене на кода на проверката (сигнал, не защита): суровият файл + всеки FlateDecode поток. */
export function searchablePdfText(file: Buffer): string {
  const raw = file.toString('latin1');
  const parts = [raw];
  let budget = OBJECT_BUDGET;
  for (const match of raw.matchAll(/\/FlateDecode[\s\S]{0,400}?stream\r?\n/g)) {
    if (budget <= 0) break;
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) continue;
    try {
      const out = inflateSync(file.subarray(start, end), {
        maxOutputLength: Math.min(budget, OBJECT_STREAM_MAX),
      });
      budget -= out.length;
      parts.push(out.toString('latin1'));
    } catch {
      // повреден поток — кодът просто не се намира там
    }
  }
  return parts.join('\n');
}
