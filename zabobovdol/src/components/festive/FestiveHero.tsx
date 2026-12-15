// Празничните части на героя на началната: пожеланието за деня и 3D топките
// (растер от scripts/brand/gen-festive.js — без SVG). Снегът е в Snowfall.

/** Пожеланието — истински текст (чете се и от екранен четец), звездата е украса. */
export function FestiveGreeting({ text }: { text: string }) {
  return (
    <p className="xmas-greeting">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/festive/star.webp" alt="" aria-hidden width={24} height={24} className="xmas-deco h-6 w-6 shrink-0" />
      <span>{text}</span>
    </p>
  );
}

/** Топките висят от горния ръб на героя (конците излизат изпод светлините на хедъра). */
export function FestiveOrnaments() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/festive/ornaments.webp"
      alt=""
      aria-hidden
      width={330}
      height={385}
      // lazy: под xl картинката е скрита и телефонът не бива да я тегли с LCP ресурсите.
      loading="lazy"
      decoding="async"
      className="xmas-deco pointer-events-none hidden h-[385px] w-auto select-none xl:-mt-12 xl:block xl:self-start"
    />
  );
}
