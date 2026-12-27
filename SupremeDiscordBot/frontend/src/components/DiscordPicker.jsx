// frontend/src/components/DiscordPicker.jsx
// Избор на канал, категория и роля — от СПИСЪК, не чрез копиране на ID.
//
// ЗАЩО (собственикът, 08.08.2026: „не искам да копирам ID-та"): таблото искаше
// снежинки, изписани на ръка. За канал — 19 цифри след Developer Mode → десен
// бутон → Copy ID. За роли — СПИСЪК от такива, разделени със запетаи, в поле,
// което не може да ги провери. Това не е настройка, а домашно; и всяка сгрешена
// цифра се проваля ТИХО (ботът пада на авто-избор или просто мълчи).
//
// ЗАЩО ЧИПОВЕ, А НЕ `<select multiple>`: нативният multi-select иска Ctrl+клик
// на десктоп (никой не го знае), а на телефон е системен списък, в който не
// виждаш какво си избрал. Чиповете показват избора постоянно, махат се с един
// клик и се четат от екранен четец. При 60 роли падащ списък с търсене е
// единственото, което остава използваемо.
//
// Дисциплина:
//   • Fail-open — падне ли ботът, полето става текстово и старият начин работи.
//     Настройка не бива да е недостъпна, защото списък не се е заредил.
//   • Причината се казва ПРЕДИ избора: роля над бота или с опасни права се
//     маркира тук, вместо ботът да я откаже тихо после. Флагът идва от СЪЩАТА
//     функция, с която ботът реално отказва (`roleAssignabilityReason`).
//   • Запазена стойност за изчезнал канал/роля не се губи мълчаливо.
//   • Всеки видим низ минава през `t()`.
import { useId, useMemo, useRef, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { AlertTriangle, X, ChevronDown, Search } from "./icons";
import api from "../api";
import { useT } from "../contexts/I18nContext";
import HelpTip from "./HelpTip";

const SNOWFLAKE = /^\d{17,20}$/;

/** Каталогът на guild-а — една заявка, споделена от всички полета на екрана. */
export function useGuildDirectory() {
  const { serverId } = useParams();
  return useQuery({
    queryKey: ["guild-directory", serverId],
    queryFn: async () => (await api.get(`/servers/${serverId}/directory`)).data,
    enabled: !!serverId,
    staleTime: 60_000,
    retry: false,          // ботът или отговаря, или падаме на текстово поле
  });
}

/**
 * Име на канал вместо суров id: „#support“, а не „500000000000000002“
 * (визуален одит 07.10.2026 — Panels, Automation и Applications показваха
 * цифри). Каталогът е същата кеширана заявка като в полетата за избор.
 * Изтрит/непознат канал → кратко id с пълното в title.
 */
export function ChannelName({ id, className = "" }) {
  const { data } = useGuildDirectory();
  if (!id) return null;
  const ch = (data?.text || []).find((c) => c.id === String(id));
  return ch
    ? <span className={className}>#{ch.name}</span>
    : <span className={`font-mono ${className}`} title={String(id)}>#…{String(id).slice(-6)}</span>;
}

function Warn({ children }) {
  return (
    <p className="text-xs text-warning mt-1 flex items-start gap-1.5">
      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Текстово поле — резервният път, когато каталогът е недостъпен. */
function ManualId({ value, onChange, id, multi, disabled, ariaLabel }) {
  const { t } = useT();
  return (
    <>
      <input
        id={id}
        className="cs-input font-mono text-xs disabled:opacity-40"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        /* `disabled` и `ariaLabel` минават и по РЕЗЕРВНИЯ път: иначе поле,
           заключено от изключена настройка, се отключва точно когато ботът е
           недостъпен, а етикетът му изчезва за екранния четец. */
        disabled={disabled}
        aria-label={ariaLabel || undefined}
        placeholder={t(multi ? "picker.manualPlaceholderMulti" : "picker.manualPlaceholder")}
      />
      <Warn>{t("picker.botUnreachable")}</Warn>
    </>
  );
}

// ─── Канал / категория (един избор) ──────────────────────────────────────────

export default function DiscordChannelSelect({ kind = "text", value, onChange, emptyLabel, id, ariaLabel, disabled = false }) {
  const { t } = useT();
  const { data, isLoading, isError } = useGuildDirectory();

  const list = kind === "category" ? data?.categories : data?.text;
  const chosen = list?.find((c) => c.id === value);

  if (isError || (!isLoading && !list)) {
    return <ManualId id={id} value={value} onChange={(v) => onChange(v.trim())}
                     disabled={disabled} ariaLabel={ariaLabel} />;
  }

  return (
    <>
      {/* `ariaLabel` е за местата БЕЗ външен label с htmlFor — напр. бързият
          избор на канал до бутона „Публикувай". Без него axe вдига select-name
          (WCAG 4.1.2 / EAA). Не се слага по подразбиране, за да не изяде
          по-конкретния етикет там, където го има. */}
      <select id={id} className="cs-input disabled:opacity-40" value={value || ""}
              disabled={disabled || isLoading}
              aria-label={ariaLabel || undefined}
              onChange={(e) => onChange(e.target.value)}>
        <option value="">{isLoading ? t("picker.loading") : (emptyLabel || t("picker.none"))}</option>
        {/* Стойност отпреди (или изтрит канал) — показваме я, вместо да я нулираме тихо. */}
        {value && !chosen && SNOWFLAKE.test(value) && (
          <option value={value}>{t("picker.unknownKept", { id: value })}</option>
        )}
        {(list || []).map((c) => (
          <option key={c.id} value={c.id}>{kind === "category" ? c.name : `# ${c.name}`}</option>
        ))}
      </select>
      {chosen && kind === "text" && chosen.canSend === false && <Warn>{t("picker.cannotSend")}</Warn>}
      {chosen && kind === "category" && chosen.canCreate === false && <Warn>{t("picker.cannotCreate")}</Warn>}
    </>
  );
}

// ─── Роли ────────────────────────────────────────────────────────────────────

/** Причината, поради която ботът НЕ може да раздаде тази роля. */
function roleWarning(role, t) {
  if (!role || role.assignable) return null;
  return t(`picker.role.${role.reason || "managed"}`);
}

export function RoleDot({ color }) {
  return (
    <span
      className="w-2.5 h-2.5 rounded-full flex-shrink-0 border border-white/20"
      style={{ background: color || "#99aab5" }}
      aria-hidden="true"
    />
  );
}

/**
 * Избор на роли.
 *
 * @param {boolean} multi          няколко роли (чипове) или една
 * @param {string}  value          CSV от ID-та — СЪЩИЯТ формат, който формите
 *                                 вече държат, за да не пипаме логиката на запис
 * @param {string}  [labelId]      id на видимия надпис на полето (aria-labelledby).
 *                                 Полето НЕ стои в label-елемент: виж „Защо не label“ долу
 * @param {string}  [ariaLabel]    за места без видим надпис
 * @param {number}  [max]          най-много толкова роли (границата на бекенда). Останалите се
 *                                 заключват и причината се вижда — иначе записът пада с обща грешка
 * @param {boolean} [requireAssignable] маркирай ролите, които ботът не може да
 *                                 РАЗДАДЕ (за „изисква роля" това е без значение)
 * @param {boolean} [requireMentionable] маркирай ролите, които ботът НЕ може да
 *                                 тагне с известие (не са „mentionable“ и ботът
 *                                 няма Mention Everyone) — за полетата „тагни при…“
 *
 * Собственикът, 15.12.2026: „When I click on add role it waits 1 second and
 * automatically closes. Fix once and for all the issue with the roles“ (преди това
 * 3.9.0: срив `removeChild`). В чист Chromium не се възпроизвежда, значи го прави
 * нещо в браузъра на човека. Правилото оттук: списъкът се затваря САМО от човека —
 * бутона, избор при една роля, истински клик извън полето или истински Escape.
 *   • Без портал. Списъкът е в кутията на полето, под бутона, в потока на страницата.
 *     Външен код няма какво да „премести“ от <body>, а модалът просто скролва.
 *   • Без предпазител, който затваря при грешка (3.9.1 превърна срива в затваряне).
 *   • `isTrusted`: синтетичен mousedown/Escape от разширение не е човекът.
 *   • Защо не label: кликът върху текста на етикета браузърът препраща към ПЪРВИЯ
 *     бутон вътре — махаше първата роля или затваряше списъка. Надписът е <span id>,
 *     полето го сочи с aria-labelledby.
 *   • Неуспешно фоново обновяване на каталога пази заредения списък; текстовото
 *     поле е само когато списък изобщо няма.
 *   • На телефон търсачката не вдига клавиатурата сама (тя свива екрана).
 * Доказателство в браузър: scripts/mobile-proof.mjs, редакторът на форма.
 */
export function DiscordRoleSelect({ multi = false, max, value, onChange, id, labelId, ariaLabel, requireAssignable = true, requireMentionable = false }) {
  const { t } = useT();
  const { data, isLoading, isError } = useGuildDirectory();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef(null);
  const btnRef = useRef(null);
  const listRef = useRef(null);
  // Името на бутона = надписът на полето + видимият текст („Поддръжка Добави роля“):
  // WCAG 2.5.3 иска видимият текст да е в името, иначе гласовото управление не го намира.
  const textId = useId();
  const srId = useId();
  // Мишка/тъчпад → търсачката взима фокуса; пръст → не (клавиатурата свива екрана).
  const finePointer = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches;

  const roles = data?.roles;
  const selected = useMemo(
    () => (value || "").split(",").map((x) => x.trim()).filter(Boolean),
    [value],
  );

  useEffect(() => {
    if (!open) return undefined;
    const box = boxRef.current;
    const inside = (e) => !!box && (box.contains(e.target) || (e.composedPath?.() || []).includes(box));
    const onDoc = (e) => {
      if (!e.isTrusted) return;
      if (inside(e)) return;
      setOpen(false);
    };
    // capture + preventDefault: Escape затваря само списъка. Модалът слуша в
    // bubble фаза и пропуска поет клавиш — иначе затваряше целия редактор.
    const onKey = (e) => {
      if (e.key !== "Escape" || !e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      if (inside(e)) btnRef.current?.focus();
    };
    document.addEventListener("mousedown", onDoc, true);
    document.addEventListener("keydown", onKey, true);
    // Отвореният списък се показва целият: модалът скролва до него, ако трябва.
    listRef.current?.scrollIntoView?.({ block: "nearest" });
    return () => {
      document.removeEventListener("mousedown", onDoc, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  if (!roles && (isError || !isLoading)) {
    return <ManualId id={id} multi={multi} value={value} onChange={onChange} ariaLabel={ariaLabel} />;
  }

  const byId = (rid) => roles?.find((r) => r.id === rid);
  // `=== false`: по-стар бот без полето не бива да вдига фалшива тревога.
  const silent = (r) => requireMentionable && !data?.canMentionAll && r?.mentionable === false;
  const emit = (ids) => onChange(ids.join(","));
  const toggle = (rid) => {
    if (!multi) { emit(selected[0] === rid ? [] : [rid]); setOpen(false); return; }
    emit(selected.includes(rid) ? selected.filter((x) => x !== rid) : [...selected, rid]);
  };

  const full = multi && !!max && selected.length >= max;

  const needle = q.trim().toLowerCase();
  const shown = (roles || []).filter((r) => !needle || r.name.toLowerCase().includes(needle));

  return (
    <div ref={boxRef} className="relative" translate="no">
      {/* Избраното е ВИНАГИ видимо — това е разликата спрямо `<select multiple>`. */}
      <div className="flex flex-wrap items-center gap-1.5 mb-1.5" aria-live="polite">
        {selected.map((rid) => {
          const r = byId(rid);
          return (
            <span key={rid}
                  className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 text-xs rounded-lg border border-cs-border bg-cs-panel text-cs-text max-w-full">
              <RoleDot color={r?.color} />
              <span className="truncate">{r ? r.name : t("picker.unknownKept", { id: rid })}</span>
              <button type="button" onClick={() => toggle(rid)}
                      aria-label={t("picker.removeRole", { name: r?.name || rid })}
                      className="p-1.5 -my-1 text-cs-muted hover:text-danger">
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </span>
          );
        })}
        {selected.length === 0 && (
          <span className="text-xs text-cs-dim">{isLoading ? t("picker.loading") : t("picker.noRoles")}</span>
        )}
      </div>

      {!labelId && ariaLabel && <span id={srId} className="sr-only">{ariaLabel}</span>}
      <button type="button" id={id} ref={btnRef} onClick={() => setOpen((o) => !o)} disabled={isLoading}
              aria-expanded={open} aria-haspopup="listbox"
              aria-labelledby={`${labelId || (ariaLabel ? srId : "")} ${textId}`.trim()}
              className="cs-input flex items-center justify-between gap-2 text-left">
        <span id={textId} className="text-cs-muted text-sm">
          {t(multi ? "picker.addRole" : "picker.pickRole")}
        </span>
        <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={listRef}
          data-picker-list=""
          className="mt-1.5 max-h-72 overflow-y-auto cs-dropdown"
        >
          <div className="sticky top-0 bg-cs-bg border-b border-cs-border p-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-cs-dim" aria-hidden="true" />
              <input autoFocus={finePointer} value={q} onChange={(e) => setQ(e.target.value)}
                     aria-label={t("picker.searchRole")}
                     className="cs-input !py-2 pl-8 text-sm" placeholder={t("picker.searchRole")} />
            </div>
          </div>
          <ul role="listbox" aria-multiselectable={multi} aria-labelledby={labelId || undefined}>
            {shown.length === 0 && <li className="px-3 py-3 text-xs text-cs-dim">{t("picker.noMatch")}</li>}
            {shown.map((r) => {
              const on = selected.includes(r.id);
              const warn = (requireAssignable ? roleWarning(r, t) : null)
                || (silent(r) ? t("picker.role.notMentionable") : null);
              return (
                <li key={r.id} role="option" aria-selected={on}>
                  <button type="button" onClick={() => toggle(r.id)} disabled={full && !on}
                          className={`w-full text-left px-3 py-2.5 flex items-center gap-2 hover:bg-cs-panel disabled:opacity-40 disabled:cursor-not-allowed ${on ? "bg-cs-cyanGlow" : ""}`}>
                    <RoleDot color={r.color} />
                    <span className="text-sm text-cs-text truncate flex-1">{r.name}</span>
                    {warn && <span className="text-xs text-warning flex-shrink-0">{warn}</span>}
                    {on && <span className="text-cs-cyan text-xs flex-shrink-0" aria-hidden="true">✓</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {full && <Warn>{t("picker.limit", { max })}</Warn>}

      {/* Обобщено предупреждение под полето — избраното вече е направено, но
          човекът трябва да види ЗАЩО няма да сработи, преди да натисне „Запази". */}
      {requireAssignable && selected.some((rid) => byId(rid) && !byId(rid).assignable) && (
        <Warn>{t("picker.someUnassignable")}</Warn>
      )}
      {selected.some((rid) => silent(byId(rid))) && (
        <Warn>{t("picker.someUnmentionable")}</Warn>
      )}
    </div>
  );
}

/**
 * Поле с роли и видим надпис. НЕ е label-елемент: кликът върху текста на етикета браузърът
 * препраща към първия бутон вътре (махаше първата роля). Надписът е <span id>, а
 * изборът го сочи с aria-labelledby. `children` — подсказка/бележка под полето.
 */
export function RoleField({ label, help, className = "block", children, ...props }) {
  const labelId = useId();
  return (
    <div className={className}>
      <span id={labelId} className="cs-label">{label}{help && <HelpTip k={help} />}</span>
      <DiscordRoleSelect {...props} labelId={labelId} />
      {children}
    </div>
  );
}
