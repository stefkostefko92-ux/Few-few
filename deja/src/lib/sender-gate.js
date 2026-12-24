// Кой може да праща кое съобщение до background (прегледът на Кодаджията и Хромаджията, #559).
// Content script-ът живее в уеб страницата: от него идват само deja:page и deja:active, и то с
// адреса на СОБСТВЕНИЯ му кадър (sender.url), не с подадения. Всичко останало — изчистване, износ
// и внос, отметки, търсене — само от страниците на разширението. Чуждо разширение — нищо.
const FROM_CONTENT = new Set(['deja:page', 'deja:active']);

/** Връща съобщението за обработка (с наложен url за content script) или null — отказ. */
export function gateMessage(msg, sender, extId, extOrigin) {
  if (!msg || typeof msg.type !== 'string' || !sender || sender.id !== extId) return null;
  const fromExtension = typeof sender.url === 'string' && sender.url.startsWith(extOrigin);
  if (fromExtension) return msg;
  if (!FROM_CONTENT.has(msg.type) || typeof sender.url !== 'string') return null;
  // urlKey не идва отвън — смята се от адреса на кадъра (иначе страница би писала в чужд ключ)
  const { urlKey: _ignored, ...rest } = msg;
  return { ...rest, url: sender.url };
}
