import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const STACK_ID = "aso-toasts";

/** Покана изтича след толкова (поканата за маса живее 5 мин и на сървъра). */
export const INVITE_TOAST_TTL_MS = 5 * 60_000;

/**
 * Едно място за известията-покани (приятел и стая) долу вляво: досега всеки
 * източник имаше свой контейнер на същата позиция и те се застъпваха.
 * Регионът е `aria-live`, за да се обявява новата покана.
 */
export function ToastStack() {
  return (
    <div
      id={STACK_ID}
      role="region"
      aria-live="polite"
      aria-relevant="additions"
      className="pointer-events-none fixed bottom-4 left-4 z-[61] flex flex-col gap-2 [&>*]:pointer-events-auto"
    />
  );
}

/** Рендерира съдържанието в общия стек (след като той е в DOM-а). */
export function Toasts({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.getElementById(STACK_ID)), []);
  return host ? createPortal(children, host) : null;
}
