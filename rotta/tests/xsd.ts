import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Проверката на FatturaPA по XSD v1.2.2 с `xmllint` (SPEC инв. 71 и 90). Локално без xmllint тя се пропуска,
 * но в CI (`CI` е зададена) липсата му е грешка: иначе „валиден по XSD“ в SPEC не е доказано в гейта.
 */
const XSD = join(
  import.meta.dirname,
  'fixtures/fatturapa/Schema_del_file_xml_FatturaPA_v1.2.2.xsd',
);

function hasXmllint(): boolean {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    if (process.env.CI) throw new Error('xmllint липсва: в CI проверката по XSD е задължителна');
    return false;
  }
}

/** Грешките на xmllint или null, когато файлът е валиден (или локално няма xmllint). */
export function xsdErrors(xml: string): string | null {
  if (!hasXmllint()) return null;
  const file = join(mkdtempSync(join(tmpdir(), 'fpa-')), 'f.xml');
  writeFileSync(file, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', XSD, file], { stdio: 'pipe' });
    return null;
  } catch (e) {
    return (e as { stderr?: Buffer }).stderr?.toString() ?? String(e);
  }
}

export function assertXsd(xml: string): void {
  const errors = xsdErrors(xml);
  if (errors !== null) assert.fail(`XSD: ${errors}`);
}

/** Само добре оформен XML (без схема) — за частите на XLSX. */
export function assertWellFormed(xml: string, name: string): void {
  if (!hasXmllint()) return;
  const file = join(mkdtempSync(join(tmpdir(), 'xml-')), 'f.xml');
  writeFileSync(file, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', file], { stdio: 'pipe' });
  } catch (e) {
    assert.fail(`${name}: ${(e as { stderr?: Buffer }).stderr?.toString() ?? String(e)}`);
  }
}
