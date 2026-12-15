// frontend/src/components/HelpTip.jsx
// „?“ до всяка опция: кратко обяснение за какво служи.
//
// Собственикът, 15.12.2026: „I want a ? close to every single option that explains what
// that option is used for. I want a super userfriendly and simple panel in all languages“.
// Решение (AskUserQuestion): целият контролен панел, а сивите редове под полетата отиват в „?“.
//
// Защо `role="button"` на <span>, а не <button>: „?“ стои ВЪТРЕ в надписа на полето, често в
// <label>. Истински <button> там става „контролата на етикета“ и кликът по текста на надписа
// щеше да отваря подсказката вместо да фокусира полето. Span не е такава контрола. Кликът
// по „?“ вика preventDefault, затова не фокусира полето и не превключва отметка.
// Обяснението се отваря под надписа (в потока на страницата, без портал), работи с пръст,
// мишка и клавиатура (Enter/интервал), а `basis-full` го пуска на свой ред и в редове с отметка.
import { useId, useState } from "react";
import { useT } from "../contexts/I18nContext";

/**
 * @param {string} k       ключ `help.<страница>.<поле>` в речниците на таблото
 * @param {object} [vars]  замествания {name} в текста
 */
export default function HelpTip({ k, vars }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const text = t(k, vars);
  // Липсващ ключ връща самия ключ — тогава няма „?“, вместо да покажем „help.x.y“.
  if (!text || text === k) return null;
  const toggle = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen((o) => !o);
  };
  return (
    <>
      <span
        role="button"
        tabIndex={0}
        data-help=""
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={t("help.button")}
        title={t("help.button")}
        onClick={toggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggle(e); }}
        className="inline-flex items-center justify-center w-6 h-6 -my-1 ml-1 align-middle cursor-pointer rounded-full text-cs-cyan hover:bg-cs-cyan/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cs-cyan"
      >
        <span aria-hidden="true" className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full border border-current text-[11px] font-bold leading-none">?</span>
      </span>
      {open && (
        <span
          id={id}
          role="note"
          data-help-text=""
          // Бележката е вътре в <label>: без това клик по текста ѝ превключва отметката
          // или фокусира полето. Маркирането на текст работи и така.
          onClick={(e) => e.preventDefault()}
          className="basis-full block mt-1.5 mb-1 p-2.5 rounded-lg border border-cs-border bg-cs-bg/70 text-xs font-normal leading-relaxed text-cs-text whitespace-pre-line"
        >
          {text}
        </span>
      )}
    </>
  );
}
