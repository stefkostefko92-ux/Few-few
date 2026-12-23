import { inflateSync } from 'node:zlib';
import { hiddenObject, orphanStream } from './pdf-tokens.js';

/**
 * Обхождане на обектите в недоверен PDF за проверката за активно съдържание (SPEC 103). Речниците, в които
 * живее активното съдържание (действия, дървото на имената, AcroForm), са или в самия файл, или в обектни
 * потоци — потоци с `/First`, които четецът разбира като обекти. Затова:
 * - обектният поток се чете изцяло (само FlateDecode без предиктор) или файлът е „нечетим“ — никакъв пропуск
 *   при повреда, таван, непознат филтър, верига от филтри, параметър или филтър през препратка;
 * - другите потоци (съдържание на страница, снимки, шрифтове) не се разархивират — в тях няма речници; но обект
 *   или `trailer` в суровите им данни е „нечетим“: четецът стига до него по отместването от xref таблицата;
 * - ключова дума `stream`, която не е от разпознат обект (речник, който не сме разчели; `stream` без нов ред
 *   след него), — „нечетим“;
 * - шифрован PDF (`/Encrypt`) — „нечетим“: обектните му потоци не се четат, а мастърът не го отваря;
 * - активното съдържание се търси само в структурата и в обектните потоци: в данните на компресирана
 *   снимка `/JS` се среща случайно (около веднъж на 16 милиона байта).
 * Обхождането е линейно (одитът от 22.12.2026, №1): всяко повторение в израз е с граница, а всеки знак се
 * минава постоянен брой пъти. Никакво рендиране и никаква мрежа.
 */
export type PdfInspection = { ok: true; text: string } | { ok: false };

const OBJECT_STREAM_MAX = 8 * 1024 * 1024;
const OBJECT_BUDGET = 32 * 1024 * 1024;
/** Най-много разархивиране на байт (deflate): таван на работата и при поток, който се оказва повреден. */
const DEFLATE_RATIO = 1032;
/** Толкова потока се преглеждат за кода на проверката — сигнал, не защита. */
const CODE_STREAMS_MAX = 2000;
// Празните знаци на PDF са шест, с NUL и без неделимия интервал — `\s` не е същото.
const HEADER = /(?<!\d)\d{1,10}[\0\t\n\f\r ]{1,16}\d{1,5}[\0\t\n\f\r ]{0,16}obj[\0\t\n\f\r ]*<</g;
const FLATE = new Set(['FlateDecode', 'Fl']);

/** `/J#61vaScript` е същото като `/JavaScript` — разкодира имената, преди да търси. */
export function decodeNames(text: string): string {
  return text.replace(/\/[^\s/<>[\]()%{}]*/g, (name) =>
    name.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  );
}

