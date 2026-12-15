import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { snapSpin, type SpinValue } from "./cueControls";

export type Spin = SpinValue;

const STEP = 0.1;

/**
 * Малката „бяла топка“ за избор на точката на удара (ефект). Влачене с мишка
 * или пръст, стрелки от клавиатурата (Shift = по-фино), Home/0 = център.
 * Пунктираният кръг е позволеният радиус — по-навън е „miscue“ и точката се
 * задържа на ръба му (същата нормализация като в двигателя, винаги в диска,
 * който сървърът приема — виж `snapSpin`).
 */
export function SpinPad({
  value,
  onChange,
  disabled,
}: {
  value: Spin;
  onChange: (s: Spin) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const set = (x: number, y: number) => onChange(snapSpin(x, y));

  function fromPointer(e: React.PointerEvent) {
    const pad = ref.current;
    if (!pad) return;
    const r = pad.getBoundingClientRect();
    // Падът е −1.25..1.25; позволеният радиус = 1. Екранното „горе“ е +y на ефекта.
    const x = ((e.clientX - r.left) / r.width) * 2.5 - 1.25;
    const y = -(((e.clientY - r.top) / r.height) * 2.5 - 1.25);
    set(x, y);
  }

  function onKey(e: React.KeyboardEvent) {
    if (disabled) return;
    const d = e.shiftKey ? STEP / 2 : STEP;
    let { x, y } = value;
    switch (e.key) {
      case "ArrowUp":
        y += d;
        break;
      case "ArrowDown":
        y -= d;
        break;
      case "ArrowLeft":
        x -= d;
        break;
      case "ArrowRight":
        x += d;
        break;
      case "Home":
      case "0":
        x = 0;
        y = 0;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    set(x, y);
  }

  const pct = (v: number) => Math.round(Math.abs(v) * 100);
  const parts: string[] = [];
  if (value.y !== 0) parts.push(`${value.y > 0 ? t("cue.spinTop") : t("cue.spinBottom")} ${pct(value.y)} %`);
  if (value.x !== 0) parts.push(`${value.x > 0 ? t("cue.spinRight") : t("cue.spinLeft")} ${pct(value.x)} %`);
  const valueText = parts.length ? parts.join(", ") : t("cue.spinCenter");
  const centred = value.x === 0 && value.y === 0;

  return (
    <div className="aso-cue__spin">
      <div
        ref={ref}
        className="aso-cue__spinpad"
        data-control="spin"
        data-spin-x={value.x}
        data-spin-y={value.y}
        title={valueText}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t("cue.spin")}
        aria-roledescription={t("cue.spinRole")}
        aria-valuetext={valueText}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(value.y * 100)}
        aria-disabled={disabled || undefined}
        aria-describedby="aso-cue-spin-help"
        onKeyDown={onKey}
        onPointerDown={(e) => {
          if (disabled) return;
          dragging.current = true;
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (dragging.current && !disabled) fromPointer(e);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onDoubleClick={() => !disabled && set(0, 0)}
      >
        {/* Топката, позволеният радиус (по-навън — miscue), кръстът и точката. */}
        <span className="aso-cue__spinball" />
        <span className="aso-cue__spinlimit" />
        <span className="aso-cue__spincross" />
        <span
          className="aso-cue__spindot"
          style={{ left: `${((value.x + 1.25) / 2.5) * 100}%`, top: `${((1.25 - value.y) / 2.5) * 100}%` }}
        />
      </div>
      <div className="aso-cue__spinmeta">
        <span className="text-sm text-ink-muted">{t("cue.spin")}</span>
        <span className="text-xs text-ink-300" aria-hidden="true">
          {valueText}
        </span>
        {/* Само когато има ефект: в центъра бутонът дублираше „център“ до стойността. */}
        {!centred && (
          <button type="button" className="aso-cue__spinreset" onClick={() => set(0, 0)} disabled={disabled}>
            {t("cue.spinReset")}
          </button>
        )}
        <span id="aso-cue-spin-help" className="sr-only">
          {t("cue.spinHelp")}
        </span>
      </div>
    </div>
  );
}
