// frontend/src/components/HelpTip.jsx
// „?“ до всяка опция: кратко обяснение за какво служи.
//
// Собственикът, 15.12.2026: „I want a ? close to every single option that explains what
// that option is used for. I want a super userfriendly and simple panel in all languages“.
// 3.13.0 — собственикът: „The use of the ? around the whole panel should be on mouse hover and not
// on mouse click. On mouse click the UI gets pretty buggy.“ Затова:
//  * Мишка/писалка: обяснението излиза при посочване и се скрива при излизане (с кратко
//    закъснение, за да може показалецът да мине върху балона). Кликът НЕ го превключва.
//  * Клавиатура: фокус го показва, Escape и напускане го скриват; Enter/интервал превключват.
//  * Пръст (няма hover): докосване превключва, докосване другаде затваря.
//  * Балонът плава (`position: fixed`) над съдържанието — не бута надписа и полетата, както
//    правеше старото обяснение под надписа (оттам „бъговете“ при клик).
//
// Защо `role="button"` на <span>, а не <button>: „?“ стои ВЪТРЕ в надписа на полето, често в
// <label>. Истински <button> там става „контролата на етикета“ и кликът по текста на надписа
// щеше да вика него вместо да фокусира полето. Span не е такава контрола; кликът по „?“ вика
// preventDefault, затова не фокусира полето и не превключва отметка.
// Без портал (урок 3.9.1: собственият портал на избора на роля чупеше React с removeChild):
// балонът е в същия <span>, а fixed координатите се сверяват с реалното му място (виж
// `place`), така че работи и вътре в диалога (там `backdrop-filter` мени основата на fixed).
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../contexts/I18nContext";

const SHOW_DELAY = 90;
const HIDE_DELAY = 140;
const GAP = 8; // между „?“ и балона
const EDGE = 8; // най-малко до ръба на екрана

/**
 * @param {string} k       ключ `help.<страница>.<поле>` в речниците на таблото
 * @param {object} [vars]  замествания {name} в текста
 */
export default function HelpTip({ k, vars }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null); // { left, top, arrow, below }
  const id = useId();
  const anchorRef = useRef(null);
  const tipRef = useRef(null);
  const timer = useRef(0);
  const viaTouch = useRef(false);
  const text = t(k, vars);

  const clear = () => { window.clearTimeout(timer.current); timer.current = 0; };
  const show = useCallback((delay = 0) => {
    clear();
    if (delay) timer.current = window.setTimeout(() => setOpen(true), delay);
    else setOpen(true);
  }, []);
  const hide = useCallback((delay = 0) => {
    clear();
    if (delay) timer.current = window.setTimeout(() => setOpen(false), delay);
    else setOpen(false);
  }, []);
  useEffect(() => clear, []);

  // Място: под „?“ (или над, ако долу няма място), центрирано и притиснато в екрана.
  // Първо поставяме по координатите на екрана, после мерим къде е ИСТИНСКИ и коригираме —
  // fixed в предшественик с transform/backdrop-filter се мери от него, не от екрана.
  const place = useCallback(() => {
    const a = anchorRef.current?.getBoundingClientRect();
    const tip = tipRef.current;
    if (!a || !tip) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const center = a.left + a.width / 2;
    const left = Math.min(Math.max(center - w / 2, EDGE), Math.max(EDGE, vw - w - EDGE));
    const below = a.bottom + GAP + h <= vh - EDGE || a.top - GAP - h < EDGE;
    const top = below ? a.bottom + GAP : a.top - GAP - h;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    const real = tip.getBoundingClientRect();
    const fixLeft = left - (real.left - left), fixTop = top - (real.top - top);
    setPos({ left: fixLeft, top: fixTop, below, arrow: Math.min(Math.max(center - left, 12), w - 12) });
  }, []);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    place();
    // Скрол или ново оразмеряване мести „?“ — балонът го следва.
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  // Отворено с пръст → докосване извън „?“ и балона го затваря.
  useEffect(() => {
    if (!open || !viaTouch.current) return undefined;
    const onDown = (e) => {
      if (anchorRef.current?.contains(e.target) || tipRef.current?.contains(e.target)) return;
      viaTouch.current = false;
      hide();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, hide]);

  // Липсващ ключ връща самия ключ — тогава няма „?“, вместо да покажем „help.x.y“.
  if (!text || text === k) return null;

  const isHover = (e) => e.pointerType !== "touch";
  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Мишка: обяснението вече е отворено от посочването — кликът не го затваря.
    if (!viaTouch.current) { show(); return; }
    setOpen((o) => !o);
  };
  const onKeyDown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      setOpen((o) => !o);
    } else if (e.key === "Escape" && open) {
      // Само балона — диалогът около него остава отворен (Modal пропуска defaultPrevented).
      e.preventDefault();
      e.stopPropagation();
      hide();
    }
  };

  return (
    <>
      <span
        ref={anchorRef}
        role="button"
        tabIndex={0}
        data-help=""
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        aria-label={t("help.button")}
        onPointerDown={(e) => { viaTouch.current = e.pointerType === "touch"; }}
        onPointerEnter={(e) => { if (isHover(e)) show(SHOW_DELAY); }}
        onPointerLeave={(e) => { if (isHover(e)) hide(HIDE_DELAY); }}
        // С пръст фокусът идва преди клика — тогава отваря кликът, иначе би отворил и затворил.
        onFocus={() => { if (!viaTouch.current) show(); }}
        onBlur={() => { viaTouch.current = false; hide(HIDE_DELAY); }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className="inline-flex items-center justify-center w-6 h-6 -my-1 ml-1 align-middle cursor-help rounded-full text-cs-cyan hover:bg-cs-cyan/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cs-cyan"
      >
        <span aria-hidden="true" className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full border border-current text-[11px] font-bold leading-none">?</span>
      </span>
      {/* Балонът е СЪСЕД на „?“, не вътре в него: иначе текстът му влиза в името на бутона. */}
      {open && (
        <span
          ref={tipRef}
          id={id}
          role="tooltip"
          data-help-text=""
          data-placement={pos ? (pos.below ? "bottom" : "top") : undefined}
          // Балонът е вътре в <label>: без това клик по текста му превключва отметката или
          // фокусира полето. Маркирането на текст работи и така.
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onPointerEnter={(e) => { if (isHover(e)) show(); }}
          onPointerLeave={(e) => { if (isHover(e)) hide(HIDE_DELAY); }}
          style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
          className="help-tip fixed z-[80] block w-max max-w-[min(20rem,calc(100vw-16px))] px-3 py-2.5 rounded-md border border-cs-cyan/40 bg-[#07130f] text-left text-xs font-normal normal-case tracking-normal leading-relaxed text-cs-text whitespace-pre-line cursor-auto shadow-[0_10px_30px_rgba(0,0,0,0.65),0_0_18px_rgba(143,230,0,0.10)]"
        >
          {pos && (
            <span
              aria-hidden="true"
              className={`absolute w-2.5 h-2.5 rotate-45 bg-[#07130f] border-cs-cyan/40 ${pos.below ? "-top-[6px] border-l border-t" : "-bottom-[6px] border-r border-b"}`}
              style={{ left: pos.arrow - 5 }}
            />
          )}
          <span className="relative">{text}</span>
        </span>
      )}
    </>
  );
}
