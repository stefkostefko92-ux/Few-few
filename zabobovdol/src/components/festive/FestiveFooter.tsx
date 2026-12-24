import { Snowfall } from "@/components/festive/Snowfall";

// Футърът по празниците: сняг по горния ръб (CSS, без SVG), тих снеговалеж
// и едно пожелание от екипа с 3D топката „БД“ (растер от gen-festive.js).
export function FestiveFooterDecor() {
  return (
    <>
      <div aria-hidden className="xmas-deco xmas-snowcap" />
      <Snowfall density={0.45} />
    </>
  );
}

export function FestiveFooterGreeting() {
  return (
    <p className="xmas-footer-greeting">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/festive/bauble.webp" alt="" aria-hidden width={40} height={40} loading="lazy" className="xmas-deco h-10 w-10 shrink-0" />
      <span>Екипът на „За Бобов дол“ ви пожелава светли и спокойни празници!</span>
    </p>
  );
}
