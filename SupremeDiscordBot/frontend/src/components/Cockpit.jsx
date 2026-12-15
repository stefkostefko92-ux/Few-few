// frontend/src/components/Cockpit.jsx — кабината на кокпита в „Табло“ (собственикът, 28.11.2026).
//
// Сцената е в три пласта:
//   1. 3D реакторът (HeroReactor → ReactorScene: лениво, без него при „намалено движение“
//      и Save-Data) лежи ПЛОСКО отдолу и JS го центрира под HUD кръга. Вътре в 3D
//      контекста на наклонените екрани той се режеше от тях (видяно в концепцията).
//   2. Такелажът (rig): ляв екран · HUD · десен екран. На xl (≥1280 px и мишка)
//      страничните екрани са обърнати към човека, а такелажът следва мишката с няколко
//      градуса — движение само по действие на човека (WCAG 2.2.2), изключено при
//      „намалено движение“ (2.3.3). Под xl екраните са плоски, HUD е най-отгоре.
//   3. Конзолата — подава се отвън, под сцената.
// Стиловете са в index.css (.cp-*). Без SVG: пръстените са CSS, реакторът е three.js.
import { useEffect, useRef } from "react";
import HeroReactor from "./HeroReactor.jsx";

/** Колко пъти платното на реактора е по-широко от HUD кръга. На xl минава зад наклонените
 *  екрани като в концепцията (ревю на Дизайнера); сцената го реже по височина с гаснене,
 *  така че не стига до заглавието. На таблет и телефон екраните са под кръга — по-тясно. */
export const REACTOR_SCALE_WIDE = 2.4;
export const REACTOR_SCALE = 1.5;
export const REACTOR_SCALE_PHONE = 1.2;

/** Мащабът за дадена ширина на прозореца (xl = 1280, md = 768 — същите прагове като CSS). */
export function reactorScale(width) {
  if (width >= 1280) return REACTOR_SCALE_WIDE;
  return width >= 768 ? REACTOR_SCALE : REACTOR_SCALE_PHONE;
}

/** Наклонът на такелажа за точка (x, y) в сцената, нормирана към [-0.5, 0.5]. */
export function rigTilt(x, y) {
  const c = (v) => Math.max(-0.5, Math.min(0.5, v));
  return { ry: +(c(x) * 6).toFixed(2), rx: +(-c(y) * 4).toFixed(2) };
}

export function CockpitStage({ left, hud, right, label }) {
  const stageRef = useRef(null);
  const rigRef = useRef(null);
  const hudRef = useRef(null);
  const glRef = useRef(null);

  // Реакторът — центриран под HUD кръга. Преизчислява се при всяка промяна на размера
  // (данните пристигат, прозорецът се сменя); не и при наклона — той е няколко градуса.
  useEffect(() => {
    const stage = stageRef.current;
    const hudEl = hudRef.current;
    const gl = glRef.current;
    if (!stage || !hudEl || !gl) return undefined;
    const place = () => {
      const s = stage.getBoundingClientRect();
      const h = hudEl.getBoundingClientRect();
      const size = Math.round(h.width * reactorScale(window.innerWidth));
      gl.style.width = `${size}px`;
      gl.style.height = `${size}px`;
      gl.style.left = `${Math.round(h.left - s.left + h.width / 2)}px`;
      gl.style.top = `${Math.round(h.top - s.top + h.height / 2)}px`;
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(stage);
    ro?.observe(hudEl);
    return () => ro?.disconnect();
  }, []);

  // Наклонът по мишката — през CSS променливи, най-много веднъж на кадър.
  useEffect(() => {
    const stage = stageRef.current;
    const rig = rigRef.current;
    if (!stage || !rig || !window.matchMedia) return undefined;
    const wide = window.matchMedia("(min-width: 1280px) and (pointer: fine)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      raf = 0;
      const { rx, ry } = rigTilt(x, y);
      rig.style.setProperty("--rx", `${rx}deg`);
      rig.style.setProperty("--ry", `${ry}deg`);
    };
    const onMove = (e) => {
      if (!wide.matches || calm.matches) return;
      const r = stage.getBoundingClientRect();
      x = (e.clientX - r.left) / r.width - 0.5;
      y = (e.clientY - r.top) / r.height - 0.5;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      x = 0;
      y = 0;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    stage.addEventListener("pointermove", onMove, { passive: true });
    stage.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={stageRef} className="cp-stage">
      <div className="cp-gl-clip" aria-hidden="true">
        <div ref={glRef} className="cp-gl">
          <HeroReactor className="w-full h-full" variant="hud" />
        </div>
      </div>
      <div ref={rigRef} className="cp-rig">
        <div className="cs-card cp-scr cp-scr-l">{left}</div>
        <div ref={hudRef} className="cp-hud" role="group" aria-label={label}>{hud}</div>
        <div className="cs-card cp-scr cp-scr-r">{right}</div>
      </div>
    </div>
  );
}
