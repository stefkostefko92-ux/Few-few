import type { Cosmetic } from "@aso/shared";

/** Името на артикула на езика на играча; каталогът пази българското. */
export function cosmeticName(t: (k: string, o?: Record<string, unknown>) => string, c: Pick<Cosmetic, "id" | "type" | "name">): string {
  const variant = c.id.split(".")[2] ?? "";
  if (variant.startsWith("custom-")) return t("cosmetics.custom");
  return t(`cosmetics.names.${c.type}.${variant}`, { defaultValue: c.name });
}
