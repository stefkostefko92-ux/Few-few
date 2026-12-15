// Кирилица → латиница по българската система (Закон за транслитерацията); SdI приема само латиница-1.
const CYR: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ъ: 'a',
  ь: 'y',
  ю: 'yu',
  я: 'ya',
  ё: 'yo',
  ы: 'y',
  э: 'e',
};
const PUNCT: Record<string, string> = {
  '–': '-',
  '—': '-',
  '−': '-',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '→': '->',
  '←': '<-',
  '…': '...',
  '€': 'EUR',
  '•': '-',
  ' ': ' ',
  ' ': ' ',
};

/** Текст за полетата „Latin“ на XSD: латиница-1, без контролни знаци, до `max` знака. */
export function latin(input: string, max: number): string {
  let out = '';
  for (const ch of input.replace(/[\u0000-\u001F\u007F]+/g, ' ')) {
    const code = ch.codePointAt(0) ?? 0;
    if (PUNCT[ch] !== undefined) out += PUNCT[ch];
    else if (code <= 0xff) out += ch;
    else {
      const low = ch.toLowerCase();
      const t = CYR[low];
      if (t !== undefined) out += ch === low ? t : t.charAt(0).toUpperCase() + t.slice(1);
      else out += ch.normalize('NFKD').replace(/[^\u0000-ÿ]/g, '');
    }
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}
