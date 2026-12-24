/** Текст в HTML (съдържание и стойност на атрибут в кавички): петте знака, които могат да излязат от контекста. */
export const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
