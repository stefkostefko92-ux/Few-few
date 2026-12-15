/** Само вътрешен път на приложението (без „//host“, без схема) — иначе лобито. */
export function safeReturnPath(from: unknown): string {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//") || from.startsWith("/login")) return "/";
  return from;
}