/** Краят на литерален низ `( … )` с вложени скоби и `\`; `at` е на отварящата скоба. */
function skipString(raw: string, at: number): number {
  let depth = 0;
  for (let i = at; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

type Dictionary = {
  end: number;
  /** Без низовете и коментарите. */ text: string;
  comment: boolean;
};

/**
 * Речникът, започнал преди `from`, до края му (след `>>`); null — няма край и файлът е нечетим (затова и без
 * таван на размера: `/Contents` на подпис с времеви печат е стотици килобайти, а обхождането е линейно).
 */
function readDictionary(raw: string, from: number): Dictionary | null {
  const parts: string[] = [];
  let depth = 1;
  let comment = false;
  let kept = from;
  let i = from;
  const drop = (to: number) => {
    parts.push(raw.slice(kept, i), ' ');
    kept = i = to;
  };
  while (i < raw.length) {
    const c = raw[i];
    if (c === '(') {
      const end = skipString(raw, i);
      if (end < 0) return null;
      drop(end);
    } else if (c === '%') {
      comment = true;
      let end = i;
      while (end < raw.length && raw[end] !== '\r' && raw[end] !== '\n') end++;
      drop(end);
    } else if (c === '<' && raw[i + 1] === '<') {
      depth++;
      i += 2;
    } else if (c === '<') {
      const end = raw.indexOf('>', i);
      if (end < 0) return null;
      drop(end + 1);
    } else if (c === '>' && raw[i + 1] === '>') {
      if (--depth === 0) {
        parts.push(raw.slice(kept, i));
        return { end: i + 2, text: decodeNames(parts.join('')), comment };
      }
      i += 2;
    } else i++;
  }
  return null;
}

/** Всички стойности на `/Filter` в речника (имената); null — стойност, която не се знае (препратка). */
function filterNames(dictionary: string): string[] | null {
  const names: string[] = [];
  for (const match of dictionary.matchAll(/\/Filter(?![A-Za-z0-9])[\0\s]*/g)) {
    const from = match.index + match[0].length;
    const rest = dictionary.slice(from, from + 256);
    const array = /^\[((?:[\0\s]*\/[^\s\0/<>[\]()%{}]+)*)[\0\s]*\]/.exec(rest);
    const single = /^\/([^\s\0/<>[\]()%{}]+)/.exec(rest);
    if (array)
      names.push(
        ...array[1]!
          .split('/')
          .slice(1)
          .map((name) => name.replace(/[\0\s]+$/, '')),
      );
    else if (single) names.push(single[1]!);
    else return null;
  }
  return names;
}

/** Параметрите на филтъра са известни и без предиктор: липсват, `null` или речник без препратки. */
function plainParameters(dictionary: string): boolean {
  if (/\/(DP|F|FFilter|FDecodeParms)(?![A-Za-z0-9])/.test(dictionary)) return false;
  for (const match of dictionary.matchAll(/\/DecodeParms(?![A-Za-z0-9])[\0\s]*/g)) {
    const from = match.index + match[0].length;
    const value = /^\[?[\0\s]*(?:null(?![A-Za-z0-9])|<<([^<>]*)>>)/.exec(
      dictionary.slice(from, from + 512),
    );
    if (!value) return false;
    const inner = value[1] ?? '';
    if (/\d[\0\s]+R(?![A-Za-z0-9])/.test(inner)) return false;
  }
  for (const match of dictionary.matchAll(/\/Predictor(?![A-Za-z0-9])/g)) {
    const from = match.index + match[0].length;
    if (!/^[\0\s]+1[\0\s]*(?:[/>]|$)/.test(dictionary.slice(from, from + 64))) return false;
  }
  return true;
}

/** Краят на данните на потока: по `/Length`, ако там е `endstream`, иначе до първия `endstream`. */
function streamEnd(raw: string, dictionary: string, start: number): number {
  const length = /\/Length[\0\s]+(\d{1,10})(?!\d)(?![\0\s]+\d+[\0\s]+R)/.exec(dictionary);
  if (length) {
    const end = start + Number(length[1]);
    if (/^\s*endstream/.test(raw.slice(end, end + 32))) return end;
  }
  return raw.indexOf('endstream', start);
}

/** Съдържанието на обектен поток — изцяло или null. */
function objectStream(bytes: Buffer, dictionary: Dictionary, budget: number): string | null {
  const filters = filterNames(dictionary.text);
  if (dictionary.comment || filters === null || filters.length > 1) return null;
  if (!plainParameters(dictionary.text)) return null;
  if (filters.length === 0) return bytes.toString('latin1');
  if (!FLATE.has(filters[0]!) || budget <= 0) return null;
  try {
    return inflateSync(bytes, {
      maxOutputLength: Math.min(budget, OBJECT_STREAM_MAX),
    }).toString('latin1');
  } catch {
    return null;
  }
}

/**
 * Текстът за търсене на активно съдържание: структурата на файла (без данните на потоците) +
 * разархивираните обектни потоци, с разкодирани имена. `{ ok: false }` — файлът не може да се провери
 * изцяло (виж горе).
 */
export function inspectPdfObjects(file: Buffer): PdfInspection {
  const raw = file.toString('latin1');
  const parts: string[] = [];
  let budget = OBJECT_BUDGET;
  let position = 0;
  /** Началото на структурата след последния поток и мястото на неговата дума `stream`. */
  let structure = 0;
  let objects = 0;
  for (;;) {
    HEADER.lastIndex = position;
    const header = HEADER.exec(raw);
    if (!header) break;
    const dictionary = readDictionary(raw, header.index + header[0].length);
    if (!dictionary) return { ok: false };
    objects += 1;
    position = dictionary.end;
    const keyword = /^[\0\t\n\f\r ]*stream(?:\r\n|\n)/.exec(
      raw.slice(dictionary.end, dictionary.end + 64),
    );
    if (!keyword) continue;
    const dataStart = dictionary.end + keyword[0].length;
    const dataEnd = streamEnd(raw, dictionary.text, dataStart);
    if (dataEnd < 0) return { ok: false };
    if (orphanStream(raw, structure, dictionary.end)) return { ok: false };
    if (hiddenObject(raw, dataStart, dataEnd)) return { ok: false };
    parts.push(raw.slice(structure, dataStart));
    structure = position = dataEnd;
    if (!/\/(First|ObjStm)(?![A-Za-z0-9])/.test(dictionary.text)) continue;
    const content = objectStream(file.subarray(dataStart, dataEnd), dictionary, budget);
    if (content === null) return { ok: false };
    budget -= content.length;
    parts.push(content);
  }
  // Без нито един обект това не е документ, а нещо с надпис „%PDF-“.
  if (objects === 0 || orphanStream(raw, structure, raw.length)) return { ok: false };
  parts.push(raw.slice(structure));
  const text = decodeNames(parts.join('\n'));
  if (/\/Encrypt(?![A-Za-z0-9])/.test(text)) return { ok: false };
  return { ok: true, text };
}

/** Текстът за търсене на кода на проверката (сигнал, не защита): суровият файл + всеки FlateDecode поток. */
export function searchablePdfText(file: Buffer): string {
  const raw = file.toString('latin1');
  const parts = [raw];
  const pattern = /\/FlateDecode[\s\S]{0,400}?stream\r?\n/g;
  let budget = OBJECT_BUDGET;
  for (let seen = 0; seen < CODE_STREAMS_MAX && budget > 0; seen++) {
    const match = pattern.exec(raw);
    if (!match) break;
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    // Следващият поток започва след този — всеки край се търси веднъж.
    pattern.lastIndex = end;
    const limit = Math.min(budget, OBJECT_STREAM_MAX);
    try {
      const out = inflateSync(file.subarray(start, end), { maxOutputLength: limit });
      budget -= out.length;
      parts.push(out.toString('latin1'));
    } catch {
      // Повреден или над тавана — кодът не се намира там, но работата се брои.
      budget -= Math.min(limit, (end - start) * DEFLATE_RATIO);
    }
  }
  return parts.join('\n');
}
