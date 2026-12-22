"use client";

import { useRef, useState } from "react";

// „Готови изречения“ в уроците за AI: едър текст за казване на глас и бутон
// „Копирайте“ за тези, които пишат. Без JavaScript текстът си остава четим и
// може да се маркира; на хартия бутоните ги няма.
export function PromptList({
  prompts,
  label,
  headingId = "gotovi-izrecheniya",
  className = "",
}: {
  prompts: string[];
  /** На кого се казва: „Кажете в аптеката“. */
  label?: string;
  headingId?: string;
  className?: string;
}) {
  if (prompts.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className={className}>
      <h2 id={headingId} className="text-2xl font-bold text-slate-900">
        {prompts.length === 1 ? "Готово изречение" : "Готови изречения"}
      </h2>
      <p className="mt-1 text-base text-slate-600">
        {label ? `${label}:` : "Кажете го на глас или го копирайте:"}
      </p>
      <ul role="list" className="mt-4 space-y-3">
        {prompts.map((p) => (
          <PromptItem key={p} text={p} />
        ))}
      </ul>
    </section>
  );
}

function PromptItem({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const textRef = useRef<HTMLParagraphElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Забранен или липсващ достъп (стар браузър): маркираме текста, за да
      // остане само „Копиране“ от менюто на телефона.
      const el = textRef.current;
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 4000);
  };

  return (
    <li className="callout-info flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5 print:break-inside-avoid">
      <p ref={textRef} className="min-w-0 flex-1 text-lg font-semibold leading-relaxed text-slate-900">
        {text}
      </p>
      <div className="no-print shrink-0">
        <button
          type="button"
          onClick={copy}
          className="btn-secondary w-full sm:w-auto sm:min-w-[9.5rem]"
          aria-label={`Копирайте: ${text}`}
        >
          {state === "copied" ? "Копирано ✓" : "Копирайте"}
        </button>
        <span role="status" className={state === "failed" ? "mt-1 block text-base text-slate-700" : "sr-only"}>
          {state === "copied" ? "Изречението е копирано." : ""}
          {state === "failed" ? "Текстът е маркиран — изберете „Копиране“." : ""}
        </span>
      </div>
    </li>
  );
}
