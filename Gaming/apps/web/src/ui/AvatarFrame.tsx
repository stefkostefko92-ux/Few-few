import type { CSSProperties, ReactNode } from "react";
import { parseCosmetic } from "@aso/shared";
import { cn } from "./cn";

/**
 * Пръстенът на рамката на аватара (козметика за камъни, `PROFILE.FRAME.*`).
 * Без рамка — само съдържанието. Цветовете са от каталога; VIP рамките имат
 * и меко сияние. Рисува се с CSS (conic-gradient) — без картинки и без SVG.
 */
export function frameRing(frame: string | undefined): CSSProperties | undefined {
  const c = frame ? parseCosmetic(frame) : undefined;
  if (!c || c.type !== "FRAME") return undefined;
  const { a, b } = c.colors;
  return {
    background: `conic-gradient(from 210deg, ${a}, ${b}, ${a}, ${b}, ${a})`,
    boxShadow: c.vipExclusive ? `0 0 10px -1px ${a}` : `0 0 0 1px rgba(0,0,0,.35)`,
  };
}

export function AvatarFrame({
  frame,
  className,
  children,
}: {
  frame: string | undefined;
  /** Размерът на целия пръстен (Tailwind `size-*`). */
  className?: string;
  children: ReactNode;
}) {
  const ring = frameRing(frame);
  if (!ring) return <>{children}</>;
  return (
    <span
      data-frame={frame}
      className={cn("inline-grid shrink-0 place-items-center rounded-full p-[2px]", className)}
      style={ring}
    >
      {children}
    </span>
  );
}
