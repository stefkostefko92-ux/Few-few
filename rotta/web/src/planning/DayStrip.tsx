import { useState, type DragEvent } from 'react';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, todayIso } from '@/lib/format';

/** Лентата със 7-те дни на седмицата: изборът на деня и броят курсове; курс, пуснат върху ден, се мести там. */
export function DayStrip({
  days,
  day,
  counts,
  editable,
  onPick,
  onDropTrip,
}: {
  days: readonly string[];
  day: string;
  counts: ReadonlyMap<string, number>;
  editable: boolean;
  onPick: (d: string) => void;
  onDropTrip: (d: string, e: DragEvent) => void;
}) {
  const { t, tag } = useI18n();
  const [over, setOver] = useState<string | null>(null);
  const today = todayIso();
  return (
    <div
      role="group"
      aria-label={t('plan.days')}
      className="mb-4 grid grid-cols-7 gap-1.5 sm:gap-2"
    >
      {days.map((d) => {
        const n = counts.get(d) ?? 0;
        const selected = d === day;
        return (
          <button
            key={d}
            type="button"
            aria-pressed={selected}
            aria-label={`${dayLabel(d, tag)}, ${t('plan.dayTrips', { n })}`}
            onClick={() => onPick(d)}
            onDragOver={(e) => {
              if (!editable) return;
              e.preventDefault();
              setOver(d);
            }}
            onDragLeave={() => setOver((o) => (o === d ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (editable) onDropTrip(d, e);
            }}
            className={`relative flex flex-col items-center rounded-2xl border px-1 py-2 text-[13px] transition-colors sm:flex-row sm:justify-center sm:gap-2 ${
              selected
                ? 'border-sky bg-sky text-on-sky'
                : over === d
                  ? 'border-ink-3 bg-road'
                  : 'border-line bg-panel hover:border-ink-3'
            }`}
          >
            <span
              className={`font-semibold first-letter:uppercase ${d === today && !selected ? 'text-amber' : ''}`}
            >
              {dayLabel(d, tag, { weekday: 'short', month: undefined })}
            </span>
            <span
              aria-hidden
              className={`num min-w-6 rounded-full px-1.5 text-[12px] font-semibold ${
                selected ? 'bg-on-sky/15' : n ? 'bg-road text-ink' : 'text-ink-3'
              }`}
            >
              {n}
            </span>
          </button>
        );
      })}
    </div>
  );
}
