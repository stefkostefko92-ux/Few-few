import type { Block } from './document.js';

/** Копието в `legale/it/` за юриста — същите блокове като PDF-а (`npm run legal:md`). */
export function contractMarkdown(blocks: Block[]): string {
  const lines: string[] = [
    '<!-- Generato da src/contract (npm run legal:md): non modificare a mano. -->',
    '',
  ];
  for (const b of blocks) {
    if (b.k === 'sign') {
      lines.push(...b.lines.map((l) => `${l}: ______________________`), '');
      continue;
    }
    const lead = b.lead ? `**${b.lead}** ` : '';
    if (b.k === 'title') lines.push(`# ${b.text}`, '');
    else if (b.k === 'subtitle') lines.push(`_${b.text}_`, '');
    else if (b.k === 'h2') lines.push(`## ${b.text}`, '');
    else if (b.k === 'li') lines.push(`- ${lead}${b.text}`);
    else lines.push(`${lead}${b.text}`, '');
  }
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}
