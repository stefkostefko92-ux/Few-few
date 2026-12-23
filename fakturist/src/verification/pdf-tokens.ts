/**
 * Ключовите думи на PDF извън разпознатите обекти (pdf-objects.ts; одитът от 22.12.2026, №2). Четецът стига до
 * обект по отместване от xref таблицата — и в данните на друг поток, и в низ. Затова тук не се гадае какво би
 * направил той: дума, която би могла да започне невидян обект или поток, значи „нечетим“ файл. Между думите
 * четецът прескача празни знаци и коментари, затова и ние.
 */
const SPACE = new Set(['\0', '\t', '\n', '\f', '\r', ' ']);
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

/** Последният непразен знак преди `at` (≥ `from`), иначе `from - 1`. */
function backOverSpace(raw: string, at: number, from: number): number {
  let i = at - 1;
  while (i >= from && SPACE.has(raw[i]!)) i--;
  return i;
}

/**
 * Обхожда думите в [from, to) и помни къде е свършил последният ред с `%`: дума веднага след такъв ред може да
 * е отделена от предишната с коментар. true — `suspicious` е познал дума.
 */
function anyToken(
  raw: string,
  from: number,
  to: number,
  words: RegExp,
  suspicious: (word: string, at: number, commentEnd: number) => boolean,
): boolean {
  let percent = false;
  let commentEnd = -1;
  words.lastIndex = from;
  for (let match = words.exec(raw); match && match.index < to; match = words.exec(raw)) {
    const word = match[0];
    if (word === '%') percent = true;
    else if (word === '\r' || word === '\n') {
      if (percent) commentEnd = match.index;
      percent = false;
    } else if (suspicious(word, match.index, commentEnd)) return true;
  }
  return false;
}

/** `stream` след речник, който не сме разпознали като обект на поток. */
export function orphanStream(raw: string, from: number, to: number): boolean {
  return anyToken(raw, from, to, /[%\r\n]|stream/g, (_word, at, commentEnd) => {
    if (raw.startsWith('end', at - 3)) return false;
    const before = backOverSpace(raw, at, from);
    return commentEnd > before || (raw[before] === '>' && raw[before - 1] === '>');
  });
}

/** `N G obj` или `trailer <<` в данните на поток (случайно в 10 MB снимка — веднъж на милион файла). */
export function hiddenObject(raw: string, from: number, to: number): boolean {
  const words = /[%\r\n]|obj(?![A-Za-z])|trailer/g;
  return anyToken(raw, from, to, words, (word, at, commentEnd) => {
    if (word === 'trailer') {
      let next = at + word.length;
      while (next < to && SPACE.has(raw[next]!)) next++;
      return raw[next] === '%' || raw.startsWith('<<', next);
    }
    let i = backOverSpace(raw, at, from);
    if (commentEnd > i) return true;
    if (!isDigit(raw[i])) return false;
    while (i >= from && isDigit(raw[i])) i--;
    const number = backOverSpace(raw, i + 1, from);
    return commentEnd > number || (number < i && isDigit(raw[number]));
  });
}
