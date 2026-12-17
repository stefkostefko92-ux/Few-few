// frontend/src/components/Modal.jsx
// Accessible modal dialog (WCAG 2.1.2 / 4.1.2): role=dialog + aria-modal,
// labelled by its title, Escape-to-close, focus moved in on open and
// restored on close, and Tab focus trapped within the dialog.
import { useEffect, useRef, useId } from "react";
import { X } from "./icons";
import { useT } from "../contexts/I18nContext";
import { closeIntent } from "./modalIntent";

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])';
const FIELDS = "input:not([type=hidden]),select,textarea";

export default function Modal({ open, onClose, title, children, maxWidth = "max-w-lg" }) {
  const { t } = useT();
  const dialogRef = useRef(null);
  const previouslyFocused = useRef(null);
  // Има ли промяна от отварянето насам. Ref, не state: не трябва да рендерира.
  const dirty = useRef(false);
  const titleId = useId();

  // Тестер (15.12.2026): клик извън прозореца губеше попълнения редактор.
  // Правилото е в modalIntent.js; тук само питаме и действаме.
  const tryClose = (via) => {
    const hasFields = !!dialogRef.current?.querySelector(FIELDS);
    const intent = closeIntent({ via, hasFields, dirty: dirty.current });
    if (intent === "keep") return;
    if (intent === "confirm" && !window.confirm(t("common.discardChanges"))) return;
    onClose?.();
  };
  const tryCloseRef = useRef(tryClose);
  tryCloseRef.current = tryClose;

  // Фокусът се мести в диалога САМО при отваряне. Държим го в отделен ефект
  // с deps [open]: старият комбиниран ефект зависеше и от onClose, който
  // почти навсякъде е inline стрелка → нова референция при ВСЕКИ render на
  // родителя → ефектът се преизпълняваше и КРАДЕШЕ фокуса след всеки натиснат
  // клавиш в контролиран input (бъг: „пиша 1 символ и губя фокуса").
  useEffect(() => {
    if (!open) return undefined;
    dirty.current = false;
    previouslyFocused.current = document.activeElement;
    const node = dialogRef.current;
    const focusables = node?.querySelectorAll(FOCUSABLE);
    (focusables?.[0] || node)?.focus();
    return () => { previouslyFocused.current?.focus?.(); };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const node = dialogRef.current;

    function onKeyDown(e) {
      if (e.key === "Escape") {
        // Отворен вътрешен избор (емоджи, канал, роля) е поел клавиша — той
        // затваря само себе си. Затова модалът слуша в bubble фаза: преди
        // слушаше в capture и, закачен по-рано, печелеше → Escape в избора на
        // емоджи затваряше целия редактор с всичко попълнено.
        // Синтетичен Escape (разширение в браузъра) не е човекът: затваряше редактора
        // точно когато се появи търсачката в избора на роля (mobile-proof, 15.12.2026).
        if (e.defaultPrevented || !e.isTrusted) return;
        e.stopPropagation();
        tryCloseRef.current("escape");
        return;
      }
      if (e.key === "Tab" && node) {
        const items = node.querySelectorAll(FOCUSABLE);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="cs-overlay"
      onMouseDown={(e) => { if (e.target === e.currentTarget && e.nativeEvent.isTrusted) tryClose("backdrop"); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`cs-modal ${maxWidth} w-full outline-none`}
        onInputCapture={() => { dirty.current = true; }}
        onChangeCapture={() => { dirty.current = true; }}
      >
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 id={titleId} className="font-display text-xl font-bold text-cs-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.closeDialog")}
            className="text-cs-muted hover:text-cs-text transition-colors p-1.5 rounded-lg hover:bg-white/5"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
