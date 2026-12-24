import { writeFileSync } from 'node:fs';
import { contractDocument } from '../contract/document.js';
import { contractMarkdown } from '../contract/markdown.js';

/** Копието на договора за юриста в `legale/it/` — от същия източник като PDF-а (SPEC инв. 67). */
for (const [file, kind] of [
  ['legale/it/condizioni-abbonamento.md', 'conditions'],
  ['legale/it/accordo-art28.md', 'dpa'],
] as const) {
  writeFileSync(file, contractMarkdown(contractDocument({ kind, party: null, date: new Date() })));
  process.stdout.write(`${file}\n`);
}
