/**
 * CSV файл → текст. Италианският Excel пише CSV в Windows-1252, не в UTF-8: ако байтовете не са валиден UTF-8,
 * файлът се чете като Windows-1252 (SPEC инв. 82) — иначе „Città“ става „Citt�“.
 */
export async function readCsvFile(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
