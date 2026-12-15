/** Изход към друг сайт (страницата за плащане на Revolut) — отделно, за да се подменя в тестовете. */
export function leaveTo(url: string): void {
  window.location.assign(url);
}
