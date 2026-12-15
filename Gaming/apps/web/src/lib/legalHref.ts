/**
 * Правните страници живеят на маркетинговия сайт (корена на домейна) — на
 * български в корена, а преведените под `/en/` и `/it/`. Връзките от
 * приложението водеха винаги към българските, независимо от езика.
 */
const TRANSLATED = new Set(["en", "it"]);

export function legalHref(path: string, language: string | undefined): string {
  const bare = `/${path.replace(/^\/+|\/+$/g, "")}/`; // сайтът е с trailingSlash
  const lang = (language ?? "").slice(0, 2).toLowerCase();
  return TRANSLATED.has(lang) ? `/${lang}${bare}` : bare;
}
