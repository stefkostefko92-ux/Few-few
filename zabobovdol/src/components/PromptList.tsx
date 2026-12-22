"use client";

import { useRef, useState } from "react";
import type { Prompt, PromptGroup } from "@/lib/ai-guides";

// „Готови изречения“ в уроците за AI: едър текст за казване на глас и бутон
// „Копирайте“ за тези, които пишат. Без JavaScript текстът си остава четим и
// може да се маркира; на хартия бутоните ги няма.
export function PromptList({
  groups,
  headingId = "gotovi-izrecheniya",
  className = "",
}: {
  /** Всяка група — на кого се казва („Кажете в аптеката“) и изреченията. */
  groups: PromptGroup[];
  headingId?: string;
  className?: string;
}) {
  const total = groups.reduce((n, g) => n + g.prompts.length, 0);
  if (total === 0) return null;
  return (
    <section aria-labelledby={headingId} className={className}>
      <h2 id={headingId} className="text-2xl font-bold text-slate-900">
        {total === 1 ? "Готово изречение" : "Готови изречения"}
      </h2>
      {groups.map((g, i) => (
        <div key={i} className={i > 0 ? "mt-6" : "mt-1"}>
          <p className="text-base text-slate-600">
            {g.label ? `${g.label}:` : "Кажете го на глас или го копирайте:"}
          </p>
          <ul role="list" className="mt-3 space-y-3">
            {g.prompts.map((p) => (
              <PromptItem key={p.text} {...p} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function PromptItem({ text, answer }: Prompt) {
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
    <li className="callout-info print:break-inside-avoid">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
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
      </div>
      {answer && (
        <div className="mt-4 rounded-lg border border-brand-200 bg-white px-4 py-3">
          <p className="text-base font-semibold text-slate-600">Примерен отговор</p>
          <p className="mt-1 whitespace-pre-line text-lg leading-relaxed text-slate-800">{answer}</p>
        </div>
      )}
    </li>
  );
}
