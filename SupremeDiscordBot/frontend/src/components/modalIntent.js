// frontend/src/components/modalIntent.js
// Кога модалът се затваря. Отделено от Modal.jsx, за да се тества без DOM.
//
// Тестер (15.12.2026): клик извън прозореца затваряше редактора на панела и
// всичко попълнено се губеше. Правилото:
//   • фон — затваря само модал без полета (потвърждение, преглед); модал с
//     полета остава отворен, защото случайният клик е най-честата загуба;
//   • Escape — затваря, но ако нещо е променено, първо пита;
//   • X и „Отказ“ — изрично решение, затварят винаги.

/**
 * @param {{ via: "backdrop" | "escape" | "button", hasFields: boolean, dirty: boolean }} p
 * @returns {"close" | "keep" | "confirm"}
 */
export function closeIntent({ via, hasFields, dirty }) {
  if (via === "backdrop") return hasFields ? "keep" : "close";
  if (via === "escape") return hasFields && dirty ? "confirm" : "close";
  return "close";
}
